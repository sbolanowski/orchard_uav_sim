"""Immutable typed configuration models validated at startup."""

from __future__ import annotations

import math
from dataclasses import dataclass

from sim_core.config.constants import (
    MAX_JPEG_QUALITY,
    MIN_IMAGE_DIMENSION_PX,
    MIN_JPEG_QUALITY,
    REQUIRED_ARUCO_MARKER_COUNT,
    SUPPORTED_ARUCO_DICTIONARIES,
    VECTOR3_LENGTH,
)


class ConfigurationError(ValueError):
    """Raised when configuration files are missing, malformed, or violate invariants."""


@dataclass(frozen=True)
class TimingConfig:
    """Simulation timing, streaming cadence, and flight budget configuration.

    Attributes:
        physics_dt_s: Fixed MuJoCo integration timestep in seconds.
        telemetry_rate_hz: Target telemetry broadcast rate in Hz.
        camera_rate_hz: Target dual-camera capture/broadcast rate in Hz.
        autonomy_budget_s: Total flight autonomy cap in seconds.
        teleop_deadman_timeout_s: Timeout after which stale teleop commands decay to zero.
    """

    physics_dt_s: float
    telemetry_rate_hz: float
    camera_rate_hz: float
    autonomy_budget_s: float
    teleop_deadman_timeout_s: float
    max_catchup_substeps: int = 4
    downward_camera_stride: int = 2

    def __post_init__(self) -> None:
        """Validate timing invariants."""
        if self.physics_dt_s <= 0.0:
            raise ConfigurationError("timing.physics_dt_s must be positive.")
        if self.telemetry_rate_hz <= 0.0:
            raise ConfigurationError("timing.telemetry_rate_hz must be positive.")
        if self.camera_rate_hz <= 0.0:
            raise ConfigurationError("timing.camera_rate_hz must be positive.")
        if self.autonomy_budget_s <= 0.0:
            raise ConfigurationError("timing.autonomy_budget_s must be positive.")
        if self.teleop_deadman_timeout_s <= 0.0:
            raise ConfigurationError("timing.teleop_deadman_timeout_s must be positive.")
        if self.max_catchup_substeps < 1:
            raise ConfigurationError("timing.max_catchup_substeps must be at least 1.")
        if self.downward_camera_stride < 1:
            raise ConfigurationError("timing.downward_camera_stride must be at least 1.")


@dataclass(frozen=True)
class DroneConfig:
    """Quadrotor physical geometry, inertia, and low-level stabilization gains.

    Attributes:
        mass_kg: Quadrotor total mass in kilograms.
        arm_length_m: Distance from body center to each rotor hub in meters.
        body_half_size_m: Half-extents `(hx, hy, hz)` of the central chassis box in meters.
        rotor_radius_m: Visual/aerodynamic rotor disk radius in meters.
        rotor_height_m: Visual rotor disk thickness in meters.
        spawn_position_m: Initial spawn `(x, y, z)` position in world ENU meters.
        gravity_mps2: Gravitational acceleration magnitude in m/s^2.
        velocity_kp_xy: Horizontal velocity tracking gain (N/(m/s) per kg equivalent).
        velocity_kp_z: Vertical velocity tracking gain.
        attitude_kp_rp: Roll/pitch stabilizing proportional gain.
        attitude_kd_rp: Roll/pitch stabilizing derivative damping gain.
        yaw_rate_kp: Yaw rate tracking proportional gain.
        max_tilt_rad: Maximum commanded roll/pitch tilt angle in radians.
        linear_damping: Aerodynamic linear velocity damping factor.
        angular_damping: Aerodynamic angular velocity damping factor.
    """

    mass_kg: float
    arm_length_m: float
    body_half_size_m: tuple[float, float, float]
    rotor_radius_m: float
    rotor_height_m: float
    spawn_position_m: tuple[float, float, float]
    gravity_mps2: float
    velocity_kp_xy: float
    velocity_kp_z: float
    attitude_kp_rp: float
    attitude_kd_rp: float
    yaw_rate_kp: float
    max_tilt_rad: float
    linear_damping: float
    angular_damping: float
    thrust_tau_s: float = 0.14
    collider_half_size_m: tuple[float, float, float] = (0.18, 0.18, 0.055)
    collider_z_offset_m: float = -0.045

    def __post_init__(self) -> None:
        """Validate quadrotor physical invariants."""
        if self.mass_kg <= 0.0:
            raise ConfigurationError("drone.mass_kg must be positive.")
        if self.arm_length_m <= 0.0:
            raise ConfigurationError("drone.arm_length_m must be positive.")
        if len(self.body_half_size_m) != VECTOR3_LENGTH or any(
            v <= 0.0 for v in self.body_half_size_m
        ):
            raise ConfigurationError("drone.body_half_size_m must contain 3 positive values.")
        if len(self.spawn_position_m) != VECTOR3_LENGTH:
            raise ConfigurationError("drone.spawn_position_m must contain 3 coordinates.")
        if self.gravity_mps2 <= 0.0:
            raise ConfigurationError("drone.gravity_mps2 must be positive.")
        if self.max_tilt_rad <= 0.0:
            raise ConfigurationError("drone.max_tilt_rad must be positive.")
        if self.thrust_tau_s <= 0.0:
            raise ConfigurationError("drone.thrust_tau_s must be positive.")
        if len(self.collider_half_size_m) != VECTOR3_LENGTH or any(
            v <= 0.0 for v in self.collider_half_size_m
        ):
            raise ConfigurationError("drone.collider_half_size_m must contain 3 positive values.")


