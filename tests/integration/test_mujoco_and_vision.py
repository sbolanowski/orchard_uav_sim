"""Integration tests for MuJoCo physics stepping, dual cameras, and 4-ArUco detection."""

from __future__ import annotations

import math
from pathlib import Path

import pytest

from sim_core.config import load_app_config
from sim_core.domain import AcrobaticTrick, CameraId, TeleopCommand
from sim_core.infrastructure.mujoco import MuJoCoPhysicsEngine
from sim_core.infrastructure.vision import OpenCvArUcoDetector


def test_mujoco_takeoff_hover_and_four_aruco_detection(tmp_path: Path) -> None:
    """Drone climbs above the pad under teleop and detects all 4 ArUco corner markers."""
    config = load_app_config()
    engine = MuJoCoPhysicsEngine(config=config, artifacts_dir=tmp_path)
    detector = OpenCvArUcoDetector(
        aruco_config=config.sensors.aruco,
        jpeg_quality=config.simulation.transport.jpeg_quality,
    )

    try:
        initial = engine.read_drone_state()
        assert initial.pose.position.z == pytest.approx(
            config.simulation.drone.spawn_position_m[2], abs=0.02
        )

        # Climb straight up for 1.8 seconds so all 4 corner markers enter downward FOV
        steps = int(1.8 / config.simulation.timing.physics_dt_s)
        climb_cmd = TeleopCommand(vx_mps=0.0, vy_mps=0.0, vz_mps=1.0, yaw_rate_radps=0.0)
        for _ in range(steps):
            engine.step(climb_cmd, estop_active=False)

        # Hover briefly to stabilize attitude
        hover_steps = int(0.4 / config.simulation.timing.physics_dt_s)
        for _ in range(hover_steps):
            engine.step(TeleopCommand.zero(), estop_active=False)

        state = engine.read_drone_state()
        assert state.pose.position.z > 1.2

        rf = engine.read_rangefinder()
        assert rf.valid
        assert rf.distance_m > 1.0

        imu = engine.read_imu()
        assert imu.linear_acceleration.z > 5.0

        front_rgb, fw, fh = engine.render_camera_rgb(CameraId.FRONT)
        front_jpeg = detector.encode_jpeg(front_rgb, fw, fh)
        assert len(front_jpeg) > 1000

        down_rgb, dw, dh = engine.render_camera_rgb(CameraId.DOWNWARD)
        detections, down_jpeg = detector.detect_and_annotate_jpeg(down_rgb, dw, dh)
        assert len(down_jpeg) > 1000

        detected_ids = {det.marker_id for det in detections}
        expected_ids = set(config.sensors.aruco.marker_ids)
        assert detected_ids == expected_ids, (
            f"Expected all 4 ArUco markers {expected_ids}, detected {detected_ids} "
            f"at altitude {state.pose.position.z:.2f}m"
        )
    finally:
        engine.close()


def test_mujoco_estop_cuts_thrust_and_descends(tmp_path: Path) -> None:
    """Engaging E-Stop cuts propulsion and causes the airborne drone to drop."""
    config = load_app_config()
    engine = MuJoCoPhysicsEngine(config=config, artifacts_dir=tmp_path)
    try:
        climb_steps = int(1.0 / config.simulation.timing.physics_dt_s)
        for _ in range(climb_steps):
            engine.step(TeleopCommand(vz_mps=1.2), estop_active=False)
        peak_z = engine.read_drone_state().pose.position.z
        assert peak_z > 0.7

        drop_steps = int(0.5 / config.simulation.timing.physics_dt_s)
        for _ in range(drop_steps):
            engine.step(TeleopCommand(vz_mps=1.2), estop_active=True)

        after_estop_z = engine.read_drone_state().pose.position.z
        assert after_estop_z < peak_z - 0.3

        # Settle completely onto the pad: larger landing collider keeps belly cleanly above ground
        for _ in range(int(1.2 / config.simulation.timing.physics_dt_s)):
            engine.step(TeleopCommand.zero(), estop_active=True)
        landed_z = engine.read_drone_state().pose.position.z
        assert landed_z >= 0.095, f"Drone collider clipped ground/pad: landed_z={landed_z:.3f}m"
    finally:
        engine.close()


def test_mujoco_quadrotor_exhibits_real_inertia_and_tilt_coupling(tmp_path: Path) -> None:
    """Underactuated thrust pitches nose-down to accelerate and glides smoothly on release."""
    config = load_app_config()
    engine = MuJoCoPhysicsEngine(config=config, artifacts_dir=tmp_path)
    dt = config.simulation.timing.physics_dt_s
    try:
        # Climb to safe hover altitude first
        for _ in range(round(1.5 / dt)):
            engine.step(TeleopCommand(vz_mps=1.2), estop_active=False)

        # Command forward flight: drone must pitch nose-down (> 0) and build forward momentum
        max_pitch_rad = 0.0
        for _ in range(round(1.0 / dt)):
            state = engine.step(TeleopCommand(vx_mps=2.5), estop_active=False)
            max_pitch_rad = max(max_pitch_rad, state.pose.orientation.pitch)

        cruise_state = engine.read_drone_state()
        assert max_pitch_rad > 0.08, f"Expected noticeable forward pitch tilt, got {max_pitch_rad}"
        assert cruise_state.twist.linear.x > 1.2

        # Release stick to zero: drone must glide forward with momentum rather than stop on rails
        release_x = cruise_state.pose.position.x
        min_brake_pitch_rad = cruise_state.pose.orientation.pitch
        for _ in range(round(0.35 / dt)):
            state = engine.step(TeleopCommand.zero(), estop_active=False)
            min_brake_pitch_rad = min(min_brake_pitch_rad, state.pose.orientation.pitch)

        glided_state = engine.read_drone_state()
        assert glided_state.pose.position.x > release_x + 0.25, "Expected physical momentum glide"
        assert min_brake_pitch_rad < 0.0, "Expected nose-up braking flare when decelerating"
    finally:
        engine.close()


