"""Core domain entities representing simulation state, sensors, and episodes."""

from __future__ import annotations

from dataclasses import dataclass, field

from sim_core.domain.enums import CameraId, EventType, FlightMode
from sim_core.domain.exceptions import DomainValidationError
from sim_core.domain.value_objects import (
    ArUcoDetection,
    Pose3D,
    SafetyStatus,
    TeleopCommand,
    Twist3D,
    Vector3,
)


@dataclass(frozen=True)
class DroneState:
    """Instantaneous kinematic state of the UAV in World ENU and Body FLU frames.

    Attributes:
        sim_time_s: Elapsed simulation clock time in seconds.
        pose: 6-DoF World ENU pose.
        twist: 6-DoF velocity twist.
    """

    sim_time_s: float
    pose: Pose3D
    twist: Twist3D

    def __post_init__(self) -> None:
        """Validate simulation clock monotonicity bounds."""
        if self.sim_time_s < 0.0:
            raise DomainValidationError("sim_time_s must be non-negative.")


@dataclass(frozen=True)
class ImuSample:
    """Synthetic onboard Inertial Measurement Unit reading in Body FLU frame.

    Attributes:
        linear_acceleration: Specific force `(ax, ay, az)` in m/s^2.
        angular_velocity: Body angular rates `(gx, gy, gz)` in rad/s.
    """

    linear_acceleration: Vector3
    angular_velocity: Vector3


@dataclass(frozen=True)
class BatterySample:
    """Simulated onboard LiPo battery sensor reading modeling the 60 s autonomy budget.

    Attributes:
        soc_pct: State of charge percentage in `[0.0, 100.0]`.
        voltage_v: Instantaneous pack terminal voltage in Volts.
        current_a: Instantaneous pack discharge current draw in Amperes.
        remaining_s: Remaining flight autonomy time in seconds.
        low_warning: True when `soc_pct` is at or below the configured low threshold.
        critical: True when `soc_pct` is at or below the configured critical threshold.
    """

    soc_pct: float
    voltage_v: float
    current_a: float
    remaining_s: float
    low_warning: bool
    critical: bool

    def __post_init__(self) -> None:
        """Validate battery sample ranges."""
        if not (0.0 <= self.soc_pct <= 100.0):
            raise DomainValidationError("battery.soc_pct must be within [0, 100].")
        if self.voltage_v < 0.0 or self.current_a < 0.0 or self.remaining_s < 0.0:
            raise DomainValidationError("battery voltage, current, and remaining_s must be >= 0.")


@dataclass(frozen=True)
class RangefinderSample:
    """1D downward rangefinder measurement aligned with body `-Z`.

    Attributes:
        distance_m: Measured distance to ground/pad in meters.
        valid: True when target is within sensor min/max range bounds.
    """

    distance_m: float
    valid: bool

    def __post_init__(self) -> None:
        """Ensure distance measurement is non-negative."""
        if self.distance_m < 0.0:
            raise DomainValidationError("distance_m must be non-negative.")


@dataclass(frozen=True)
class CameraFrame:
    """Encoded camera frame captured from an onboard simulated camera.

    Attributes:
        camera_id: Logical camera identifier (`front` or `downward`).
        width_px: Frame width in pixels.
        height_px: Frame height in pixels.
        jpeg_bytes: JPEG-compressed RGB image payload.
        sim_time_s: Simulation timestamp in seconds when captured.
    """

    camera_id: CameraId
    width_px: int
    height_px: int
    jpeg_bytes: bytes
    sim_time_s: float

    def __post_init__(self) -> None:
        """Validate frame dimensions and payload."""
        if self.width_px <= 0 or self.height_px <= 0:
            raise DomainValidationError("CameraFrame dimensions must be positive.")


@dataclass(frozen=True)
class CameraBundle:
    """Synchronized dual-camera packet with downward ArUco detections.

    Attributes:
        run_id: Active episode identifier.
        seq: Monotonic frame bundle sequence number.
        sim_time_s: Simulation timestamp in seconds.
        front: Encoded front camera frame.
        downward: Encoded downward camera frame (annotated with ArUco overlays).
        aruco_detections: Markers detected in the downward camera frame.
    """

    run_id: str
    seq: int
    sim_time_s: float
    front: CameraFrame
    downward: CameraFrame
    aruco_detections: tuple[ArUcoDetection, ...] = ()


@dataclass(frozen=True)
class LandingQuality:
    """Touchdown quality evaluation captured when the UAV lands from airborne flight.

    Attributes:
        classification: `SOFT_LANDING` or `HARD_LANDING` based on vertical impact speed.
        impact_vz_mps: Downward vertical speed magnitude at touchdown in m/s.
        landing_error_cm: Horizontal radial offset from landing pad center in centimeters.
        on_pad: True when radial offset is within `landing_tolerance_radius_m`.
        sim_time_s: Simulation timestamp when touchdown occurred.
    """

    classification: str
    impact_vz_mps: float
    landing_error_cm: float
    on_pad: bool
    sim_time_s: float

    def __post_init__(self) -> None:
        """Validate non-negative impact speed and radial error."""
        if self.impact_vz_mps < 0.0 or self.landing_error_cm < 0.0 or self.sim_time_s < 0.0:
            raise DomainValidationError("LandingQuality metrics must be non-negative.")