@dataclass(frozen=True)
class TeleopConfig:
    """Manual teleoperation velocity bounds and speed-scaling settings.

    Attributes:
        max_linear_vel_xy_mps: Maximum horizontal body velocity in m/s.
        max_linear_vel_z_mps: Maximum vertical velocity in m/s.
        max_yaw_rate_radps: Maximum yaw angular rate in rad/s.
        default_speed_scale: Initial UI speed multiplier.
        min_speed_scale: Minimum permitted speed multiplier.
        max_speed_scale: Maximum permitted speed multiplier.
    """

    max_linear_vel_xy_mps: float
    max_linear_vel_z_mps: float
    max_yaw_rate_radps: float
    default_speed_scale: float
    min_speed_scale: float
    max_speed_scale: float

    def __post_init__(self) -> None:
        """Validate teleop bounds."""
        if self.max_linear_vel_xy_mps <= 0.0:
            raise ConfigurationError("teleop.max_linear_vel_xy_mps must be positive.")
        if self.max_linear_vel_z_mps <= 0.0:
            raise ConfigurationError("teleop.max_linear_vel_z_mps must be positive.")
        if self.max_yaw_rate_radps <= 0.0:
            raise ConfigurationError("teleop.max_yaw_rate_radps must be positive.")
        if not (0.0 < self.min_speed_scale <= self.default_speed_scale <= self.max_speed_scale):
            raise ConfigurationError("teleop speed scales must satisfy 0 < min <= default <= max.")


@dataclass(frozen=True)
class GeofenceConfig:
    """Axis-aligned world-frame flight safety boundary.

    Attributes:
        min_x_m: Minimum permitted X coordinate in world ENU meters.
        max_x_m: Maximum permitted X coordinate in world ENU meters.
        min_y_m: Minimum permitted Y coordinate in world ENU meters.
        max_y_m: Maximum permitted Y coordinate in world ENU meters.
        min_z_m: Minimum permitted Z coordinate in world ENU meters.
        max_z_m: Maximum permitted Z coordinate in world ENU meters.
        soft_margin_m: Margin before hard bounds where outward velocity is zeroed.
    """

    min_x_m: float
    max_x_m: float
    min_y_m: float
    max_y_m: float
    min_z_m: float
    max_z_m: float
    soft_margin_m: float

    def __post_init__(self) -> None:
        """Validate geofence bounds ordering."""
        if self.min_x_m >= self.max_x_m:
            raise ConfigurationError("geofence.min_x_m must be less than max_x_m.")
        if self.min_y_m >= self.max_y_m:
            raise ConfigurationError("geofence.min_y_m must be less than max_y_m.")
        if self.min_z_m >= self.max_z_m:
            raise ConfigurationError("geofence.min_z_m must be less than max_z_m.")
        if self.soft_margin_m < 0.0:
            raise ConfigurationError("geofence.soft_margin_m must be non-negative.")


