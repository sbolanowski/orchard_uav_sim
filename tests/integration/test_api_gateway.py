"""Integration & contract tests for the lightweight public FastAPI gateway."""

from __future__ import annotations

import ast
from pathlib import Path

from fastapi.testclient import TestClient

from api.main import create_api_app
from sim_core.config import load_app_config
from sim_core.domain import (
    AuditEvent,
    DroneState,
    EpisodeMetadata,
    EulerAngles,
    EventType,
    FlightMode,
    ImuSample,
    Pose3D,
    RangefinderSample,
    SafetyStatus,
    TelemetrySnapshot,
    TeleopCommand,
    Twist3D,
    Vector3,
)
from sim_core.infrastructure.storage import ParquetEpisodeStore

FORBIDDEN_API_IMPORTS = frozenset({"mujoco", "cv2", "PIL"})


def _seed_sample_episode(artifacts_dir: Path, run_id: str) -> None:
    """Persist a deterministic recorded episode fixture into `artifacts_dir`."""
    store = ParquetEpisodeStore(artifacts_dir=artifacts_dir)
    store.start_episode(
        EpisodeMetadata(
            run_id=run_id,
            schema_version="1.0.0",
            mission_name="phase0_teleop",
            seed=42,
            config_hash="deadbeef",
            created_at_utc="2026-12-26T18:30:00Z",
        )
    )
    store.record_event(
        AuditEvent(
            sim_time_s=0.0,
            wall_time_ms=1700000000000,
            event_type=EventType.EPISODE_STARTED,
            message="Started fixture episode.",
        )
    )
    for idx in range(4):
        store.record_sample(
            TelemetrySnapshot(
                run_id=run_id,
                seq=idx + 1,
                sim_time_s=idx * 0.1,
                wall_time_ms=1700000000000 + idx * 100,
                budget_remaining_s=60.0 - idx * 0.1,
                mode=FlightMode.TELEOP,
                recording=True,
                drone=DroneState(
                    sim_time_s=idx * 0.1,
                    pose=Pose3D(
                        position=Vector3(0.0, 0.0, 0.2 + idx * 0.3),
                        orientation=EulerAngles(0.0, 0.0, 0.0),
                    ),
                    twist=Twist3D(linear=Vector3(0.0, 0.0, 0.3), angular=Vector3(0.0, 0.0, 0.0)),
                ),
                imu=ImuSample(
                    linear_acceleration=Vector3(0.0, 0.0, 9.81),
                    angular_velocity=Vector3(0.0, 0.0, 0.0),
                ),
                rangefinder=RangefinderSample(distance_m=0.2 + idx * 0.3, valid=True),
                teleop_applied=TeleopCommand(vz_mps=0.3),
                safety=SafetyStatus(
                    estop_active=False,
                    geofence_clamped=False,
                    deadman_expired=False,
                    budget_exhausted=False,
                ),
            )
        )
    store.finalize_episode()


def test_api_replay_mode_endpoints_and_disabled_live_controls(tmp_path: Path) -> None:
    """In replay mode, health/config/replays succeed while live controls return 503."""
    _seed_sample_episode(tmp_path, "sample_replay_01")
    app = create_api_app(
        config=load_app_config(),
        artifacts_dir=tmp_path,
        sim_mode="replay",
        enable_upstream_relay=False,
    )

    with TestClient(app) as client:
        health = client.get("/health")
        assert health.status_code == 200
        body = health.json()
        assert body["sim_mode"] == "replay"
        assert body["status"] == "ok"

        cfg = client.get("/api/v1/config")
        assert cfg.status_code == 200
        assert cfg.json()["timing"]["autonomy_budget_s"] == 60.0
        assert len(cfg.json()["landing_pad"]["aruco_marker_ids"]) == 4

        replays = client.get("/api/v1/replays")
        assert replays.status_code == 200
        assert len(replays.json()) == 1
        assert replays.json()[0]["run_id"] == "sample_replay_01"

        detail = client.get("/api/v1/replays/sample_replay_01")
        assert detail.status_code == 200
        assert detail.json()["summary"]["sample_count"] == 4
        assert len(detail.json()["telemetry"]) == 4
        assert len(detail.json()["events"]) == 1

        missing = client.get("/api/v1/replays/does_not_exist")
        assert missing.status_code == 404

        teleop = client.post("/api/v1/simulation/teleop", json={"vx_mps": 0.5})
        assert teleop.status_code == 503


def test_api_websocket_telemetry_fanout(tmp_path: Path) -> None:
    """WebSocket subscribers receive broadcasted telemetry JSON frames immediately."""
    app = create_api_app(
        config=load_app_config(),
        artifacts_dir=tmp_path,
        sim_mode="live",
        enable_upstream_relay=False,
    )
    sample_frame: dict[str, object] = {
        "run_id": "ws_test_01",
        "seq": 1,
        "sim_time_s": 0.25,
        "mode": "TELEOP",
    }

    with TestClient(app) as client:
        app.state.telemetry_hub.publish_local(sample_frame)
        with client.websocket_connect("/ws/telemetry") as ws:
            received = ws.receive_json()
            assert received["run_id"] == "ws_test_01"
            assert received["seq"] == 1


def test_api_service_has_zero_mujoco_or_opencv_imports() -> None:
    """Verify lightweight gateway invariant: services/api never imports MuJoCo or OpenCV."""
    api_dir = Path(__file__).resolve().parents[2] / "services" / "api"
    for py_file in api_dir.glob("*.py"):
        tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    assert alias.name.split(".")[0] not in FORBIDDEN_API_IMPORTS
            elif isinstance(node, ast.ImportFrom) and node.module:
                assert node.module.split(".")[0] not in FORBIDDEN_API_IMPORTS
