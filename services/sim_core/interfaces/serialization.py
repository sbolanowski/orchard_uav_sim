"""Transport serialization helpers mapping domain entities to JSON-safe dicts."""

from __future__ import annotations

import base64

from sim_core.config.models import AppConfig
from sim_core.domain.entities import (
    AuditEvent,
    CameraBundle,
    EpisodeSummary,
    TelemetrySnapshot,
)


def serialize_public_config(config: AppConfig) -> dict[str, object]:
    """Serialize public simulation geometry and safety limits for the UI cockpit."""
    sim = config.simulation
    sensors = config.sensors
    world = config.world
    return {
        "schema_version": sim.schema_version,
        "config_hash": config.config_hash,
        "mission_name": config.mission.name,
        "phase": config.mission.phase,
        "default_seed": config.mission.default_seed,
        "timing": {
            "physics_dt_s": sim.timing.physics_dt_s,
            "telemetry_rate_hz": sim.timing.telemetry_rate_hz,
            "camera_rate_hz": sim.timing.camera_rate_hz,
            "autonomy_budget_s": sim.timing.autonomy_budget_s,
            "teleop_deadman_timeout_s": sim.timing.teleop_deadman_timeout_s,
        },
        "teleop": {
            "max_linear_vel_xy_mps": sim.teleop.max_linear_vel_xy_mps,
            "max_linear_vel_z_mps": sim.teleop.max_linear_vel_z_mps,
            "max_yaw_rate_radps": sim.teleop.max_yaw_rate_radps,
            "default_speed_scale": sim.teleop.default_speed_scale,
            "min_speed_scale": sim.teleop.min_speed_scale,
            "max_speed_scale": sim.teleop.max_speed_scale,
        },
        "geofence": {
            "min_x_m": sim.geofence.min_x_m,
            "max_x_m": sim.geofence.max_x_m,
            "min_y_m": sim.geofence.min_y_m,
            "max_y_m": sim.geofence.max_y_m,
            "min_z_m": sim.geofence.min_z_m,
            "max_z_m": sim.geofence.max_z_m,
        },
        "landing_pad": {
            "size_m": world.landing_pad.size_m,
            "thickness_m": world.landing_pad.thickness_m,
            "center_m": list(world.landing_pad.center_m),
            "landing_tolerance_radius_m": world.landing_pad.landing_tolerance_radius_m,
            "aruco_marker_ids": list(sensors.aruco.marker_ids),
            "marker_offset_ratio": world.landing_pad.marker_offset_ratio,
            "marker_size_ratio": world.landing_pad.marker_size_ratio,
        },
        "cameras": {
            "front": {
                "width_px": sensors.front_camera.width_px,
                "height_px": sensors.front_camera.height_px,
                "fovy_deg": sensors.front_camera.fovy_deg,
            },
            "downward": {
                "width_px": sensors.downward_camera.width_px,
                "height_px": sensors.downward_camera.height_px,
                "fovy_deg": sensors.downward_camera.fovy_deg,
            },
        },
        "battery": {
            "cell_count": sensors.battery.cell_count,
            "full_voltage_v": sensors.battery.full_voltage_v,
            "nominal_voltage_v": sensors.battery.nominal_voltage_v,
            "empty_voltage_v": sensors.battery.empty_voltage_v,
            "low_battery_pct": sensors.battery.low_battery_pct,
            "critical_battery_pct": sensors.battery.critical_battery_pct,
        },
        "orchard": {
            "lemon_radius_m": world.orchard.lemon_radius_m,
            "phase0_trees": [
                {
                    "tree_id": tree.tree_id,
                    "x_m": tree.x_m,
                    "y_m": tree.y_m,
                    "trunk_height_m": tree.trunk_height_m,
                    "trunk_radius_m": tree.trunk_radius_m,
                    "canopy_radius_m": tree.canopy_radius_m,
                    "lemon_count": tree.lemon_count,
                    "rotation_rad": tree.rotation_rad,
                }
                for tree in world.phase0_trees
            ],
        },
    }