@dataclass(frozen=True)
class TransportConfig:
    """WebSocket queue, frame compression, and replay pagination settings.

    Attributes:
        ws_client_queue_size: Maximum queued frames per WebSocket subscriber before drop-oldest.
        jpeg_quality: JPEG encoding quality percentage `[10, 100]`.
        max_replay_points_per_request: Upper bound on telemetry rows returned in one replay call.
    """

    ws_client_queue_size: int
    jpeg_quality: int
    max_replay_points_per_request: int

    def __post_init__(self) -> None:
        """Validate transport limits."""
        if self.ws_client_queue_size < 1:
            raise ConfigurationError("transport.ws_client_queue_size must be at least 1.")
        if not (MIN_JPEG_QUALITY <= self.jpeg_quality <= MAX_JPEG_QUALITY):
            raise ConfigurationError(
                f"transport.jpeg_quality must be in [{MIN_JPEG_QUALITY}, {MAX_JPEG_QUALITY}]."
            )
        if self.max_replay_points_per_request < 1:
            raise ConfigurationError("transport.max_replay_points_per_request must be positive.")


@dataclass(frozen=True)
class LandingQualityConfig:
    """Touchdown detection and landing impact classification thresholds."""

    airborne_altitude_m: float = 0.35
    touchdown_altitude_m: float = 0.19
    soft_landing_max_vz_mps: float = 0.65

    def __post_init__(self) -> None:
        """Validate landing altitude hysteresis and impact threshold."""
        if self.touchdown_altitude_m <= 0.0:
            raise ConfigurationError("landing.touchdown_altitude_m must be positive.")
        if self.airborne_altitude_m <= self.touchdown_altitude_m:
            raise ConfigurationError(
                "landing.airborne_altitude_m must exceed landing.touchdown_altitude_m."
            )
        if self.soft_landing_max_vz_mps <= 0.0:
            raise ConfigurationError("landing.soft_landing_max_vz_mps must be positive.")


@dataclass(frozen=True)
class AcrobaticsConfig:
    """Acrobatic 360-degree flip/roll maneuver tuning and safety parameters."""

    min_altitude_m: float = 1.0
    pop_duration_s: float = 0.16
    pop_thrust_ratio: float = 1.85
    flip_rate_radps: float = 11.5
    flip_target_rad: float = 5.55
    flip_thrust_ratio: float = 0.12
    max_flip_duration_s: float = 0.68
    recover_duration_s: float = 0.36
    recover_vz_mps: float = 0.45
    rate_kp: float = 0.36
    stabilize_kd: float = 0.22

    def __post_init__(self) -> None:
        """Validate acrobatic maneuver physical bounds."""
        if self.min_altitude_m <= 0.0:
            raise ConfigurationError("acrobatics.min_altitude_m must be positive.")
        if self.pop_duration_s < 0.0 or self.max_flip_duration_s <= 0.0:
            raise ConfigurationError("acrobatics phase durations are invalid.")
        if self.flip_rate_radps <= 0.0 or self.flip_target_rad <= 0.0:
            raise ConfigurationError("acrobatics flip rate and target angle must be positive.")
        if self.rate_kp <= 0.0 or self.stabilize_kd < 0.0:
            raise ConfigurationError("acrobatics torque gains must be non-negative.")


@dataclass(frozen=True)
class SimulationConfig:
    """Root configuration parsed from `configs/constants/simulation.yaml`."""

    schema_version: str
    timing: TimingConfig
    drone: DroneConfig
    teleop: TeleopConfig
    geofence: GeofenceConfig
    transport: TransportConfig
    landing: LandingQualityConfig = LandingQualityConfig()
    acrobatics: AcrobaticsConfig = AcrobaticsConfig()


@dataclass(frozen=True)
class CameraSpecConfig:
    """Camera optics, resolution, and mount geometry.

    Attributes:
        name: MuJoCo camera identifier.
        width_px: Horizontal resolution in pixels.
        height_px: Vertical resolution in pixels.
        fovy_deg: Vertical field of view in degrees.
        mount_position_m: Body-frame `(x, y, z)` mount offset in meters.
        pitch_down_deg: Downward pitch angle in degrees for forward-facing mounts.
    """

    name: str
    width_px: int
    height_px: int
    fovy_deg: float
    mount_position_m: tuple[float, float, float]
    pitch_down_deg: float = 0.0

    def __post_init__(self) -> None:
        """Validate camera specification invariants."""
        if not self.name:
            raise ConfigurationError("camera name must be non-empty.")
        if self.width_px < MIN_IMAGE_DIMENSION_PX or self.height_px < MIN_IMAGE_DIMENSION_PX:
            raise ConfigurationError(
                f"camera dimensions must be at least {MIN_IMAGE_DIMENSION_PX}px."
            )
        if not (0.0 < self.fovy_deg < 180.0):
            raise ConfigurationError("camera fovy_deg must be within (0, 180).")
        if len(self.mount_position_m) != VECTOR3_LENGTH:
            raise ConfigurationError("camera mount_position_m must contain 3 values.")


