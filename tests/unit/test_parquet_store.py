"""Unit tests for Parquet + JSONL episode persistence and replay loading."""

from __future__ import annotations

from pathlib import Path

import pytest

from sim_core.domain import (
    ArUcoDetection,
    AuditEvent,
    DroneState,
    EpisodeMetadata,
    EpisodeNotFoundError,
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


def _make_snapshot(seq: int, sim_time_s: float, altitude_m: float) -> TelemetrySnapshot:
    """Create a deterministic TelemetrySnapshot fixture."""
    return TelemetrySnapshot(
        run_id="unit_test_ep",
        seq=seq,
        sim_time_s=sim_time_s,
        wall_time_ms=1700000000000 + seq * 50,
        budget_remaining_s=60.0 - sim_time_s,
        mode=FlightMode.TELEOP,
        recording=True,
        drone=DroneState(
            sim_time_s=sim_time_s,
            pose=Pose3D(
                position=Vector3(0.1 * seq, 0.0, altitude_m),
                orientation=EulerAngles(0.0, 0.0, 0.0),
            ),
            twist=Twist3D(linear=Vector3(0.5, 0.0, 0.0), angular=Vector3(0.0, 0.0, 0.0)),
        ),
        imu=ImuSample(
            linear_acceleration=Vector3(0.0, 0.0, 9.81),
            angular_velocity=Vector3(0.0, 0.0, 0.0),
        ),
        rangefinder=RangefinderSample(distance_m=altitude_m, valid=True),
        teleop_applied=TeleopCommand(vx_mps=0.5, vy_mps=0.0, vz_mps=0.0, yaw_rate_radps=0.0),
        safety=SafetyStatus(
            estop_active=False,
            geofence_clamped=False,
            deadman_expired=False,
            budget_exhausted=False,
        ),
        aruco_detections=(
            ArUcoDetection(
                marker_id=0,
                center_px=(160.0, 120.0),
                corners_px=((140.0, 100.0), (180.0, 100.0), (180.0, 140.0), (140.0, 140.0)),
            ),
        ),
    )


def test_parquet_episode_round_trip(tmp_path: Path) -> None:
    """Recorded telemetry samples and audit events persist and reload accurately."""
    store = ParquetEpisodeStore(artifacts_dir=tmp_path)
    metadata = EpisodeMetadata(
        run_id="ep_roundtrip_001",
        schema_version="1.0.0",
        mission_name="phase0_teleop",
        seed=42,
        config_hash="abc123",
        created_at_utc="2026-12-26T18:00:00Z",
    )

    store.start_episode(metadata)
    assert store.is_recording
    store.record_event(
        AuditEvent(
            sim_time_s=0.0,
            wall_time_ms=1700000000000,
            event_type=EventType.EPISODE_STARTED,
            message="Started recording",
            payload={"seed": 42},
        )
    )
    for idx in range(5):
        snap = _make_snapshot(seq=idx, sim_time_s=idx * 0.05, altitude_m=0.5 + idx * 0.2)
        store.record_sample(snap)

    summary = store.finalize_episode()
    assert not store.is_recording
    assert summary.sample_count == 5
    assert summary.event_count == 1
    assert summary.max_altitude_m == pytest.approx(1.3)
    assert summary.aruco_frames_with_lock == 5

    episodes = store.list_episodes()
    assert len(episodes) == 1
    assert episodes[0].metadata.run_id == "ep_roundtrip_001"

    loaded_summary, rows, events = store.load_episode("ep_roundtrip_001", max_points=100)
    assert loaded_summary.sample_count == 5
    assert len(rows) == 5
    assert len(events) == 1
    assert events[0].event_type is EventType.EPISODE_STARTED


def test_parquet_store_rejects_path_traversal(tmp_path: Path) -> None:
    """Invalid run_id strings with path separators raise EpisodeNotFoundError."""
    store = ParquetEpisodeStore(artifacts_dir=tmp_path)
    with pytest.raises(EpisodeNotFoundError):
        store.load_episode("../etc/passwd", max_points=10)
