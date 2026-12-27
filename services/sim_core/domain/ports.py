"""Clean Architecture port definitions (Protocols) decoupled from frameworks."""

from __future__ import annotations

from typing import Protocol

from sim_core.domain.entities import (
    AuditEvent,
    DroneState,
    EpisodeMetadata,
    EpisodeSummary,
    ImuSample,
    RangefinderSample,
    TelemetrySnapshot,
)
from sim_core.domain.enums import AcrobaticTrick, CameraId
from sim_core.domain.value_objects import ArUcoDetection, TeleopCommand


class PhysicsEnginePort(Protocol):
    """Port abstracting the UAV physics simulator and camera renderer."""

    def reset(self, seed: int) -> DroneState:
        """Reset simulation state deterministically using the supplied RNG seed.

        Args:
            seed: Deterministic integer seed.

        Returns:
            Initial `DroneState` immediately after reset.
        """
        ...

    def step(self, command: TeleopCommand, estop_active: bool) -> DroneState:
        """Advance physics by one fixed timestep under the given command.

        Args:
            command: Safe, clamped body-frame velocity/yaw setpoint.
            estop_active: When True, propulsion is cut and active stabilization halts.

        Returns:
            Updated `DroneState` after the physics step.
        """
        ...

    def read_drone_state(self) -> DroneState:
        """Return the current kinematic `DroneState` without stepping physics."""
        ...

    def read_imu(self) -> ImuSample:
        """Read the latest simulated IMU sample in Body FLU frame."""
        ...

    def read_rangefinder(self) -> RangefinderSample:
        """Read the latest downward 1D rangefinder distance sample."""
        ...

    def read_obstacle_collision(self) -> str | None:
        """Return the obstacle ID currently contacting the UAV collider, or None."""
        ...

    def trigger_trick(self, trick: AcrobaticTrick) -> bool:
        """Initiate an acrobatic 360-degree flip or roll maneuver if idle."""
        ...

    def read_active_trick(self) -> AcrobaticTrick | None:
        """Return the currently executing acrobatic maneuver, or None."""
        ...

    def render_camera_rgb(self, camera_id: CameraId) -> tuple[bytes, int, int]:
        """Render an uncompressed RGB24 byte buffer from the requested camera.

        Args:
            camera_id: Logical camera to render (`FRONT` or `DOWNWARD`).

        Returns:
            Tuple of `(rgb_bytes, width_px, height_px)` in row-major RGB uint8 order.
        """
        ...

    def close(self) -> None:
        """Release underlying renderer or simulator resources."""
        ...


class ArUcoDetectorPort(Protocol):
    """Port abstracting fiducial marker detection and frame JPEG encoding."""

    def encode_jpeg(self, rgb_bytes: bytes, width_px: int, height_px: int) -> bytes:
        """Encode raw RGB24 bytes into a JPEG payload without overlays.

        Args:
            rgb_bytes: Row-major RGB uint8 image buffer.
            width_px: Frame width in pixels.
            height_px: Frame height in pixels.

        Returns:
            Compressed JPEG image bytes.
        """
        ...

    def detect_and_annotate_jpeg(
        self, rgb_bytes: bytes, width_px: int, height_px: int
    ) -> tuple[tuple[ArUcoDetection, ...], bytes]:
        """Detect ArUco markers in an RGB24 frame and return an annotated JPEG.

        Args:
            rgb_bytes: Row-major RGB uint8 image buffer.
            width_px: Frame width in pixels.
            height_px: Frame height in pixels.

        Returns:
            Tuple of `(detections, annotated_jpeg_bytes)`.
        """
        ...


class EpisodeRecorderPort(Protocol):
    """Port abstracting persistent recording of telemetry and audit events."""

    def start_episode(self, metadata: EpisodeMetadata) -> None:
        """Initialize buffers for a new recorded episode."""
        ...

    def record_sample(self, snapshot: TelemetrySnapshot) -> None:
        """Append a telemetry snapshot to the active episode."""
        ...

    def record_event(self, event: AuditEvent) -> None:
        """Append a discrete audit event to the active episode."""
        ...

    def finalize_episode(self) -> EpisodeSummary:
        """Flush buffered samples/events to storage and emit the episode summary."""
        ...

    @property
    def is_recording(self) -> bool:
        """Return True if an episode recording session is currently active."""
        ...


class EpisodeReaderPort(Protocol):
    """Port abstracting read-only access to persisted episode replay bundles."""

    def list_episodes(self) -> list[EpisodeSummary]:
        """Return all available recorded episode summaries sorted newest-first."""
        ...

    def load_episode(
        self, run_id: str, max_points: int
    ) -> tuple[EpisodeSummary, list[dict[str, object]], list[AuditEvent]]:
        """Load summary, telemetry rows, and audit events for a recorded episode.

        Args:
            run_id: Episode identifier directory name.
            max_points: Upper bound on returned telemetry rows (downsampled if exceeded).

        Returns:
            Tuple of `(summary, telemetry_rows, events)`.
        """
        ...