@dataclass(frozen=True)
class ArUcoConfig:
    """ArUco dictionary, marker IDs, and HUD overlay rendering settings."""

    dictionary_name: str
    marker_ids: tuple[int, ...]
    marker_size_m: float
    overlay_box_thickness_px: int
    overlay_font_scale: float

    def __post_init__(self) -> None:
        """Validate 4-ArUco marker configuration."""
        if self.dictionary_name not in SUPPORTED_ARUCO_DICTIONARIES:
            raise ConfigurationError(
                f"Unsupported ArUco dictionary '{self.dictionary_name}'. "
                f"Expected one of {sorted(SUPPORTED_ARUCO_DICTIONARIES)}."
            )
        if len(self.marker_ids) != REQUIRED_ARUCO_MARKER_COUNT:
            raise ConfigurationError(
                f"aruco.marker_ids must contain exactly {REQUIRED_ARUCO_MARKER_COUNT} IDs."
            )
        if len(set(self.marker_ids)) != REQUIRED_ARUCO_MARKER_COUNT:
            raise ConfigurationError("aruco.marker_ids must be unique.")
        if self.marker_size_m <= 0.0:
            raise ConfigurationError("aruco.marker_size_m must be positive.")


@dataclass(frozen=True)
class ImuSensorConfig:
    """IMU noise model parameters."""

    noise_enabled: bool
    accel_noise_std_mps2: float
    gyro_noise_std_radps: float
    accel_bias_walk_std: float
    gyro_bias_walk_std: float


@dataclass(frozen=True)
class RangefinderConfig:
    """1D downward rangefinder specification."""

    site_name: str
    sensor_name: str
    min_range_m: float
    max_range_m: float
    noise_std_m: float

    def __post_init__(self) -> None:
        """Validate rangefinder limits."""
        if self.min_range_m < 0.0 or self.max_range_m <= self.min_range_m:
            raise ConfigurationError("rangefinder min/max range bounds are invalid.")


@dataclass(frozen=True)
class BatterySensorConfig:
    """Simulated LiPo battery sensor electrical and warning thresholds."""

    cell_count: int
    full_voltage_v: float
    nominal_voltage_v: float
    empty_voltage_v: float
    low_battery_pct: float
    critical_battery_pct: float
    idle_armed_current_a: float
    hover_current_a: float
    max_load_extra_current_a: float
    load_voltage_sag_v: float

    def __post_init__(self) -> None:
        """Validate battery electrical bounds."""
        if self.cell_count < 1:
            raise ConfigurationError("battery.cell_count must be at least 1.")
        if not (0.0 < self.empty_voltage_v < self.nominal_voltage_v < self.full_voltage_v):
            raise ConfigurationError(
                "battery voltages must satisfy 0 < empty < nominal < full."
            )
        if not (0.0 < self.critical_battery_pct < self.low_battery_pct < 100.0):
            raise ConfigurationError(
                "battery warning percentages must satisfy 0 < critical < low < 100."
            )


@dataclass(frozen=True)
class SensorsConfig:
    """Root configuration parsed from `configs/constants/sensors.yaml`."""

    front_camera: CameraSpecConfig
    downward_camera: CameraSpecConfig
    aruco: ArUcoConfig
    imu: ImuSensorConfig
    rangefinder: RangefinderConfig
    battery: BatterySensorConfig


@dataclass(frozen=True)
class GroundConfig:
    """Ground plane geometry settings."""

    half_extent_m: float
    checker_repeat: int


@dataclass(frozen=True)
class LandingPadConfig:
    """4-ArUco landing pad geometry and procedural texture ratios."""

    size_m: float
    thickness_m: float
    center_m: tuple[float, float, float]
    texture_size_px: int
    marker_offset_ratio: float
    marker_size_ratio: float
    border_ratio: float
    crosshair_half_ratio: float
    crosshair_thickness_ratio: float
    landing_tolerance_radius_m: float

    def __post_init__(self) -> None:
        """Validate landing pad geometric invariants."""
        if self.size_m <= 0.0 or self.thickness_m <= 0.0:
            raise ConfigurationError("landing_pad size_m and thickness_m must be positive.")
        if len(self.center_m) != VECTOR3_LENGTH:
            raise ConfigurationError("landing_pad.center_m must contain 3 values.")
        if self.texture_size_px < MIN_IMAGE_DIMENSION_PX:
            raise ConfigurationError("landing_pad.texture_size_px is too small.")


