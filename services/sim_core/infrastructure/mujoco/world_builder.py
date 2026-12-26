"""Procedural MuJoCo MJCF XML world builder driven entirely by AppConfig."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Final

from sim_core.config.models import AppConfig

_ARM_DIAGONAL_FACTOR: Final[float] = math.sqrt(0.5)
_ARM_HALF_WIDTH_M: Final[float] = 0.014
_ARM_HALF_HEIGHT_M: Final[float] = 0.010
_CAMERA_MARKER_RADIUS_M: Final[float] = 0.018
_LANDMARK_HEIGHT_M: Final[float] = 1.4
_LANDMARK_RADIUS_M: Final[float] = 0.06
_LANDMARK_OFFSET_RATIO: Final[float] = 0.62
_DEGREES_TO_RADIANS: Final[float] = math.pi / 180.0
_MIN_OFFSCREEN_BUFFER_PX: Final[int] = 640
_FRONT_ROTOR_RGBA: Final[str] = "0.12 0.78 0.92 0.85"
_REAR_ROTOR_RGBA: Final[str] = "0.92 0.35 0.25 0.85"


def _rotor_geom_xml(
    name: str,
    x: float,
    y: float,
    z: float,
    radius: float,
    height: float,
    rgba: str,
) -> str:
    """Build a non-colliding MuJoCo cylinder geom element for one quadrotor rotor."""
    return (
        f'      <geom name="{name}" type="cylinder" '
        f'pos="{x:.4f} {y:.4f} {z:.4f}" '
        f'size="{radius:.4f} {height:.4f}" '
        f'rgba="{rgba}" contype="0" conaffinity="0"/>'
    )


def _post_body_xml(name: str, x: float, y: float, half_z: float) -> str:
    """Build a perimeter visual reference bollard body for front-camera depth parallax."""
    cap_z = half_z + 0.18
    return (
        f'    <body name="{name}" pos="{x:.2f} {y:.2f} {half_z:.2f}">\n'
        f'      <geom type="cylinder" size="{_LANDMARK_RADIUS_M:.3f} {half_z:.3f}" '
        f'material="post_mat"/>\n'
        f'      <geom type="sphere" pos="0 0 {cap_z:.3f}" size="0.24" material="post_cap_mat"/>\n'
        f"    </body>"
    )


def build_phase0_mjcf_xml(config: AppConfig, pad_texture_path: Path) -> str:
    """Generate the Phase 0 MuJoCo MJCF XML document from typed configuration.

    Constructs the ground plane, 4-ArUco textured landing pad, perimeter visual
    reference posts (providing front-camera motion parallax), and quadrotor body
    with dual cameras, IMU site, and 1D downward rangefinder.

    Args:
        config: Complete validated application configuration.
        pad_texture_path: Absolute path to the generated 4-ArUco pad PNG texture.

    Returns:
        Valid MJCF XML string ready for `mujoco.MjModel.from_xml_string`.
    """
    sim = config.simulation
    sensors = config.sensors
    world = config.world

    dt = sim.timing.physics_dt_s
    gravity = sim.drone.gravity_mps2
    drone_mass = sim.drone.mass_kg
    hx, hy, hz = sim.drone.body_half_size_m
    arm_len = sim.drone.arm_length_m
    arm_diag = arm_len * _ARM_DIAGONAL_FACTOR
    arm_half_len = arm_len * 0.5
    rotor_r = sim.drone.rotor_radius_m
    rotor_h = sim.drone.rotor_height_m
    spawn_x, spawn_y, spawn_z = sim.drone.spawn_position_m

    ground_half = world.ground.half_extent_m
    checker_rep = world.ground.checker_repeat

    pad_half = world.landing_pad.size_m * 0.5
    pad_half_thick = world.landing_pad.thickness_m * 0.5
    pad_cx, pad_cy, pad_cz = world.landing_pad.center_m

    front_cam = sensors.front_camera
    down_cam = sensors.downward_camera
    offwidth = max(_MIN_OFFSCREEN_BUFFER_PX, front_cam.width_px, down_cam.width_px)
    offheight = max(_MIN_OFFSCREEN_BUFFER_PX, front_cam.height_px, down_cam.height_px)

    pitch_rad = front_cam.pitch_down_deg * _DEGREES_TO_RADIANS
    front_xyaxes = f"0 -1 0 {math.sin(pitch_rad):.6f} 0 {math.cos(pitch_rad):.6f}"
    down_xyaxes = "0 -1 0 1 0 0"

    fx, fy, fz = front_cam.mount_position_m
    dx, dy, dz = down_cam.mount_position_m

    post_x = sim.geofence.max_x_m * _LANDMARK_OFFSET_RATIO
    post_y = sim.geofence.max_y_m * _LANDMARK_OFFSET_RATIO
    post_half_z = _LANDMARK_HEIGHT_M * 0.5

    posts_xml = "\n".join(
        [
            _post_body_xml("ref_post_ne", post_x, post_y, post_half_z),
            _post_body_xml("ref_post_nw", -post_x, post_y, post_half_z),
            _post_body_xml("ref_post_se", post_x, -post_y, post_half_z),
            _post_body_xml("ref_post_sw", -post_x, -post_y, post_half_z),
        ]
    )

    rotor_specs = (
        ("rotor_fl", arm_diag, arm_diag, _FRONT_ROTOR_RGBA),
        ("rotor_fr", arm_diag, -arm_diag, _FRONT_ROTOR_RGBA),
        ("rotor_rl", -arm_diag, arm_diag, _REAR_ROTOR_RGBA),
        ("rotor_rr", -arm_diag, -arm_diag, _REAR_ROTOR_RGBA),
    )
    rotors_xml = "\n".join(
        _rotor_geom_xml(name, rx, ry, hz, rotor_r, rotor_h, rgba)
        for name, rx, ry, rgba in rotor_specs
    )

    arm_size = f"{arm_half_len:.4f} {_ARM_HALF_WIDTH_M:.4f} {_ARM_HALF_HEIGHT_M:.4f}"
    pad_size = f"{pad_half:.4f} {pad_half:.4f} {pad_half_thick:.4f}"
    rf_site = sensors.rangefinder.site_name
    rf_sensor = sensors.rangefinder.sensor_name
    tex_posix = pad_texture_path.as_posix()

    return (
        '<mujoco model="citrusguard_phase0">\n'
        '  <compiler angle="radian" coordinate="local"/>\n'
        f'  <option timestep="{dt:.6f}" gravity="0 0 {-gravity:.4f}" integrator="RK4"/>\n\n'
        "  <visual>\n"
        f'    <global offwidth="{offwidth}" offheight="{offheight}"/>\n'
        '    <headlight diffuse="0.75 0.75 0.75" ambient="0.35 0.35 0.35" '
        'specular="0.15 0.15 0.15"/>\n'
        '    <rgba haze="0.82 0.90 0.96 1"/>\n'
        "  </visual>\n\n"
        "  <asset>\n"
        '    <texture type="skybox" builtin="gradient" rgb1="0.45 0.68 0.92" '
        'rgb2="0.85 0.92 0.98" width="256" height="256"/>\n'
        '    <texture name="ground_tex" type="2d" builtin="checker" '
        'rgb1="0.28 0.38 0.24" rgb2="0.24 0.33 0.21" width="512" height="512"/>\n'
        f'    <material name="ground_mat" texture="ground_tex" '
        f'texrepeat="{checker_rep} {checker_rep}" reflectance="0.05"/>\n'
        f'    <texture name="aruco_pad_tex" type="2d" file="{tex_posix}"/>\n'
        '    <material name="aruco_pad_mat" texture="aruco_pad_tex" '
        'texuniform="false" texrepeat="1 1" reflectance="0.02"/>\n'
        '    <material name="chassis_mat" rgba="0.14 0.18 0.25 1.0" '
        'specular="0.4" shininess="0.5"/>\n'
        '    <material name="arm_mat" rgba="0.28 0.33 0.42 1.0"/>\n'
        '    <material name="post_mat" rgba="0.88 0.56 0.14 1.0"/>\n'
        '    <material name="post_cap_mat" rgba="0.16 0.58 0.32 1.0"/>\n'
        "  </asset>\n\n"
        "  <worldbody>\n"
        '    <light name="sun_light" directional="true" pos="4 4 12" dir="-0.2 -0.2 -1" '
        'diffuse="0.9 0.9 0.85" specular="0.2 0.2 0.2"/>\n'
        f'    <geom name="ground" type="plane" pos="0 0 0" '
        f'size="{ground_half:.2f} {ground_half:.2f} 0.1" material="ground_mat"/>\n\n'
        f'    <body name="landing_pad" pos="{pad_cx:.4f} {pad_cy:.4f} {pad_cz:.4f}">\n'
        f'      <geom name="pad_geom" type="box" size="{pad_size}" material="aruco_pad_mat"/>\n'
        "    </body>\n\n"
        f"{posts_xml}\n\n"
        f'    <body name="drone" pos="{spawn_x:.4f} {spawn_y:.4f} {spawn_z:.4f}">\n'
        '      <freejoint name="drone_freejoint"/>\n'
        f'      <inertial pos="0 0 0" mass="{drone_mass:.4f}" diaginertia="0.018 0.018 0.032"/>\n'
        f'      <geom name="chassis" type="box" size="{hx:.4f} {hy:.4f} {hz:.4f}" '
        'material="chassis_mat"/>\n'
        f'      <geom name="nose_indicator" type="sphere" pos="{hx + 0.015:.4f} 0 0" '
        f'size="{_CAMERA_MARKER_RADIUS_M:.4f}" rgba="0.98 0.78 0.12 1" '
        'contype="0" conaffinity="0"/>\n'
        f'      <geom name="arm_diag_1" type="box" size="{arm_size}" '
        'euler="0 0 0.785398" material="arm_mat" contype="0" conaffinity="0"/>\n'
        f'      <geom name="arm_diag_2" type="box" size="{arm_size}" '
        'euler="0 0 -0.785398" material="arm_mat" contype="0" conaffinity="0"/>\n'
        f"{rotors_xml}\n"
        '      <site name="imu_site" pos="0 0 0" size="0.01"/>\n'
        f'      <site name="{rf_site}" pos="{dx:.4f} {dy:.4f} {dz:.4f}" '
        'zaxis="0 0 -1" size="0.008"/>\n'
        f'      <camera name="{front_cam.name}" pos="{fx:.4f} {fy:.4f} {fz:.4f}" '
        f'xyaxes="{front_xyaxes}" fovy="{front_cam.fovy_deg:.2f}"/>\n'
        f'      <camera name="{down_cam.name}" pos="{dx:.4f} {dy:.4f} {dz:.4f}" '
        f'xyaxes="{down_xyaxes}" fovy="{down_cam.fovy_deg:.2f}"/>\n'
        "    </body>\n"
        "  </worldbody>\n\n"
        "  <sensor>\n"
        '    <accelerometer name="imu_accel" site="imu_site"/>\n'
        '    <gyro name="imu_gyro" site="imu_site"/>\n'
        f'    <rangefinder name="{rf_sensor}" site="{rf_site}"/>\n'
        "  </sensor>\n"
        "</mujoco>\n"
    )