@dataclass(frozen=True)
class PerformanceMetrics:
    """Real-time health diagnostics of the decoupled simulation runtime.

    Attributes:
        sim_rtf: Real-Time Factor (`sim_time_delta / wall_time_delta`; `1.0` = real time).
        physics_hz: Measured MuJoCo physics loop frequency in Hz.
        camera_fps: Measured offscreen OSMesa camera capture frequency in FPS.
    """

    sim_rtf: float = 0.0
    physics_hz: float = 0.0
    camera_fps: float = 0.0

    def __post_init__(self) -> None:
        """Ensure runtime diagnostics are non-negative."""
        if self.sim_rtf < 0.0 or self.physics_hz < 0.0 or self.camera_fps < 0.0:
            raise DomainValidationError("PerformanceMetrics values must be non-negative.")


@dataclass(frozen=True)
class TelemetrySnapshot:
    """Complete telemetry observation emitted on each telemetry tick.

    Attributes:
        run_id: Active simulation run identifier.
        seq: Monotonic telemetry sequence number.
        sim_time_s: Elapsed simulation time in seconds.
        wall_time_ms: Wall-clock Unix timestamp in milliseconds.
        budget_remaining_s: Remaining flight autonomy time in seconds.
        mode: Active UAV flight mode (`IDLE`, `TELEOP`, `ESTOP`).
        recording: True while samples are actively persisted to an episode bundle.
        drone: Current kinematic drone state.
        imu: Latest IMU sample.
        rangefinder: Latest downward 1D rangefinder sample.
        teleop_applied: Effective body-frame velocity command after safety clamping.
        safety: Active safety envelope flags.
        aruco_detections: Latest markers detected in the downward camera.
    """

    run_id: str
    seq: int
    sim_time_s: float
    wall_time_ms: int
    budget_remaining_s: float
    mode: FlightMode
    recording: bool
    drone: DroneState
    imu: ImuSample
    rangefinder: RangefinderSample
    teleop_applied: TeleopCommand
    safety: SafetyStatus
    aruco_detections: tuple[ArUcoDetection, ...] = ()
    battery: BatterySample = field(
        default_factory=lambda: BatterySample(
            soc_pct=100.0,
            voltage_v=12.6,
            current_a=0.0,
            remaining_s=60.0,
            low_warning=False,
            critical=False,
        )
    )
    last_landing: LandingQuality | None = None
    performance: PerformanceMetrics = field(default_factory=PerformanceMetrics)
    active_trick: str | None = None


@dataclass(frozen=True)
class AuditEvent:
    """Discrete simulation audit log entry persisted to `events.jsonl`.

    Attributes:
        sim_time_s: Simulation time in seconds when the event occurred.
        wall_time_ms: Wall-clock Unix timestamp in milliseconds.
        event_type: Canonical event category.
        message: Human-readable event description.
        payload: Structured primitive key-value metadata for downstream tooling.
    """

    sim_time_s: float
    wall_time_ms: int
    event_type: EventType
    message: str
    payload: dict[str, str | int | float | bool] = field(default_factory=dict)


@dataclass(frozen=True)
class EpisodeMetadata:
    """Immutable metadata describing a simulation episode at startup.

    Attributes:
        run_id: Unique episode directory identifier.
        schema_version: Replay bundle schema version string.
        mission_name: Mission preset name (e.g., `phase0_teleop`).
        seed: Deterministic integer RNG seed.
        config_hash: SHA-256 hash of loaded configuration files.
        created_at_utc: ISO-8601 UTC creation timestamp.
    """

    run_id: str
    schema_version: str
    mission_name: str
    seed: int
    config_hash: str
    created_at_utc: str


@dataclass(frozen=True)
class EpisodeSummary:
    """Aggregate summary persisted as `summary.json` when an episode closes.

    Attributes:
        metadata: Episode identity and reproducibility metadata.
        duration_s: Total simulated duration covered by recorded samples.
        sample_count: Number of telemetry rows stored in `telemetry.parquet`.
        event_count: Number of audit events stored in `events.jsonl`.
        max_altitude_m: Peak World ENU altitude observed during the episode.
        estop_triggered: True if Emergency Stop occurred during the episode.
        aruco_frames_with_lock: Count of telemetry ticks with at least one ArUco marker detected.
    """

    metadata: EpisodeMetadata
    duration_s: float
    sample_count: int
    event_count: int
    max_altitude_m: float
    estop_triggered: bool
    aruco_frames_with_lock: int
    landing_classification: str | None = None
    landing_impact_vz_mps: float | None = None
    landing_error_cm: float | None = None
    landed_on_pad: bool | None = None
