"""Public FastAPI gateway for CitrusGuard-Sim (REST, WebSockets, and Replay API).

Strictly free of MuJoCo and OpenCV dependencies so the `replay` Docker profile runs
lightweight with zero simulation compute.
"""

from __future__ import annotations

import asyncio
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Final

import httpx
import websockets
from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware

from api.schemas import (
    ArmRequest,
    AuditEventSchema,
    EpisodeDetailResponse,
    EpisodeSummarySchema,
    HealthResponse,
    RecordingRequest,
    ResetRequest,
    TeleopRequest,
    TrickRequest,
)
from api.stream_hub import StreamHub
from sim_core.application.replay_service import ReplayService
from sim_core.config import AppConfig, load_app_config
from sim_core.config.constants import (
    DEFAULT_ARTIFACTS_DIR_ENV,
    DEFAULT_SIM_CORE_URL_ENV,
    DEFAULT_SIM_MODE_ENV,
    SIM_MODE_LIVE,
    SIM_MODE_REPLAY,
)
from sim_core.domain.exceptions import EpisodeNotFoundError
from sim_core.infrastructure.storage.parquet_store import ParquetEpisodeStore
from sim_core.interfaces.serialization import (
    serialize_audit_event,
    serialize_episode_summary,
    serialize_public_config,
)

_DEFAULT_SIM_CORE_URL: Final[str] = "http://sim_core:8001"
_UPSTREAM_TIMEOUT_S: Final[float] = 4.0


def _http_to_ws_url(http_url: str, ws_path: str) -> str:
    """Convert an `http(s)://` base URL into a matching `ws(s)://` endpoint URL."""
    stripped = http_url.rstrip("/")
    if stripped.startswith("https://"):
        base_ws = "wss://" + stripped[len("https://") :]
    elif stripped.startswith("http://"):
        base_ws = "ws://" + stripped[len("http://") :]
    else:
        base_ws = stripped
    return f"{base_ws}{ws_path}"


def _resolve_artifacts_dir() -> Path:
    """Resolve the artifacts root directory from environment or repository default."""
    env_dir = os.environ.get(DEFAULT_ARTIFACTS_DIR_ENV)
    if env_dir:
        return Path(env_dir).resolve()
    return Path(__file__).resolve().parents[2] / "artifacts"