@dataclass(frozen=True)
class OrchardSpecConfig:
    """Mini-orchard procedural bounds and tree collision envelope ratios."""

    enabled: bool
    min_trees: int
    max_trees: int
    min_lemons_per_tree: int
    max_lemons_per_tree: int
    pad_exclusion_radius_m: float
    lemon_radius_m: float
    tree_collider_radius_ratio: float = 0.95
    tree_collider_height_ratio: float = 1.28
    min_tree_gap_diameters: float = 1.0

    def __post_init__(self) -> None:
        """Validate orchard cardinalities, collider ratios, and tree gap rules."""
        if self.min_trees < 1 or self.max_trees < self.min_trees:
            raise ConfigurationError("orchard tree counts are invalid.")
        if self.min_lemons_per_tree < 1 or self.max_lemons_per_tree < self.min_lemons_per_tree:
            raise ConfigurationError("orchard lemon counts are invalid.")
        if self.tree_collider_radius_ratio <= 0.0 or self.tree_collider_height_ratio <= 0.0:
            raise ConfigurationError("orchard tree collider ratios must be positive.")
        if self.min_tree_gap_diameters < 0.0:
            raise ConfigurationError("orchard.min_tree_gap_diameters must be non-negative.")


@dataclass(frozen=True)
class TreePlacementConfig:
    """Explicit citrus tree placement and proportions for procedural rendering."""

    tree_id: str
    x_m: float
    y_m: float
    trunk_height_m: float
    trunk_radius_m: float
    canopy_radius_m: float
    lemon_count: int
    rotation_rad: float

    def __post_init__(self) -> None:
        """Validate tree geometry bounds."""
        if not self.tree_id:
            raise ConfigurationError("tree.tree_id must be non-empty.")
        if self.trunk_height_m <= 0.0 or self.trunk_radius_m <= 0.0 or self.canopy_radius_m <= 0.0:
            raise ConfigurationError("tree dimensions must be positive.")
        if self.lemon_count < 0:
            raise ConfigurationError("tree.lemon_count must be non-negative.")


@dataclass(frozen=True)
class WorldConfig:
    """Root configuration parsed from `configs/constants/orchard.yaml`."""

    ground: GroundConfig
    landing_pad: LandingPadConfig
    orchard: OrchardSpecConfig
    phase0_trees: tuple[TreePlacementConfig, ...] = ()

    def __post_init__(self) -> None:
        """Enforce minimum inter-tree separation of `min_tree_gap_diameters` full tree widths."""
        gap_factor = self.orchard.min_tree_gap_diameters
        trees = self.phase0_trees
        for i in range(len(trees)):
            for j in range(i + 1, len(trees)):
                t1 = trees[i]
                t2 = trees[j]
                dist_m = math.hypot(t1.x_m - t2.x_m, t1.y_m - t2.y_m)
                full_tree_diameter_m = 2.0 * max(t1.canopy_radius_m, t2.canopy_radius_m)
                min_center_dist_m = (
                    t1.canopy_radius_m + t2.canopy_radius_m + gap_factor * full_tree_diameter_m
                )
                if dist_m < min_center_dist_m:
                    raise ConfigurationError(
                        f"Trees '{t1.tree_id}' and '{t2.tree_id}' are too close "
                        f"({dist_m:.2f}m < required {min_center_dist_m:.2f}m for "
                        f"{gap_factor:.1f} tree-diameter clear gap)."
                    )


@dataclass(frozen=True)
class MissionPresetConfig:
    """Mission-level preset parsed from `configs/missions/*.yaml`."""

    name: str
    phase: int
    default_seed: int
    auto_record: bool
    enable_orchard: bool
    enable_sensor_noise: bool


@dataclass(frozen=True)
class AppConfig:
    """Complete immutable application configuration bundle with deterministic hash.

    Attributes:
        simulation: Core simulation timing, drone, teleop, geofence, and transport parameters.
        sensors: Camera, ArUco, IMU, and rangefinder configurations.
        world: Ground, landing pad, and orchard geometry configurations.
        mission: Active mission preset configuration.
        config_hash: Deterministic SHA-256 hex digest covering all loaded YAML payloads.
    """

    simulation: SimulationConfig
    sensors: SensorsConfig
    world: WorldConfig
    mission: MissionPresetConfig
    config_hash: str
