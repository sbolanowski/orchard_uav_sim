"""YAML configuration loader and validator producing immutable AppConfig bundles."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from typing import Any

import yaml

from sim_core.config.constants import (
    DEFAULT_CONFIG_DIR_ENV,
    DEFAULT_MISSION_CONFIG_ENV,
    DEFAULT_MISSION_RELPATH,
    ORCHARD_YAML_RELPATH,
    SENSORS_YAML_RELPATH,
    SIMULATION_YAML_RELPATH,
)
from sim_core.config.models import (
    AcrobaticsConfig,
    AppConfig,
    ArUcoConfig,
    BatterySensorConfig,
    CameraSpecConfig,
    ConfigurationError,
    DroneConfig,
    GeofenceConfig,
    GroundConfig,
    ImuSensorConfig,
    LandingPadConfig,
    LandingQualityConfig,
    MissionPresetConfig,
    OrchardSpecConfig,
    RangefinderConfig,
    SensorsConfig,
    SimulationConfig,
    TeleopConfig,
    TimingConfig,
    TransportConfig,
    TreePlacementConfig,
    WorldConfig,
)


def _read_yaml_mapping(file_path: Path) -> dict[str, Any]:
    """Read a YAML file and guarantee its root object is a mapping.

    Args:
        file_path: Path to the YAML file to load.

    Returns:
        Parsed dictionary representation of the YAML file.

    Raises:
        ConfigurationError: If the file does not exist or its root is not a mapping.
    """
    if not file_path.is_file():
        raise ConfigurationError(f"Configuration file not found: {file_path}")
    with file_path.open("r", encoding="utf-8") as handle:
        raw = yaml.safe_load(handle)
    if not isinstance(raw, dict):
        raise ConfigurationError(f"Configuration file must contain a YAML mapping: {file_path}")
    return raw


def _require_section(mapping: dict[str, Any], key: str, source: str) -> dict[str, Any]:
    """Extract a required nested mapping from a parsed YAML document.

    Args:
        mapping: Parent dictionary.
        key: Required child section key.
        source: Human-readable context path for error reporting.

    Returns:
        The nested dictionary.

    Raises:
        ConfigurationError: If the key is missing or not a dictionary.
    """
    value = mapping.get(key)
    if not isinstance(value, dict):
        raise ConfigurationError(f"Missing or invalid section '{source}.{key}'.")
    return value


def _require_field(mapping: dict[str, Any], key: str, source: str) -> Any:
    """Extract a required scalar or sequence field from a parsed YAML mapping.

    Args:
        mapping: Parent dictionary.
        key: Required field key.
        source: Human-readable context path for error reporting.

    Returns:
        The raw field value.

    Raises:
        ConfigurationError: If the key is missing or None.
    """
    if key not in mapping or mapping[key] is None:
        raise ConfigurationError(f"Missing required field '{source}.{key}'.")
    return mapping[key]


def _as_vec3(value: Any, source: str) -> tuple[float, float, float]:
    """Convert a 3-element YAML sequence into a float 3-tuple.

    Args:
        value: Raw sequence from YAML.
        source: Field identifier for error messages.

    Returns:
        Tuple of three floats.

    Raises:
        ConfigurationError: If the input is not a 3-element numeric list/tuple.
    """
    if not isinstance(value, list | tuple) or len(value) != 3:
        raise ConfigurationError(f"Field '{source}' must be a 3-element numeric sequence.")
    return (float(value[0]), float(value[1]), float(value[2]))


def _parse_simulation_config(raw: dict[str, Any]) -> SimulationConfig:
    """Parse and validate `simulation.yaml` into a `SimulationConfig`."""
    timing_raw = _require_section(raw, "timing", "simulation")
    drone_raw = _require_section(raw, "drone", "simulation")
    teleop_raw = _require_section(raw, "teleop", "simulation")
    geofence_raw = _require_section(raw, "geofence", "simulation")
    transport_raw = _require_section(raw, "transport", "simulation")
    landing_raw = _require_section(raw, "landing", "simulation")
    acro_raw = _require_section(raw, "acrobatics", "simulation")

    return SimulationConfig(
        schema_version=str(_require_field(raw, "schema_version", "simulation")),
        timing=TimingConfig(
            physics_dt_s=float(_require_field(timing_raw, "physics_dt_s", "timing")),
            telemetry_rate_hz=float(_require_field(timing_raw, "telemetry_rate_hz", "timing")),
            camera_rate_hz=float(_require_field(timing_raw, "camera_rate_hz", "timing")),
            autonomy_budget_s=float(_require_field(timing_raw, "autonomy_budget_s", "timing")),
            teleop_deadman_timeout_s=float(
                _require_field(timing_raw, "teleop_deadman_timeout_s", "timing")
            ),
            max_catchup_substeps=int(
                _require_field(timing_raw, "max_catchup_substeps", "timing")
            ),
            downward_camera_stride=int(
                _require_field(timing_raw, "downward_camera_stride", "timing")
            ),
        ),
        drone=DroneConfig(
            mass_kg=float(_require_field(drone_raw, "mass_kg", "drone")),
            arm_length_m=float(_require_field(drone_raw, "arm_length_m", "drone")),
            body_half_size_m=_as_vec3(
                _require_field(drone_raw, "body_half_size_m", "drone"), "drone.body_half_size_m"
            ),
            rotor_radius_m=float(_require_field(drone_raw, "rotor_radius_m", "drone")),
            rotor_height_m=float(_require_field(drone_raw, "rotor_height_m", "drone")),
            spawn_position_m=_as_vec3(
                _require_field(drone_raw, "spawn_position_m", "drone"), "drone.spawn_position_m"
            ),
            gravity_mps2=float(_require_field(drone_raw, "gravity_mps2", "drone")),
            velocity_kp_xy=float(_require_field(drone_raw, "velocity_kp_xy", "drone")),
            velocity_kp_z=float(_require_field(drone_raw, "velocity_kp_z", "drone")),
            attitude_kp_rp=float(_require_field(drone_raw, "attitude_kp_rp", "drone")),
            attitude_kd_rp=float(_require_field(drone_raw, "attitude_kd_rp", "drone")),
            yaw_rate_kp=float(_require_field(drone_raw, "yaw_rate_kp", "drone")),
            max_tilt_rad=float(_require_field(drone_raw, "max_tilt_rad", "drone")),
            linear_damping=float(_require_field(drone_raw, "linear_damping", "drone")),
            angular_damping=float(_require_field(drone_raw, "angular_damping", "drone")),
            thrust_tau_s=float(_require_field(drone_raw, "thrust_tau_s", "drone")),
            collider_half_size_m=_as_vec3(
                _require_field(drone_raw, "collider_half_size_m", "drone"),
                "drone.collider_half_size_m",
            ),
            collider_z_offset_m=float(
                _require_field(drone_raw, "collider_z_offset_m", "drone")
            ),
        ),
        teleop=TeleopConfig(
            max_linear_vel_xy_mps=float(
                _require_field(teleop_raw, "max_linear_vel_xy_mps", "teleop")
            ),
            max_linear_vel_z_mps=float(
                _require_field(teleop_raw, "max_linear_vel_z_mps", "teleop")
            ),
            max_yaw_rate_radps=float(_require_field(teleop_raw, "max_yaw_rate_radps", "teleop")),
            default_speed_scale=float(_require_field(teleop_raw, "default_speed_scale", "teleop")),
            min_speed_scale=float(_require_field(teleop_raw, "min_speed_scale", "teleop")),
            max_speed_scale=float(_require_field(teleop_raw, "max_speed_scale", "teleop")),
        ),
        geofence=GeofenceConfig(
            min_x_m=float(_require_field(geofence_raw, "min_x_m", "geofence")),
            max_x_m=float(_require_field(geofence_raw, "max_x_m", "geofence")),
            min_y_m=float(_require_field(geofence_raw, "min_y_m", "geofence")),
            max_y_m=float(_require_field(geofence_raw, "max_y_m", "geofence")),
            min_z_m=float(_require_field(geofence_raw, "min_z_m", "geofence")),
            max_z_m=float(_require_field(geofence_raw, "max_z_m", "geofence")),
            soft_margin_m=float(_require_field(geofence_raw, "soft_margin_m", "geofence")),
        ),
        transport=TransportConfig(
            ws_client_queue_size=int(
                _require_field(transport_raw, "ws_client_queue_size", "transport")
            ),
            jpeg_quality=int(_require_field(transport_raw, "jpeg_quality", "transport")),
            max_replay_points_per_request=int(
                _require_field(transport_raw, "max_replay_points_per_request", "transport")
            ),
        ),
        landing=LandingQualityConfig(
            airborne_altitude_m=float(
                _require_field(landing_raw, "airborne_altitude_m", "landing")
            ),
            touchdown_altitude_m=float(
                _require_field(landing_raw, "touchdown_altitude_m", "landing")
            ),
            soft_landing_max_vz_mps=float(
                _require_field(landing_raw, "soft_landing_max_vz_mps", "landing")
            ),
        ),
        acrobatics=AcrobaticsConfig(
            min_altitude_m=float(_require_field(acro_raw, "min_altitude_m", "acrobatics")),
            pop_duration_s=float(_require_field(acro_raw, "pop_duration_s", "acrobatics")),
            pop_thrust_ratio=float(_require_field(acro_raw, "pop_thrust_ratio", "acrobatics")),
            flip_rate_radps=float(_require_field(acro_raw, "flip_rate_radps", "acrobatics")),
            flip_target_rad=float(_require_field(acro_raw, "flip_target_rad", "acrobatics")),
            flip_thrust_ratio=float(_require_field(acro_raw, "flip_thrust_ratio", "acrobatics")),
            max_flip_duration_s=float(
                _require_field(acro_raw, "max_flip_duration_s", "acrobatics")
            ),
            recover_duration_s=float(
                _require_field(acro_raw, "recover_duration_s", "acrobatics")
            ),
            recover_vz_mps=float(_require_field(acro_raw, "recover_vz_mps", "acrobatics")),
            rate_kp=float(_require_field(acro_raw, "rate_kp", "acrobatics")),
            stabilize_kd=float(_require_field(acro_raw, "stabilize_kd", "acrobatics")),
        ),
    )


def _parse_camera_spec(raw: dict[str, Any], source: str) -> CameraSpecConfig:
    """Parse a single camera specification mapping."""
    return CameraSpecConfig(
        name=str(_require_field(raw, "name", source)),
        width_px=int(_require_field(raw, "width_px", source)),
        height_px=int(_require_field(raw, "height_px", source)),
        fovy_deg=float(_require_field(raw, "fovy_deg", source)),
        mount_position_m=_as_vec3(
            _require_field(raw, "mount_position_m", source), f"{source}.mount_position_m"
        ),
        pitch_down_deg=float(raw.get("pitch_down_deg", 0.0)),
    )


def _parse_sensors_config(raw: dict[str, Any]) -> SensorsConfig:
    """Parse and validate `sensors.yaml` into a `SensorsConfig`."""
    cameras_raw = _require_section(raw, "cameras", "sensors")
    front_raw = _require_section(cameras_raw, "front", "sensors.cameras")
    downward_raw = _require_section(cameras_raw, "downward", "sensors.cameras")
    aruco_raw = _require_section(raw, "aruco", "sensors")
    imu_raw = _require_section(raw, "imu", "sensors")
    rf_raw = _require_section(raw, "rangefinder", "sensors")
    bat_raw = _require_section(raw, "battery", "sensors")

    marker_ids_raw = _require_field(aruco_raw, "marker_ids", "sensors.aruco")
    if not isinstance(marker_ids_raw, list | tuple):
        raise ConfigurationError("sensors.aruco.marker_ids must be a sequence of integers.")

    return SensorsConfig(
        front_camera=_parse_camera_spec(front_raw, "sensors.cameras.front"),
        downward_camera=_parse_camera_spec(downward_raw, "sensors.cameras.downward"),
        aruco=ArUcoConfig(
            dictionary_name=str(_require_field(aruco_raw, "dictionary_name", "sensors.aruco")),
            marker_ids=tuple(int(item) for item in marker_ids_raw),
            marker_size_m=float(_require_field(aruco_raw, "marker_size_m", "sensors.aruco")),
            overlay_box_thickness_px=int(
                _require_field(aruco_raw, "overlay_box_thickness_px", "sensors.aruco")
            ),
            overlay_font_scale=float(
                _require_field(aruco_raw, "overlay_font_scale", "sensors.aruco")
            ),
        ),
        imu=ImuSensorConfig(
            noise_enabled=bool(_require_field(imu_raw, "noise_enabled", "sensors.imu")),
            accel_noise_std_mps2=float(
                _require_field(imu_raw, "accel_noise_std_mps2", "sensors.imu")
            ),
            gyro_noise_std_radps=float(
                _require_field(imu_raw, "gyro_noise_std_radps", "sensors.imu")
            ),
            accel_bias_walk_std=float(
                _require_field(imu_raw, "accel_bias_walk_std", "sensors.imu")
            ),
            gyro_bias_walk_std=float(_require_field(imu_raw, "gyro_bias_walk_std", "sensors.imu")),
        ),
        rangefinder=RangefinderConfig(
            site_name=str(_require_field(rf_raw, "site_name", "sensors.rangefinder")),
            sensor_name=str(_require_field(rf_raw, "sensor_name", "sensors.rangefinder")),
            min_range_m=float(_require_field(rf_raw, "min_range_m", "sensors.rangefinder")),
            max_range_m=float(_require_field(rf_raw, "max_range_m", "sensors.rangefinder")),
            noise_std_m=float(_require_field(rf_raw, "noise_std_m", "sensors.rangefinder")),
        ),
        battery=BatterySensorConfig(
            cell_count=int(_require_field(bat_raw, "cell_count", "sensors.battery")),
            full_voltage_v=float(_require_field(bat_raw, "full_voltage_v", "sensors.battery")),
            nominal_voltage_v=float(
                _require_field(bat_raw, "nominal_voltage_v", "sensors.battery")
            ),
            empty_voltage_v=float(_require_field(bat_raw, "empty_voltage_v", "sensors.battery")),
            low_battery_pct=float(_require_field(bat_raw, "low_battery_pct", "sensors.battery")),
            critical_battery_pct=float(
                _require_field(bat_raw, "critical_battery_pct", "sensors.battery")
            ),
            idle_armed_current_a=float(
                _require_field(bat_raw, "idle_armed_current_a", "sensors.battery")
            ),
            hover_current_a=float(_require_field(bat_raw, "hover_current_a", "sensors.battery")),
            max_load_extra_current_a=float(
                _require_field(bat_raw, "max_load_extra_current_a", "sensors.battery")
            ),
            load_voltage_sag_v=float(
                _require_field(bat_raw, "load_voltage_sag_v", "sensors.battery")
            ),
        ),
    )


def _parse_world_config(raw: dict[str, Any]) -> WorldConfig:
    """Parse and validate `orchard.yaml` into a `WorldConfig`."""
    ground_raw = _require_section(raw, "ground", "world")
    pad_raw = _require_section(raw, "landing_pad", "world")
    orchard_raw = _require_section(raw, "orchard", "world")
    trees_raw = raw.get("phase0_trees", [])
    if not isinstance(trees_raw, list):
        raise ConfigurationError("world.phase0_trees must be a list of tree entries.")

    parsed_trees = tuple(
        TreePlacementConfig(
            tree_id=str(_require_field(item, "tree_id", f"world.phase0_trees[{idx}]")),
            x_m=float(_require_field(item, "x_m", f"world.phase0_trees[{idx}]")),
            y_m=float(_require_field(item, "y_m", f"world.phase0_trees[{idx}]")),
            trunk_height_m=float(
                _require_field(item, "trunk_height_m", f"world.phase0_trees[{idx}]")
            ),
            trunk_radius_m=float(
                _require_field(item, "trunk_radius_m", f"world.phase0_trees[{idx}]")
            ),
            canopy_radius_m=float(
                _require_field(item, "canopy_radius_m", f"world.phase0_trees[{idx}]")
            ),
            lemon_count=int(_require_field(item, "lemon_count", f"world.phase0_trees[{idx}]")),
            rotation_rad=float(
                _require_field(item, "rotation_rad", f"world.phase0_trees[{idx}]")
            ),
        )
        for idx, item in enumerate(trees_raw)
    )

    return WorldConfig(
        ground=GroundConfig(
            half_extent_m=float(_require_field(ground_raw, "half_extent_m", "world.ground")),
            checker_repeat=int(_require_field(ground_raw, "checker_repeat", "world.ground")),
        ),
        landing_pad=LandingPadConfig(
            size_m=float(_require_field(pad_raw, "size_m", "world.landing_pad")),
            thickness_m=float(_require_field(pad_raw, "thickness_m", "world.landing_pad")),
            center_m=_as_vec3(
                _require_field(pad_raw, "center_m", "world.landing_pad"),
                "world.landing_pad.center_m",
            ),
            texture_size_px=int(_require_field(pad_raw, "texture_size_px", "world.landing_pad")),
            marker_offset_ratio=float(
                _require_field(pad_raw, "marker_offset_ratio", "world.landing_pad")
            ),
            marker_size_ratio=float(
                _require_field(pad_raw, "marker_size_ratio", "world.landing_pad")
            ),
            border_ratio=float(_require_field(pad_raw, "border_ratio", "world.landing_pad")),
            crosshair_half_ratio=float(
                _require_field(pad_raw, "crosshair_half_ratio", "world.landing_pad")
            ),
            crosshair_thickness_ratio=float(
                _require_field(pad_raw, "crosshair_thickness_ratio", "world.landing_pad")
            ),
            landing_tolerance_radius_m=float(
                _require_field(pad_raw, "landing_tolerance_radius_m", "world.landing_pad")
            ),
        ),
        orchard=OrchardSpecConfig(
            enabled=bool(_require_field(orchard_raw, "enabled", "world.orchard")),
            min_trees=int(_require_field(orchard_raw, "min_trees", "world.orchard")),
            max_trees=int(_require_field(orchard_raw, "max_trees", "world.orchard")),
            min_lemons_per_tree=int(
                _require_field(orchard_raw, "min_lemons_per_tree", "world.orchard")
            ),
            max_lemons_per_tree=int(
                _require_field(orchard_raw, "max_lemons_per_tree", "world.orchard")
            ),
            pad_exclusion_radius_m=float(
                _require_field(orchard_raw, "pad_exclusion_radius_m", "world.orchard")
            ),
            lemon_radius_m=float(_require_field(orchard_raw, "lemon_radius_m", "world.orchard")),
            tree_collider_radius_ratio=float(
                _require_field(orchard_raw, "tree_collider_radius_ratio", "world.orchard")
            ),
            tree_collider_height_ratio=float(
                _require_field(orchard_raw, "tree_collider_height_ratio", "world.orchard")
            ),
            min_tree_gap_diameters=float(
                _require_field(orchard_raw, "min_tree_gap_diameters", "world.orchard")
            ),
        ),
        phase0_trees=parsed_trees,
    )


def _parse_mission_config(raw: dict[str, Any]) -> MissionPresetConfig:
    """Parse and validate a mission YAML file into a `MissionPresetConfig`."""
    mission_raw = _require_section(raw, "mission", "mission_file")
    return MissionPresetConfig(
        name=str(_require_field(mission_raw, "name", "mission")),
        phase=int(_require_field(mission_raw, "phase", "mission")),
        default_seed=int(_require_field(mission_raw, "default_seed", "mission")),
        auto_record=bool(_require_field(mission_raw, "auto_record", "mission")),
        enable_orchard=bool(_require_field(mission_raw, "enable_orchard", "mission")),
        enable_sensor_noise=bool(_require_field(mission_raw, "enable_sensor_noise", "mission")),
    )


def _compute_config_hash(payloads: dict[str, dict[str, Any]]) -> str:
    """Compute a deterministic SHA-256 hex digest for all loaded YAML dictionaries.

    Args:
        payloads: Mapping from logical config file name to parsed dict.

    Returns:
        64-character lowercase hexadecimal SHA-256 digest.
    """
    canonical = json.dumps(payloads, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def resolve_default_config_dir() -> Path:
    """Resolve the configuration directory from environment or repository root.

    Returns:
        Absolute path to the `configs/` directory.
    """
    env_dir = os.environ.get(DEFAULT_CONFIG_DIR_ENV)
    if env_dir:
        return Path(env_dir).resolve()
    repo_root = Path(__file__).resolve().parents[3]
    return repo_root / "configs"


def load_app_config(
    config_dir: Path | str | None = None,
    mission_relpath: str | None = None,
) -> AppConfig:
    """Load, validate, and hash the complete CitrusGuard-Sim configuration bundle.

    Args:
        config_dir: Optional path to the `configs/` directory. Defaults to `CONFIG_DIR`
            environment variable or repository `configs/`.
        mission_relpath: Optional mission YAML path relative to `config_dir`. Defaults
            to `MISSION_CONFIG` environment variable or `missions/phase0_teleop.yaml`.

    Returns:
        Validated immutable `AppConfig` instance.

    Raises:
        ConfigurationError: If any YAML file is missing, invalid, or violates invariants.
    """
    base_dir = (
        Path(config_dir).resolve()
        if config_dir is not None
        else resolve_default_config_dir()
    )
    resolved_mission_rel = (
        mission_relpath
        if mission_relpath is not None
        else os.environ.get(DEFAULT_MISSION_CONFIG_ENV, DEFAULT_MISSION_RELPATH)
    )

    sim_raw = _read_yaml_mapping(base_dir / SIMULATION_YAML_RELPATH)
    sensors_raw = _read_yaml_mapping(base_dir / SENSORS_YAML_RELPATH)
    world_raw = _read_yaml_mapping(base_dir / ORCHARD_YAML_RELPATH)
    mission_raw = _read_yaml_mapping(base_dir / resolved_mission_rel)

    config_hash = _compute_config_hash(
        {
            "simulation": sim_raw,
            "sensors": sensors_raw,
            "world": world_raw,
            "mission": mission_raw,
        }
    )

    return AppConfig(
        simulation=_parse_simulation_config(sim_raw),
        sensors=_parse_sensors_config(sensors_raw),
        world=_parse_world_config(world_raw),
        mission=_parse_mission_config(mission_raw),
        config_hash=config_hash,
    )