def test_mujoco_tree_collider_blocks_drone_passage(tmp_path: Path) -> None:
    """Cylindrical tree collider prevents the UAV from flying through tree canopy or trunk."""
    config = load_app_config()
    target_tree = config.world.phase0_trees[0]
    expected_col_r = target_tree.canopy_radius_m * config.world.orchard.tree_collider_radius_ratio
    dt = config.simulation.timing.physics_dt_s

    engine = MuJoCoPhysicsEngine(config=config, artifacts_dir=tmp_path)
    try:
        # Climb to canopy height (~1.5 m)
        for _ in range(round(1.6 / dt)):
            engine.step(TeleopCommand(vz_mps=1.2), estop_active=False)

        # Fly directly toward target_tree center for 3.5 seconds
        heading = math.atan2(target_tree.y_m, target_tree.x_m)
        cmd = TeleopCommand(
            vx_mps=2.5 * math.cos(heading),
            vy_mps=2.5 * math.sin(heading),
            vz_mps=0.0,
        )
        min_dist = float("inf")
        for _ in range(round(3.5 / dt)):
            state = engine.step(cmd, estop_active=False)
            dist = math.hypot(
                state.pose.position.x - target_tree.x_m,
                state.pose.position.y - target_tree.y_m,
            )
            min_dist = min(min_dist, dist)

        # Drone center must stay physically outside the tree cylinder boundary
        assert min_dist >= expected_col_r - 0.05, (
            f"Drone penetrated tree '{target_tree.tree_id}': min_dist={min_dist:.3f}m < "
            f"collider_radius={expected_col_r:.3f}m"
        )
    finally:
        engine.close()


@pytest.mark.parametrize(
    ("trick", "axis", "expected_sign"),
    [
        (AcrobaticTrick.BACKFLIP, "y", -1.0),
        (AcrobaticTrick.ROLL_CCW, "x", -1.0),
        (AcrobaticTrick.ROLL_CW, "x", 1.0),
    ],
)
def test_mujoco_acrobatic_flips_execute_360_and_recover_safely(
    tmp_path: Path,
    trick: AcrobaticTrick,
    axis: str,
    expected_sign: float,
) -> None:
    """Real MuJoCo 3-phase acro maneuver spins full 360° on the requested axis and recovers."""
    config = load_app_config()
    dt = config.simulation.timing.physics_dt_s
    engine = MuJoCoPhysicsEngine(config=config, artifacts_dir=tmp_path)
    try:
        # Climb cleanly to ~2.2 m AGL before executing maneuver
        for _ in range(round(2.0 / dt)):
            engine.step(TeleopCommand(vz_mps=1.2), estop_active=False)
        for _ in range(round(0.4 / dt)):
            engine.step(TeleopCommand.zero(), estop_active=False)

        assert engine.trigger_trick(trick)
        assert engine.read_active_trick() is trick

        peak_signed_rate = 0.0
        min_z = float("inf")
        integrated_rad = 0.0
        for _ in range(round(1.6 / dt)):
            state = engine.step(TeleopCommand.zero(), estop_active=False)
            min_z = min(min_z, state.pose.position.z)
            omega = state.twist.angular.y if axis == "y" else state.twist.angular.x
            signed_omega = expected_sign * omega
            peak_signed_rate = max(peak_signed_rate, signed_omega)
            if engine.read_active_trick() is not None:
                integrated_rad += max(0.0, signed_omega) * dt

        # Stabilize briefly after maneuver completes
        for _ in range(round(0.5 / dt)):
            engine.step(TeleopCommand.zero(), estop_active=False)

        final_state = engine.read_drone_state()
        assert engine.read_active_trick() is None, f"Trick {trick.value} failed to complete"
        assert peak_signed_rate > 7.5, (
            f"Expected vigorous rotation rate for {trick.value}, got {peak_signed_rate:.2f} rad/s"
        )
        assert integrated_rad > 5.0, (
            f"Expected near-360° integrated rotation for {trick.value}, got {integrated_rad:.2f}rad"
        )
        assert min_z > 0.4, f"Drone dropped too low during {trick.value}: min_z={min_z:.2f}m"
        assert abs(final_state.pose.orientation.roll) < 0.35
        assert abs(final_state.pose.orientation.pitch) < 0.35
    finally:
        engine.close()
