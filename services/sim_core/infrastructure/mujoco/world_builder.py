"""Procedural MuJoCo MJCF XML world builder driven entirely by AppConfig."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Final

from sim_core.config.models import AppConfig, TreePlacementConfig

_ARM_DIAGONAL_FACTOR: Final[float] = math.sqrt(0.5)
_ARM_HALF_WIDTH_M: Final[float] = 0.014
_ARM_HALF_HEIGHT_M: Final[float] = 0.010
_CAMERA_MARKER_RADIUS_M: Final[float] = 0.018
_DEGREES_TO_RADIANS: Final[float] = math.pi / 180.0
_MIN_OFFSCREEN_BUFFER_PX: Final[int] = 768
_FRONT_ROTOR_RGBA: Final[str] = "0.12 0.82 0.96 0.85"
_REAR_ROTOR_RGBA: Final[str] = "0.94 0.35 0.25 0.85"

# Multi-lobe organic citrus canopy layout: (dx_ratio, dy_ratio, dz_ratio, r_ratio, material)
_CANOPY_LOBES: Final[tuple[tuple[float, float, float, float, str], ...]] = (
    (0.00, 0.00, 0.22, 0.62, "canopy_dark_mat"),
    (0.46, 0.14, 0.06, 0.50, "canopy_mid_mat"),
    (-0.44, 0.20, 0.10, 0.52, "canopy_mid_mat"),
    (0.16, -0.48, 0.08, 0.48, "canopy_dark_mat"),
    (-0.22, -0.42, 0.24, 0.46, "canopy_mid_mat"),
    (0.32, 0.36, 0.44, 0.44, "canopy_light_mat"),
    (-0.28, 0.32, 0.48, 0.42, "canopy_light_mat"),
    (0.04, -0.08, 0.64, 0.44, "canopy_light_mat"),
)

# Primary branch offsets radiating from upper trunk into canopy
_BRANCH_ANGLES_RAD: Final[tuple[float, ...]] = (0.2, 2.3, 4.3)
_BRANCH_TILT_RAD: Final[float] = 0.52
_BRANCH_LENGTH_RATIO: Final[float] = 0.55
_BRANCH_RADIUS_RATIO: Final[float] = 0.45
_SOIL_DISK_RADIUS_RATIO: Final[float] = 0.72
_SOIL_DISK_HEIGHT_M: Final[float] = 0.02
_LEMON_RING_RADIUS_RATIO: Final[float] = 0.84
_LEMON_RING_HEIGHT_RATIO: Final[float] = 0.22
_LEMON_VERTICAL_VARIATION: Final[float] = 0.24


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


def _citrus_tree_body_xml(
    tree: TreePlacementConfig,
    lemon_radius_m: float,
    collider_radius_ratio: float,
    collider_height_ratio: float,
) -> str:
    """Build a realistic multi-layered procedural citrus tree MJCF body with cylinder collider.

    Includes an invisible full-height, full-width cylindrical collider preventing UAV
    penetration, an earthy soil mulch base, tapered bark trunk, three primary limbs,
    eight overlapping multi-tone foliage crown clusters, and bright yellow lemons.

    Args:
        tree: Configured position, trunk, canopy, and lemon parameters.
        lemon_radius_m: Radius of each spherical lemon in meters.
        collider_radius_ratio: Multiplier of `canopy_radius_m` for the cylindrical collider radius.
        collider_height_ratio: Multiplier of `canopy_radius_m` added above `trunk_height_m`
            for total tree collider height.

    Returns:
        Formatted MJCF `<body>...</body>` XML fragment.
    """
    th = tree.trunk_height_m
    tr = tree.trunk_radius_m
    cr = tree.canopy_radius_m
    rot = tree.rotation_rad
    cos_r = math.cos(rot)
    sin_r = math.sin(rot)

    col_radius = cr * collider_radius_ratio
    col_total_h = th + cr * collider_height_ratio
    col_half_h = col_total_h * 0.5

    lines: list[str] = [f'    <body name="{tree.tree_id}" pos="{tree.x_m:.3f} {tree.y_m:.3f} 0">']

    # Full-width, full-height cylindrical collider preventing drone pass-through
    lines.append(
        f'      <geom name="{tree.tree_id}_collider" type="cylinder" '
        f'pos="0 0 {col_half_h:.3f}" '
        f'size="{col_radius:.3f} {col_half_h:.3f}" '
        'rgba="0 0 0 0" friction="0.8 0.05 0.01"/>'
    )

    # Soil mulch mound around tree roots
    soil_r = cr * _SOIL_DISK_RADIUS_RATIO
    lines.append(
        f'      <geom name="{tree.tree_id}_soil" type="cylinder" '
        f'pos="0 0 {_SOIL_DISK_HEIGHT_M * 0.5:.3f}" '
        f'size="{soil_r:.3f} {_SOIL_DISK_HEIGHT_M * 0.5:.3f}" '
        'material="soil_mat" contype="0" conaffinity="0"/>'
    )

    # Root flare & main bark trunk (visual only; collision handled by full tree cylinder)
    lines.append(
        f'      <geom name="{tree.tree_id}_root" type="cylinder" '
        f'pos="0 0 0.12" size="{tr * 1.45:.3f} 0.12" '
        'material="bark_dark_mat" contype="0" conaffinity="0"/>'
    )
    lines.append(
        f'      <geom name="{tree.tree_id}_trunk" type="capsule" '
        f'fromto="0 0 0.08 {0.04 * cos_r:.3f} {0.04 * sin_r:.3f} {th:.3f}" '
        f'size="{tr:.3f}" material="bark_mat" contype="0" conaffinity="0"/>'
    )

    # Three angled primary limbs entering the foliage crown
    branch_start_z = th * 0.78
    branch_len = cr * _BRANCH_LENGTH_RATIO
    branch_r = tr * _BRANCH_RADIUS_RATIO
    for idx, base_angle in enumerate(_BRANCH_ANGLES_RAD):
        ang = base_angle + rot
        bx = math.cos(ang) * branch_len * math.sin(_BRANCH_TILT_RAD)
        by = math.sin(ang) * branch_len * math.sin(_BRANCH_TILT_RAD)
        bz = branch_start_z + branch_len * math.cos(_BRANCH_TILT_RAD)
        lines.append(
            f'      <geom name="{tree.tree_id}_limb_{idx}" type="capsule" '
            f'fromto="0 0 {branch_start_z:.3f} {bx:.3f} {by:.3f} {bz:.3f}" '
            f'size="{branch_r:.3f}" material="bark_mat" contype="0" conaffinity="0"/>'
        )

    # Multi-layered botanical foliage lobes
    canopy_base_z = th + cr * 0.25
    for idx, (dx_r, dy_r, dz_r, rad_r, mat_name) in enumerate(_CANOPY_LOBES):
        lx = (dx_r * cos_r - dy_r * sin_r) * cr
        ly = (dx_r * sin_r + dy_r * cos_r) * cr
        lz = canopy_base_z + dz_r * cr
        lr = rad_r * cr
        lines.append(
            f'      <geom name="{tree.tree_id}_leaf_{idx}" type="ellipsoid" '
            f'pos="{lx:.3f} {ly:.3f} {lz:.3f}" '
            f'size="{lr * 1.08:.3f} {lr * 0.96:.3f} {lr * 0.86:.3f}" '
            f'material="{mat_name}" contype="0" conaffinity="0"/>'
        )

    # Hanging citrus lemons distributed around the visible outer crown
    if tree.lemon_count > 0:
        for idx in range(tree.lemon_count):
            ang = rot + (2.0 * math.pi * idx) / tree.lemon_count + 0.4
            ring_r = cr * _LEMON_RING_RADIUS_RATIO
            lx = math.cos(ang) * ring_r
            ly = math.sin(ang) * ring_r
            lz = (
                canopy_base_z
                + cr * _LEMON_RING_HEIGHT_RATIO
                + math.sin(ang * 2.0) * cr * _LEMON_VERTICAL_VARIATION
            )
            lines.append(
                f'      <geom name="{tree.tree_id}_lemon_{idx}" type="ellipsoid" '
                f'pos="{lx:.3f} {ly:.3f} {lz:.3f}" '
                f'size="{lemon_radius_m:.3f} {lemon_radius_m:.3f} {lemon_radius_m * 1.25:.3f}" '
                'material="lemon_mat" contype="0" conaffinity="0"/>'
            )

    lines.append("    </body>")
    return "\n".join(lines)


def build_phase0_mjcf_xml(config: AppConfig, pad_texture_path: Path) -> str:
    """Generate the Phase 0 MuJoCo MJCF XML document from typed configuration.

    Constructs the orchard ground, 4-ArUco textured landing pad, realistic multi-layer
    citrus trees with hanging lemons, and quadrotor body with dual cameras, IMU site,
    and 1D downward rangefinder.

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
    cx, cy, cz = sim.drone.collider_half_size_m
    col_z = sim.drone.collider_z_offset_m
    skid_bottom_z = col_z - cz
    skid_y = cy * 0.72
    skid_len = cx * 0.85
    skid_r = 0.012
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

    trees_xml = "\n".join(
        _citrus_tree_body_xml(
            tree=tree,
            lemon_radius_m=world.orchard.lemon_radius_m,
            collider_radius_ratio=world.orchard.tree_collider_radius_ratio,
            collider_height_ratio=world.orchard.tree_collider_height_ratio,
        )
        for tree in world.phase0_trees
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
        '    <quality shadowsize="0" offsamples="0"/>\n'
        '    <map haze="0"/>\n'
        f'    <global offwidth="{offwidth}" offheight="{offheight}"/>\n'
        '    <headlight diffuse="0.78 0.78 0.76" ambient="0.44 0.46 0.46" '
        'specular="0 0 0"/>\n'
        "  </visual>\n\n"
        "  <asset>\n"
        '    <texture type="skybox" builtin="flat" rgb1="0 0 0" '
        'rgb2="0 0 0" width="32" height="32"/>\n'
        '    <texture name="ground_tex" type="2d" builtin="checker" '
        'rgb1="0.20 0.30 0.40" rgb2="0.10 0.15 0.20" width="128" height="128"/>\n'
        f'    <material name="ground_mat" texture="ground_tex" '
        f'texrepeat="{checker_rep} {checker_rep}" reflectance="0" specular="0"/>\n'
        f'    <texture name="aruco_pad_tex" type="2d" file="{tex_posix}"/>\n'
        '    <material name="aruco_pad_mat" texture="aruco_pad_tex" '
        'texuniform="false" texrepeat="1 1" reflectance="0" specular="0"/>\n'
        '    <material name="chassis_mat" rgba="0.14 0.18 0.25 1.0" '
        'reflectance="0" specular="0"/>\n'
        '    <material name="arm_mat" rgba="0.28 0.33 0.42 1.0" reflectance="0" specular="0"/>\n'
        '    <material name="soil_mat" rgba="0.32 0.23 0.15 1.0" reflectance="0" specular="0"/>\n'
        '    <material name="bark_dark_mat" rgba="0.26 0.18 0.12 1.0" '
        'reflectance="0" specular="0"/>\n'
        '    <material name="bark_mat" rgba="0.38 0.27 0.18 1.0" reflectance="0" specular="0"/>\n'
        '    <material name="canopy_dark_mat" rgba="0.11 0.32 0.13 1.0" '
        'reflectance="0" specular="0"/>\n'
        '    <material name="canopy_mid_mat" rgba="0.16 0.44 0.18 1.0" '
        'reflectance="0" specular="0"/>\n'
        '    <material name="canopy_light_mat" rgba="0.24 0.56 0.22 1.0" '
        'reflectance="0" specular="0"/>\n'
        '    <material name="lemon_mat" rgba="0.98 0.86 0.12 1.0" '
        'reflectance="0" specular="0"/>\n'
        "  </asset>\n\n"
        "  <worldbody>\n"
        '    <light name="sun_light" directional="true" pos="6 5 14" dir="-0.35 -0.25 -1" '
        'diffuse="0.88 0.86 0.80" specular="0 0 0" castshadow="false"/>\n'
        f'    <geom name="ground" type="plane" pos="0 0 0" '
        f'size="{ground_half:.2f} {ground_half:.2f} 0.1" material="ground_mat"/>\n\n'
        f'    <body name="landing_pad" pos="{pad_cx:.4f} {pad_cy:.4f} {pad_cz:.4f}">\n'
        f'      <geom name="pad_geom" type="box" size="{pad_size}" material="aruco_pad_mat"/>\n'
        "    </body>\n\n"
        f"{trees_xml}\n\n"
        f'    <body name="drone" pos="{spawn_x:.4f} {spawn_y:.4f} {spawn_z:.4f}">\n'
        '      <freejoint name="drone_freejoint"/>\n'
        f'      <inertial pos="0 0 0" mass="{drone_mass:.4f}" diaginertia="0.024 0.024 0.042"/>\n'
        f'      <geom name="drone_collider" type="box" pos="0 0 {col_z:.4f}" '
        f'size="{cx:.4f} {cy:.4f} {cz:.4f}" rgba="0 0 0 0" friction="1.1 0.05 0.01"/>\n'
        f'      <geom name="chassis" type="box" size="{hx:.4f} {hy:.4f} {hz:.4f}" '
        'material="chassis_mat" contype="0" conaffinity="0"/>\n'
        f'      <geom name="skid_left" type="capsule" '
        f'fromto="{-skid_len:.4f} {skid_y:.4f} {skid_bottom_z + skid_r:.4f} '
        f'{skid_len:.4f} {skid_y:.4f} {skid_bottom_z + skid_r:.4f}" '
        f'size="{skid_r:.4f}" material="arm_mat" contype="0" conaffinity="0"/>\n'
        f'      <geom name="skid_right" type="capsule" '
        f'fromto="{-skid_len:.4f} {-skid_y:.4f} {skid_bottom_z + skid_r:.4f} '
        f'{skid_len:.4f} {-skid_y:.4f} {skid_bottom_z + skid_r:.4f}" '
        f'size="{skid_r:.4f}" material="arm_mat" contype="0" conaffinity="0"/>\n'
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
