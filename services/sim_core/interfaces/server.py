"""Internal FastAPI runtime server hosting MuJoCo SimulationRuntime inside sim_core."""

from __future__ import annotations

import asyncio
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from sim_core.application import SimulationRuntime
from sim_core.config import load_app_config
from sim_core.config.constants import DEFAULT_ARTIFACTS_DIR_ENV
from sim_core.domain import AcrobaticTrick, TeleopCommand
from sim_core.infrastructure.mujoco import MuJoCoPhysicsEngine
from sim_core.infrastructure.storage import ParquetEpisodeStore
from sim_core.infrastructure.vision import OpenCvArUcoDetector
from sim_core.interfaces.serialization import (
    serialize_camera_bundle,
    serialize_episode_summary,
    serialize_telemetry,
)


class InternalTeleopRequest(BaseModel):
    """Teleop velocity command payload received from the API gateway."""

    vx_mps: float = 0.0
    vy_mps: float = 0.0
    vz_mps: float = 0.0
    yaw_rate_radps: float = 0.0


class InternalResetRequest(BaseModel):
    """Simulation reset parameters received from the API gateway."""

    seed: int | None = None
    record_episode: bool = False


class InternalRecordingRequest(BaseModel):
    """Toggle payload to start or stop episode recording."""

    enabled: bool


class InternalArmRequest(BaseModel):
    """Request payload to arm or disarm UAV propulsion motors."""

    armed: bool


class InternalTrickRequest(BaseModel):
    """Request payload to trigger a 360-degree acrobatic maneuver."""

    trick: Literal["BACKFLIP", "ROLL_CCW", "ROLL_CW"]


def _resolve_artifacts_dir() -> Path:
    """Resolve the writable artifacts directory from environment or repository root."""
    env_dir = os.environ.get(DEFAULT_ARTIFACTS_DIR_ENV)
    if env_dir:
        return Path(env_dir).resolve()
    return Path(__file__).resolve().parents[3] / "artifacts"


