"""Apache Parquet + JSONL + Summary JSON episode persistence adapter."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Final

import pyarrow as pa
import pyarrow.parquet as pq

from sim_core.config.constants import (
    EPISODES_SUBDIR,
    EVENTS_FILENAME,
    SUMMARY_FILENAME,
    TELEMETRY_FILENAME,
)
from sim_core.domain.entities import (
    AuditEvent,
    EpisodeMetadata,
    EpisodeSummary,
    TelemetrySnapshot,
)
from sim_core.domain.enums import EventType
from sim_core.domain.exceptions import EpisodeNotFoundError

_RUN_ID_PATTERN: Final[re.Pattern[str]] = re.compile(r"^[A-Za-z0-9_\-]+$")


def _validate_run_id(run_id: str) -> str:
    """Validate an episode run_id to prevent path traversal vulnerabilities."""
    if not _RUN_ID_PATTERN.match(run_id):
        raise EpisodeNotFoundError(f"Invalid episode identifier: '{run_id}'.")
    return run_id


def _snapshot_to_row(snapshot: TelemetrySnapshot) -> dict[str, object]:
    """Flatten a `TelemetrySnapshot` into a columnar Parquet row dictionary."""
    pos = snapshot.drone.pose.position
    ori = snapshot.drone.pose.orientation
    lin = snapshot.drone.twist.linear
    ang = snapshot.drone.twist.angular
    acc = snapshot.imu.linear_acceleration
    gyr = snapshot.imu.angular_velocity
    cmd = snapshot.teleop_applied

    return {
        "seq": snapshot.seq,
        "sim_time_s": snapshot.sim_time_s,
        "wall_time_ms": snapshot.wall_time_ms,
        "budget_remaining_s": snapshot.budget_remaining_s,
        "mode": snapshot.mode.value,
        "x": pos.x,
        "y": pos.y,
        "z": pos.z,
        "roll": ori.roll,
        "pitch": ori.pitch,
        "yaw": ori.yaw,
        "vx": lin.x,
        "vy": lin.y,
        "vz": lin.z,
        "wx": ang.x,
        "wy": ang.y,
        "wz": ang.z,
        "imu_ax": acc.x,
        "imu_ay": acc.y,
        "imu_az": acc.z,
        "imu_gx": gyr.x,
        "imu_gy": gyr.y,
        "imu_gz": gyr.z,
        "rangefinder_m": snapshot.rangefinder.distance_m,
        "rangefinder_valid": snapshot.rangefinder.valid,
        "cmd_vx": cmd.vx_mps,
        "cmd_vy": cmd.vy_mps,
        "cmd_vz": cmd.vz_mps,
        "cmd_yaw_rate": cmd.yaw_rate_radps,
        "estop_active": snapshot.safety.estop_active,
        "motors_armed": snapshot.safety.motors_armed,
        "geofence_clamped": snapshot.safety.geofence_clamped,
        "battery_soc_pct": snapshot.battery.soc_pct,
        "battery_voltage_v": snapshot.battery.voltage_v,
        "battery_current_a": snapshot.battery.current_a,
        "aruco_count": len(snapshot.aruco_detections),
        "aruco_ids_json": json.dumps([det.marker_id for det in snapshot.aruco_detections]),
    }


def _summary_to_dict(summary: EpisodeSummary) -> dict[str, object]:
    """Serialize `EpisodeSummary` into a JSON-compatible dictionary."""
    return {
        "run_id": summary.metadata.run_id,
        "schema_version": summary.metadata.schema_version,
        "mission_name": summary.metadata.mission_name,
        "seed": summary.metadata.seed,
        "config_hash": summary.metadata.config_hash,
        "created_at_utc": summary.metadata.created_at_utc,
        "duration_s": summary.duration_s,
        "sample_count": summary.sample_count,
        "event_count": summary.event_count,
        "max_altitude_m": summary.max_altitude_m,
        "estop_triggered": summary.estop_triggered,
        "aruco_frames_with_lock": summary.aruco_frames_with_lock,
        "landing_classification": summary.landing_classification,
        "landing_impact_vz_mps": summary.landing_impact_vz_mps,
        "landing_error_cm": summary.landing_error_cm,
        "landed_on_pad": summary.landed_on_pad,
    }


def _summary_from_dict(data: dict[str, object]) -> EpisodeSummary:
    """Deserialize a JSON dictionary into an immutable `EpisodeSummary`."""
    metadata = EpisodeMetadata(
        run_id=str(data["run_id"]),
        schema_version=str(data["schema_version"]),
        mission_name=str(data["mission_name"]),
        seed=int(str(data["seed"])),
        config_hash=str(data["config_hash"]),
        created_at_utc=str(data["created_at_utc"]),
    )
    raw_class = data.get("landing_classification")
    raw_vz = data.get("landing_impact_vz_mps")
    raw_err = data.get("landing_error_cm")
    raw_on_pad = data.get("landed_on_pad")
    return EpisodeSummary(
        metadata=metadata,
        duration_s=float(str(data["duration_s"])),
        sample_count=int(str(data["sample_count"])),
        event_count=int(str(data["event_count"])),
        max_altitude_m=float(str(data["max_altitude_m"])),
        estop_triggered=bool(data["estop_triggered"]),
        aruco_frames_with_lock=int(str(data.get("aruco_frames_with_lock", 0))),
        landing_classification=str(raw_class) if raw_class is not None else None,
        landing_impact_vz_mps=float(str(raw_vz)) if raw_vz is not None else None,
        landing_error_cm=float(str(raw_err)) if raw_err is not None else None,
        landed_on_pad=bool(raw_on_pad) if raw_on_pad is not None else None,
    )


class ParquetEpisodeStore:
    """File-backed Parquet + JSONL adapter implementing recorder and reader ports."""

    def __init__(self, artifacts_dir: Path) -> None:
        """Initialize the episode store pointing to `<artifacts_dir>/episodes/`.

        Args:
            artifacts_dir: Root artifacts directory.
        """
        self._episodes_dir = artifacts_dir / EPISODES_SUBDIR
        self._episodes_dir.mkdir(parents=True, exist_ok=True)
        self._active_metadata: EpisodeMetadata | None = None
        self._rows: list[dict[str, object]] = []
        self._events: list[AuditEvent] = []
        self._max_altitude_m: float = 0.0
        self._estop_triggered: bool = False
        self._aruco_frames_with_lock: int = 0
        self._landing_classification: str | None = None
        self._landing_impact_vz_mps: float | None = None
        self._landing_error_cm: float | None = None
        self._landed_on_pad: bool | None = None

    @property
    def is_recording(self) -> bool:
        """Return True while an episode recording buffer is active."""
        return self._active_metadata is not None

    def start_episode(self, metadata: EpisodeMetadata) -> None:
        """Begin buffering a new episode with validated metadata.

        Args:
            metadata: Episode identity and seed metadata.
        """
        _validate_run_id(metadata.run_id)
        self._active_metadata = metadata
        self._rows = []
        self._events = []
        self._max_altitude_m = 0.0
        self._estop_triggered = False
        self._aruco_frames_with_lock = 0
        self._landing_classification = None
        self._landing_impact_vz_mps = None
        self._landing_error_cm = None
        self._landed_on_pad = None

    def record_sample(self, snapshot: TelemetrySnapshot) -> None:
        """Buffer a telemetry snapshot if recording is active."""
        if self._active_metadata is None:
            return
        self._rows.append(_snapshot_to_row(snapshot))
        alt = snapshot.drone.pose.position.z
        if alt > self._max_altitude_m:
            self._max_altitude_m = alt
        if snapshot.safety.estop_active:
            self._estop_triggered = True
        if snapshot.aruco_detections:
            self._aruco_frames_with_lock += 1
        if snapshot.last_landing is not None:
            self._landing_classification = snapshot.last_landing.classification
            self._landing_impact_vz_mps = snapshot.last_landing.impact_vz_mps
            self._landing_error_cm = snapshot.last_landing.landing_error_cm
            self._landed_on_pad = snapshot.last_landing.on_pad

    def record_event(self, event: AuditEvent) -> None:
        """Buffer a discrete audit event if recording is active."""
        if self._active_metadata is None:
            return
        self._events.append(event)
        if event.event_type is EventType.ESTOP_TRIGGERED:
            self._estop_triggered = True

    def finalize_episode(self) -> EpisodeSummary:
        """Write buffered Parquet, JSONL, and summary files and close the active episode.

        Returns:
            Persisted `EpisodeSummary`.

        Raises:
            RuntimeError: If no episode recording is currently active.
        """
        if self._active_metadata is None:
            raise RuntimeError("Cannot finalize episode: no active recording.")

        metadata = self._active_metadata
        episode_dir = self._episodes_dir / metadata.run_id
        episode_dir.mkdir(parents=True, exist_ok=True)

        duration_s = 0.0
        if len(self._rows) >= 2:
            first_t = float(str(self._rows[0]["sim_time_s"]))
            last_t = float(str(self._rows[-1]["sim_time_s"]))
            duration_s = max(0.0, last_t - first_t)
        elif len(self._rows) == 1:
            duration_s = float(str(self._rows[0]["sim_time_s"]))

        parquet_path = episode_dir / TELEMETRY_FILENAME
        if self._rows:
            table = pa.Table.from_pylist(self._rows)
        else:
            table = pa.table({"seq": pa.array([], type=pa.int64())})
        pq.write_table(table, parquet_path)

        events_path = episode_dir / EVENTS_FILENAME
        with events_path.open("w", encoding="utf-8") as handle:
            for event in self._events:
                handle.write(
                    json.dumps(
                        {
                            "sim_time_s": event.sim_time_s,
                            "wall_time_ms": event.wall_time_ms,
                            "event_type": event.event_type.value,
                            "message": event.message,
                            "payload": event.payload,
                        }
                    )
                    + "\n"
                )

        summary = EpisodeSummary(
            metadata=metadata,
            duration_s=round(duration_s, 4),
            sample_count=len(self._rows),
            event_count=len(self._events),
            max_altitude_m=round(self._max_altitude_m, 4),
            estop_triggered=self._estop_triggered,
            aruco_frames_with_lock=self._aruco_frames_with_lock,
            landing_classification=self._landing_classification,
            landing_impact_vz_mps=self._landing_impact_vz_mps,
            landing_error_cm=self._landing_error_cm,
            landed_on_pad=self._landed_on_pad,
        )
        summary_path = episode_dir / SUMMARY_FILENAME
        summary_path.write_text(
            json.dumps(_summary_to_dict(summary), indent=2) + "\n",
            encoding="utf-8",
        )

        self._active_metadata = None
        self._rows = []
        self._events = []
        return summary

    def list_episodes(self) -> list[EpisodeSummary]:
        """List all persisted episodes sorted newest-first by creation timestamp."""
        summaries: list[EpisodeSummary] = []
        if not self._episodes_dir.is_dir():
            return summaries

        for child in self._episodes_dir.iterdir():
            summary_path = child / SUMMARY_FILENAME
            if not child.is_dir() or not summary_path.is_file():
                continue
            try:
                raw = json.loads(summary_path.read_text(encoding="utf-8"))
                summaries.append(_summary_from_dict(raw))
            except (json.JSONDecodeError, KeyError, ValueError):
                continue

        summaries.sort(key=lambda item: item.metadata.created_at_utc, reverse=True)
        return summaries

    def load_episode(
        self, run_id: str, max_points: int
    ) -> tuple[EpisodeSummary, list[dict[str, object]], list[AuditEvent]]:
        """Load summary, telemetry rows, and audit events for a recorded episode.

        Args:
            run_id: Validated episode directory identifier.
            max_points: Upper bound on telemetry rows returned.

        Returns:
            Tuple of `(summary, telemetry_rows, audit_events)`.

        Raises:
            EpisodeNotFoundError: If the episode directory or summary file is missing.
        """
        safe_id = _validate_run_id(run_id)
        episode_dir = self._episodes_dir / safe_id
        summary_path = episode_dir / SUMMARY_FILENAME
        parquet_path = episode_dir / TELEMETRY_FILENAME
        events_path = episode_dir / EVENTS_FILENAME

        if not summary_path.is_file() or not parquet_path.is_file():
            raise EpisodeNotFoundError(f"Episode '{safe_id}' not found.")

        summary = _summary_from_dict(json.loads(summary_path.read_text(encoding="utf-8")))
        table = pq.read_table(parquet_path)
        rows: list[dict[str, object]] = table.to_pylist()
        if max_points > 0 and len(rows) > max_points:
            stride = max(1, len(rows) // max_points)
            rows = rows[::stride][:max_points]

        events: list[AuditEvent] = []
        if events_path.is_file():
            for line in events_path.read_text(encoding="utf-8").splitlines():
                if not line.strip():
                    continue
                item = json.loads(line)
                events.append(
                    AuditEvent(
                        sim_time_s=float(item["sim_time_s"]),
                        wall_time_ms=int(item["wall_time_ms"]),
                        event_type=EventType(item["event_type"]),
                        message=str(item["message"]),
                        payload=dict(item.get("payload", {})),
                    )
                )

        return (summary, rows, events)
