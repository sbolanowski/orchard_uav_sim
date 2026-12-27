"""Pydantic v2 API contracts serving as the single source of truth for the web cockpit."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    """Gateway liveness and operating mode response."""

    status: str
    service: str
    sim_mode: str
    sim_core_reachable: bool
    mission_name: str
    config_hash: str


class TeleopRequest(BaseModel):
    """Manual body-frame (`FLU`) velocity and yaw-rate setpoint request."""

    vx_mps: float = Field(default=0.0, description="Forward body velocity in m/s.")
    vy_mps: float = Field(default=0.0, description="Left body velocity in m/s.")
    vz_mps: float = Field(default=0.0, description="Upward vertical velocity in m/s.")
    yaw_rate_radps: float = Field(default=0.0, description="CCW yaw angular rate in rad/s.")


class ResetRequest(BaseModel):
    """Episode reset request with optional deterministic RNG seed."""

    seed: int | None = Field(default=None, ge=0, description="Optional deterministic integer seed.")
    record_episode: bool = Field(
        default=False,
        description="Automatically start recording the episode immediately after reset.",
    )


class RecordingRequest(BaseModel):
    """Request payload to start or stop episode recording."""

    enabled: bool = Field(description="True to start recording, False to finalize and save.")


class ArmRequest(BaseModel):
    """Request payload to arm (start) or disarm (stop) propulsion motors."""

    armed: bool = Field(description="True to start motors and enable flight/battery discharge.")


class TrickRequest(BaseModel):
    """Request payload to trigger an acrobatic 360-degree flip or roll maneuver."""

    trick: Literal["BACKFLIP", "ROLL_CCW", "ROLL_CW"] = Field(
        description="Acrobatic maneuver: BACKFLIP (X), ROLL_CCW (Z), or ROLL_CW (C)."
    )


class PoseSchema(BaseModel):
    """6-DoF World ENU pose schema including unit orientation quaternion."""

    x: float
    y: float
    z: float
    roll: float
    pitch: float
    yaw: float
    qw: float = 1.0
    qx: float = 0.0
    qy: float = 0.0
    qz: float = 0.0


class VelocitySchema(BaseModel):
    """6-DoF velocity twist schema."""

    vx: float
    vy: float
    vz: float
    wx: float
    wy: float
    wz: float


class ImuSchema(BaseModel):
    """Body-frame IMU reading schema."""

    ax: float
    ay: float
    az: float
    gx: float
    gy: float
    gz: float


class RangefinderSchema(BaseModel):
    """1D downward rangefinder reading schema."""

    distance_m: float
    valid: bool


class SafetySchema(BaseModel):
    """Active safety envelope status flags."""

    estop_active: bool
    geofence_clamped: bool
    deadman_expired: bool
    budget_exhausted: bool
    motors_armed: bool
    collision_active: bool = False
    collided_obstacle: str | None = None


class BatterySchema(BaseModel):
    """Simulated onboard LiPo battery sensor telemetry."""

    soc_pct: float
    voltage_v: float
    current_a: float
    remaining_s: float
    low_warning: bool
    critical: bool


class ArUcoMarkerSchema(BaseModel):
    """Summary of one detected ArUco marker in the downward camera."""

    marker_id: int
    center_px: tuple[float, float]
    corners_px: list[tuple[float, float]] = Field(default_factory=list)
    corner_count: int


class LandingQualitySchema(BaseModel):
    """Latest touchdown quality evaluation metrics."""

    classification: str
    impact_vz_mps: float
    landing_error_cm: float
    on_pad: bool
    sim_time_s: float


class PerformanceSchema(BaseModel):
    """Simulator real-time health diagnostics (RTF, physics Hz, camera FPS)."""

    sim_rtf: float = 0.0
    physics_hz: float = 0.0
    camera_fps: float = 0.0


class TelemetryFrameSchema(BaseModel):
    """Telemetry WebSocket payload schema."""

    run_id: str
    seq: int
    sim_time_s: float
    wall_time_ms: int
    budget_remaining_s: float
    mode: str
    recording: bool
    pose: PoseSchema
    velocity: VelocitySchema
    imu: ImuSchema
    rangefinder: RangefinderSchema
    teleop_applied: TeleopRequest
    safety: SafetySchema
    battery: BatterySchema
    last_landing: LandingQualitySchema | None = None
    performance: PerformanceSchema = Field(default_factory=PerformanceSchema)
    active_trick: str | None = None
    aruco_markers: list[ArUcoMarkerSchema]


class CameraFrameSchema(BaseModel):
    """Single base64-encoded JPEG camera frame."""

    camera_id: str
    width_px: int
    height_px: int
    jpeg_b64: str


class CameraBundleSchema(BaseModel):
    """Synchronized dual-camera WebSocket payload."""

    run_id: str
    seq: int
    sim_time_s: float
    front: CameraFrameSchema
    downward: CameraFrameSchema
    aruco_markers: list[ArUcoMarkerSchema]


class EpisodeSummarySchema(BaseModel):
    """Recorded episode metadata and aggregate metrics."""

    run_id: str
    schema_version: str
    mission_name: str
    seed: int
    config_hash: str
    created_at_utc: str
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


class AuditEventSchema(BaseModel):
    """Discrete audit event persisted in `events.jsonl`."""

    sim_time_s: float
    wall_time_ms: int
    event_type: str
    message: str
    payload: dict[str, str | int | float | bool]


class EpisodeDetailResponse(BaseModel):
    """Full episode replay payload returned by `GET /api/v1/replays/{run_id}`."""

    summary: EpisodeSummarySchema
    telemetry: list[dict[str, object]]
    events: list[AuditEventSchema]