def create_sim_core_app() -> FastAPI:
    """Build the internal `sim_core` FastAPI application with managed runtime lifecycle."""
    config = load_app_config()
    artifacts_dir = _resolve_artifacts_dir()
    runtime_holder: dict[str, SimulationRuntime] = {}

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        physics = MuJoCoPhysicsEngine(config=config, artifacts_dir=artifacts_dir)
        detector = OpenCvArUcoDetector(
            aruco_config=config.sensors.aruco,
            jpeg_quality=config.simulation.transport.jpeg_quality,
        )
        recorder = ParquetEpisodeStore(artifacts_dir=artifacts_dir)
        runtime = SimulationRuntime(
            config=config,
            physics=physics,
            detector=detector,
            recorder=recorder,
        )
        runtime_holder["runtime"] = runtime
        runtime.start()
        try:
            yield
        finally:
            runtime.stop()

    app = FastAPI(title="orchard_uav_sim Core Runtime", version="0.1.0", lifespan=lifespan)

    @app.get("/health")
    def health() -> dict[str, object]:
        """Return sim_core runtime liveness and current simulation clock."""
        runtime = runtime_holder["runtime"]
        snap = runtime.get_latest_telemetry()
        return {
            "status": "ok",
            "service": "sim_core",
            "run_id": snap.run_id,
            "sim_time_s": round(snap.sim_time_s, 3),
            "mode": snap.mode.value,
        }

    @app.get("/internal/state")
    def get_state() -> dict[str, object]:
        """Return the latest telemetry snapshot from the lock-free mailbox."""
        return serialize_telemetry(runtime_holder["runtime"].get_latest_telemetry())

    @app.get("/internal/cameras")
    def get_cameras() -> dict[str, object]:
        """Return the latest dual-camera JPEG bundle from the mailbox."""
        return serialize_camera_bundle(runtime_holder["runtime"].get_latest_cameras())

    @app.post("/internal/teleop")
    def set_teleop(payload: InternalTeleopRequest) -> dict[str, object]:
        """Apply a body-frame manual teleoperation setpoint."""
        runtime_holder["runtime"].set_teleop(
            TeleopCommand(
                vx_mps=payload.vx_mps,
                vy_mps=payload.vy_mps,
                vz_mps=payload.vz_mps,
                yaw_rate_radps=payload.yaw_rate_radps,
            )
        )
        return {"accepted": True}

    @app.post("/internal/estop")
    def trigger_estop() -> dict[str, object]:
        """Immediately latch Emergency Stop."""
        runtime_holder["runtime"].trigger_estop()
        return {"estop_active": True, "motors_armed": False}

    @app.post("/internal/arm")
    def set_motors_armed(payload: InternalArmRequest) -> dict[str, object]:
        """Arm or disarm UAV propulsion motors."""
        resulting = runtime_holder["runtime"].set_motors_armed(payload.armed)
        return {"motors_armed": resulting}

    @app.post("/internal/trick")
    def trigger_trick(payload: InternalTrickRequest) -> dict[str, object]:
        """Trigger a 360-degree acrobatic maneuver (BACKFLIP, ROLL_CCW, ROLL_CW)."""
        accepted, reason = runtime_holder["runtime"].trigger_trick(
            AcrobaticTrick(payload.trick)
        )
        return {"accepted": accepted, "trick": payload.trick, "reason": reason}

    @app.post("/internal/reset")
    def reset_simulation(payload: InternalResetRequest) -> dict[str, object]:
        """Schedule a deterministic simulation reset."""
        run_id = runtime_holder["runtime"].request_reset(
            seed=payload.seed,
            record_episode=payload.record_episode,
        )
        return {"reset": True, "run_id": run_id}

    @app.post("/internal/recording")
    def toggle_recording(payload: InternalRecordingRequest) -> dict[str, object]:
        """Start or stop live episode recording."""
        runtime = runtime_holder["runtime"]
        runtime.set_recording(payload.enabled)
        summary = runtime.get_last_saved_summary()
        return {
            "requested_recording": payload.enabled,
            "last_saved_summary": (
                serialize_episode_summary(summary) if summary is not None else None
            ),
        }

    @app.websocket("/internal/ws/telemetry")
    async def ws_telemetry(websocket: WebSocket) -> None:
        """Stream latest telemetry snapshots at configured cadence without stalling physics."""
        await websocket.accept()
        period_s = 1.0 / config.simulation.timing.telemetry_rate_hz
        runtime = runtime_holder["runtime"]
        try:
            while True:
                payload = serialize_telemetry(runtime.get_latest_telemetry())
                await websocket.send_json(payload)
                await asyncio.sleep(period_s)
        except WebSocketDisconnect:
            return

    @app.websocket("/internal/ws/cameras")
    async def ws_cameras(websocket: WebSocket) -> None:
        """Stream latest dual-camera JPEG bundles at configured camera cadence."""
        await websocket.accept()
        period_s = 1.0 / config.simulation.timing.camera_rate_hz
        runtime = runtime_holder["runtime"]
        try:
            while True:
                payload = serialize_camera_bundle(runtime.get_latest_cameras())
                await websocket.send_json(payload)
                await asyncio.sleep(period_s)
        except WebSocketDisconnect:
            return

    @app.websocket("/internal/ws/teleop")
    async def ws_teleop(websocket: WebSocket) -> None:
        """Receive ultra-low-latency body-frame teleop commands directly over WebSocket."""
        await websocket.accept()
        runtime = runtime_holder["runtime"]
        try:
            while True:
                data = await websocket.receive_json()
                runtime.set_teleop(
                    TeleopCommand(
                        vx_mps=float(data.get("vx_mps", 0.0)),
                        vy_mps=float(data.get("vy_mps", 0.0)),
                        vz_mps=float(data.get("vz_mps", 0.0)),
                        yaw_rate_radps=float(data.get("yaw_rate_radps", 0.0)),
                    )
                )
                client_ts_ms = data.get("client_ts_ms")
                if client_ts_ms is not None:
                    await websocket.send_json({"ack": True, "client_ts_ms": client_ts_ms})
        except WebSocketDisconnect:
            return

    return app


app = create_sim_core_app()