def create_api_app(
    config: AppConfig | None = None,
    artifacts_dir: Path | None = None,
    sim_mode: str | None = None,
    sim_core_url: str | None = None,
    enable_upstream_relay: bool = True,
) -> FastAPI:
    """Construct the public CitrusGuard-Sim FastAPI gateway application.

    Args:
        config: Optional preloaded `AppConfig` (loaded from YAML when omitted).
        artifacts_dir: Optional artifacts directory path for replay storage.
        sim_mode: Operating mode (`live` or `replay`). Defaults to `SIM_MODE` env var.
        sim_core_url: Upstream `sim_core` HTTP base URL. Defaults to `SIM_CORE_URL`.
        enable_upstream_relay: Whether to launch background WS relay tasks in `live` mode.

    Returns:
        Configured FastAPI application instance.
    """
    resolved_config = config if config is not None else load_app_config()
    resolved_artifacts = (
        artifacts_dir if artifacts_dir is not None else _resolve_artifacts_dir()
    )
    resolved_mode = (
        sim_mode
        if sim_mode is not None
        else os.environ.get(DEFAULT_SIM_MODE_ENV, SIM_MODE_LIVE).lower()
    )
    resolved_sim_url = (
        sim_core_url
        if sim_core_url is not None
        else os.environ.get(DEFAULT_SIM_CORE_URL_ENV, _DEFAULT_SIM_CORE_URL)
    )

    store = ParquetEpisodeStore(artifacts_dir=resolved_artifacts)
    replay_service = ReplayService(
        reader=store,
        max_points_limit=resolved_config.simulation.transport.max_replay_points_per_request,
    )

    queue_size = resolved_config.simulation.transport.ws_client_queue_size
    telemetry_hub = StreamHub(
        upstream_ws_url=_http_to_ws_url(resolved_sim_url, "/internal/ws/telemetry"),
        queue_size=queue_size,
    )
    camera_hub = StreamHub(
        upstream_ws_url=_http_to_ws_url(resolved_sim_url, "/internal/ws/cameras"),
        queue_size=queue_size,
    )

    http_client_holder: dict[str, httpx.AsyncClient] = {}

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        http_client_holder["client"] = httpx.AsyncClient(
            base_url=resolved_sim_url,
            timeout=_UPSTREAM_TIMEOUT_S,
        )
        if resolved_mode == SIM_MODE_LIVE and enable_upstream_relay:
            telemetry_hub.start()
            camera_hub.start()
        try:
            yield
        finally:
            await telemetry_hub.stop()
            await camera_hub.stop()
            await http_client_holder["client"].aclose()

    app = FastAPI(
        title="orchard_uav_sim Public API Gateway",
        version="0.1.0",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
        max_age=3600,
    )

    # Expose hubs on app state for testing and observability
    app.state.telemetry_hub = telemetry_hub
    app.state.camera_hub = camera_hub

    async def _proxy_post(
        path: str, json_body: dict[str, object] | None = None
    ) -> dict[str, object]:
        """Forward a control POST request to `sim_core` when running in live mode."""
        if resolved_mode != SIM_MODE_LIVE:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Live simulation controls are disabled in '{SIM_MODE_REPLAY}' mode.",
            )
        client = http_client_holder["client"]
        try:
            response = await client.post(path, json=json_body)
            response.raise_for_status()
            data: dict[str, object] = response.json()
            return data
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Failed to reach sim_core upstream at {resolved_sim_url}: {exc}",
            ) from exc

    @app.get("/health", response_model=HealthResponse)
    async def health() -> HealthResponse:
        """Report gateway health, operating mode, and upstream `sim_core` connectivity."""
        reachable = False
        if resolved_mode == SIM_MODE_LIVE:
            try:
                resp = await http_client_holder["client"].get("/health")
                reachable = resp.status_code == status.HTTP_200_OK
            except httpx.HTTPError:
                reachable = False

        return HealthResponse(
            status="ok",
            service="api",
            sim_mode=resolved_mode,
            sim_core_reachable=reachable,
            mission_name=resolved_config.mission.name,
            config_hash=resolved_config.config_hash,
        )

    @app.get("/api/v1/config")
    def get_public_config() -> dict[str, object]:
        """Return public simulation geometry, camera specs, and safety limits."""
        payload = serialize_public_config(resolved_config)
        payload["sim_mode"] = resolved_mode
        return payload

    @app.get("/api/v1/simulation/state")
    async def get_live_state() -> dict[str, object]:
        """Fetch a single on-demand telemetry snapshot from `sim_core`."""
        if resolved_mode != SIM_MODE_LIVE:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Live simulation state unavailable in replay mode.",
            )
        try:
            resp = await http_client_holder["client"].get("/internal/state")
            resp.raise_for_status()
            data: dict[str, object] = resp.json()
            return data
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Unable to fetch state from sim_core: {exc}",
            ) from exc

    @app.post("/api/v1/simulation/teleop")
    async def send_teleop(request: TeleopRequest) -> dict[str, object]:
        """Send a body-frame velocity/yaw-rate manual teleoperation setpoint."""
        return await _proxy_post("/internal/teleop", request.model_dump())

    @app.post("/api/v1/simulation/estop")
    async def trigger_estop() -> dict[str, object]:
        """Immediately engage Emergency Stop on the live UAV."""
        return await _proxy_post("/internal/estop")

    @app.post("/api/v1/simulation/arm")
    async def arm_motors(request: ArmRequest) -> dict[str, object]:
        """Arm (start) or disarm (stop) UAV propulsion motors."""
        return await _proxy_post("/internal/arm", request.model_dump())

    @app.post("/api/v1/simulation/trick")
    async def trigger_trick(request: TrickRequest) -> dict[str, object]:
        """Trigger a 360-degree acrobatic maneuver (BACKFLIP, ROLL_CCW, ROLL_CW)."""
        return await _proxy_post("/internal/trick", request.model_dump())

    @app.post("/api/v1/simulation/reset")
    async def reset_simulation(request: ResetRequest) -> dict[str, object]:
        """Reset the live episode deterministically, clearing E-Stop."""
        return await _proxy_post("/internal/reset", request.model_dump())

    @app.post("/api/v1/simulation/recording")
    async def toggle_recording(request: RecordingRequest) -> dict[str, object]:
        """Start or stop recording the current live episode to disk."""
        return await _proxy_post("/internal/recording", request.model_dump())

    @app.get("/api/v1/replays", response_model=list[EpisodeSummarySchema])
    def list_replays() -> list[EpisodeSummarySchema]:
        """List all recorded episode summaries available in `artifacts/episodes/`."""
        summaries = replay_service.list_episodes()
        return [
            EpisodeSummarySchema.model_validate(serialize_episode_summary(item))
            for item in summaries
        ]

    @app.get("/api/v1/replays/{run_id}", response_model=EpisodeDetailResponse)
    def get_replay(
        run_id: str,
        max_points: int | None = Query(default=None, ge=1),
    ) -> EpisodeDetailResponse:
        """Load full metadata, telemetry time series, and audit events for a replay."""
        try:
            summary, rows, events = replay_service.load_episode(
                run_id=run_id, max_points=max_points
            )
        except EpisodeNotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

        return EpisodeDetailResponse(
            summary=EpisodeSummarySchema.model_validate(serialize_episode_summary(summary)),
            telemetry=rows,
            events=[
                AuditEventSchema.model_validate(serialize_audit_event(ev)) for ev in events
            ],
        )

    @app.websocket("/ws/telemetry")
    async def ws_telemetry(websocket: WebSocket) -> None:
        """Stream live telemetry snapshots to a browser cockpit client."""
        await websocket.accept()
        queue = telemetry_hub.subscribe()
        try:
            while True:
                raw_payload = await queue.get()
                await websocket.send_text(raw_payload)
        except WebSocketDisconnect:
            return
        finally:
            telemetry_hub.unsubscribe(queue)

    @app.websocket("/ws/cameras")
    async def ws_cameras(websocket: WebSocket) -> None:
        """Stream live dual-camera JPEG bundles to a browser cockpit client."""
        await websocket.accept()
        queue = camera_hub.subscribe()
        try:
            while True:
                raw_payload = await queue.get()
                await websocket.send_text(raw_payload)
        except WebSocketDisconnect:
            return
        finally:
            camera_hub.unsubscribe(queue)

    @app.websocket("/ws/teleop")
    async def ws_teleop(websocket: WebSocket) -> None:
        """Low-latency bidirectional teleop proxy directly to `sim_core` WebSocket."""
        await websocket.accept()
        if resolved_mode != SIM_MODE_LIVE:
            await websocket.close(code=1008, reason="Teleop unavailable in replay mode")
            return

        upstream_url = _http_to_ws_url(resolved_sim_url, "/internal/ws/teleop")
        try:
            async with websockets.connect(upstream_url, ping_interval=15.0) as upstream:
                async def _client_to_upstream() -> None:
                    while True:
                        msg = await websocket.receive_text()
                        await upstream.send(msg)

                async def _upstream_to_client() -> None:
                    async for ack in upstream:
                        if isinstance(ack, bytes):
                            await websocket.send_text(ack.decode("utf-8"))
                        else:
                            await websocket.send_text(ack)

                c2u = asyncio.create_task(_client_to_upstream())
                u2c = asyncio.create_task(_upstream_to_client())
                done, pending = await asyncio.wait(
                    {c2u, u2c}, return_when=asyncio.FIRST_COMPLETED
                )
                for task in pending:
                    task.cancel()
                for task in done:
                    _ = task.exception()
        except (WebSocketDisconnect, Exception):
            return

    return app


app = create_api_app()