def serialize_telemetry(snapshot: TelemetrySnapshot) -> dict[str, object]:
    """Convert an immutable `TelemetrySnapshot` into a JSON-serializable dictionary."""
    pos = snapshot.drone.pose.position
    ori = snapshot.drone.pose.orientation
    qw, qx, qy, qz = snapshot.drone.pose.quaternion_wxyz
    lin = snapshot.drone.twist.linear
    ang = snapshot.drone.twist.angular
    acc = snapshot.imu.linear_acceleration
    gyr = snapshot.imu.angular_velocity
    cmd = snapshot.teleop_applied

    return {
        "run_id": snapshot.run_id,
        "seq": snapshot.seq,
        "sim_time_s": round(snapshot.sim_time_s, 4),
        "wall_time_ms": snapshot.wall_time_ms,
        "budget_remaining_s": round(snapshot.budget_remaining_s, 3),
        "mode": snapshot.mode.value,
        "recording": snapshot.recording,
        "pose": {
            "x": round(pos.x, 4),
            "y": round(pos.y, 4),
            "z": round(pos.z, 4),
            "roll": round(ori.roll, 4),
            "pitch": round(ori.pitch, 4),
            "yaw": round(ori.yaw, 4),
            "qw": round(qw, 5),
            "qx": round(qx, 5),
            "qy": round(qy, 5),
            "qz": round(qz, 5),
        },
        "velocity": {
            "vx": round(lin.x, 4),
            "vy": round(lin.y, 4),
            "vz": round(lin.z, 4),
            "wx": round(ang.x, 4),
            "wy": round(ang.y, 4),
            "wz": round(ang.z, 4),
        },
        "imu": {
            "ax": round(acc.x, 4),
            "ay": round(acc.y, 4),
            "az": round(acc.z, 4),
            "gx": round(gyr.x, 4),
            "gy": round(gyr.y, 4),
            "gz": round(gyr.z, 4),
        },
        "rangefinder": {
            "distance_m": round(snapshot.rangefinder.distance_m, 4),
            "valid": snapshot.rangefinder.valid,
        },
        "teleop_applied": {
            "vx_mps": round(cmd.vx_mps, 4),
            "vy_mps": round(cmd.vy_mps, 4),
            "vz_mps": round(cmd.vz_mps, 4),
            "yaw_rate_radps": round(cmd.yaw_rate_radps, 4),
        },
        "safety": {
            "estop_active": snapshot.safety.estop_active,
            "geofence_clamped": snapshot.safety.geofence_clamped,
            "deadman_expired": snapshot.safety.deadman_expired,
            "budget_exhausted": snapshot.safety.budget_exhausted,
            "motors_armed": snapshot.safety.motors_armed,
            "collision_active": snapshot.safety.collision_active,
            "collided_obstacle": snapshot.safety.collided_obstacle,
        },
        "battery": {
            "soc_pct": snapshot.battery.soc_pct,
            "voltage_v": snapshot.battery.voltage_v,
            "current_a": snapshot.battery.current_a,
            "remaining_s": snapshot.battery.remaining_s,
            "low_warning": snapshot.battery.low_warning,
            "critical": snapshot.battery.critical,
        },
        "last_landing": (
            {
                "classification": snapshot.last_landing.classification,
                "impact_vz_mps": snapshot.last_landing.impact_vz_mps,
                "landing_error_cm": snapshot.last_landing.landing_error_cm,
                "on_pad": snapshot.last_landing.on_pad,
                "sim_time_s": snapshot.last_landing.sim_time_s,
            }
            if snapshot.last_landing is not None
            else None
        ),
        "performance": {
            "sim_rtf": snapshot.performance.sim_rtf,
            "physics_hz": snapshot.performance.physics_hz,
            "camera_fps": snapshot.performance.camera_fps,
        },
        "active_trick": snapshot.active_trick,
        "aruco_markers": [
            {
                "marker_id": det.marker_id,
                "center_px": [round(det.center_px[0], 1), round(det.center_px[1], 1)],
                "corners_px": [[round(pt[0], 1), round(pt[1], 1)] for pt in det.corners_px],
                "corner_count": len(det.corners_px),
            }
            for det in snapshot.aruco_detections
        ],
    }


def serialize_camera_bundle(bundle: CameraBundle) -> dict[str, object]:
    """Convert an immutable `CameraBundle` into base64-encoded JSON payload."""
    return {
        "run_id": bundle.run_id,
        "seq": bundle.seq,
        "sim_time_s": round(bundle.sim_time_s, 4),
        "front": {
            "camera_id": bundle.front.camera_id.value,
            "width_px": bundle.front.width_px,
            "height_px": bundle.front.height_px,
            "jpeg_b64": base64.b64encode(bundle.front.jpeg_bytes).decode("ascii"),
        },
        "downward": {
            "camera_id": bundle.downward.camera_id.value,
            "width_px": bundle.downward.width_px,
            "height_px": bundle.downward.height_px,
            "jpeg_b64": base64.b64encode(bundle.downward.jpeg_bytes).decode("ascii"),
        },
        "aruco_markers": [
            {
                "marker_id": det.marker_id,
                "center_px": [round(det.center_px[0], 1), round(det.center_px[1], 1)],
                "corners_px": [[round(pt[0], 1), round(pt[1], 1)] for pt in det.corners_px],
                "corner_count": len(det.corners_px),
            }
            for det in bundle.aruco_detections
        ],
    }


def serialize_episode_summary(summary: EpisodeSummary) -> dict[str, object]:
    """Serialize an `EpisodeSummary` into a flat JSON-friendly dict."""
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


def serialize_audit_event(event: AuditEvent) -> dict[str, object]:
    """Serialize an `AuditEvent` into a JSON-friendly dictionary."""
    return {
        "sim_time_s": round(event.sim_time_s, 4),
        "wall_time_ms": event.wall_time_ms,
        "event_type": event.event_type.value,
        "message": event.message,
        "payload": dict(event.payload),
    }
