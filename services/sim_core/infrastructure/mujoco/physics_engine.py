"""MuJoCo physics simulation and headless camera rendering adapter."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Final

import mujoco
import numpy as np

from sim_core.config.constants import GENERATED_SUBDIR, PAD_TEXTURE_FILENAME
from sim_core.config.models import AppConfig
from sim_core.domain.entities import DroneState, ImuSample, RangefinderSample
from sim_core.domain.enums import CameraId
from sim_core.domain.value_objects import EulerAngles, Pose3D, TeleopCommand, Twist3D, Vector3
from sim_core.infrastructure.mujoco.world_builder import build_phase0_mjcf_xml
from sim_core.infrastructure.vision.aruco_pad import generate_aruco_pad_texture

_DRONE_BODY_NAME: Final[str] = "drone"
_IMU_ACCEL_SENSOR_NAME: Final[str] = "imu_accel"
_IMU_GYRO_SENSOR_NAME: Final[str] = "imu_gyro"
_MUJOCO_RANGEFINDER_NO_HIT: Final[float] = 0.0
_WRENCH_DOF_COUNT: Final[int] = 6


class MuJoCoPhysicsEngine:
    """MuJoCo implementation of `PhysicsEnginePort` with stabilized velocity teleop control."""

    def __init__(self, config: AppConfig, artifacts_dir: Path) -> None:
        """Compile the procedural MuJoCo world and initialize offscreen renderers.

        Args:
            config: Validated application configuration bundle.
            artifacts_dir: Base artifacts directory used to store generated pad textures.
        """
        self._config = config
        self._artifacts_dir = artifacts_dir
        self._rng = np.random.default_rng(config.mission.default_seed)

        texture_path = artifacts_dir / GENERATED_SUBDIR / PAD_TEXTURE_FILENAME
        generate_aruco_pad_texture(
            pad_config=config.world.landing_pad,
            aruco_config=config.sensors.aruco,
            output_path=texture_path,
        )

        xml_content = build_phase0_mjcf_xml(config=config, pad_texture_path=texture_path)
        self._model = mujoco.MjModel.from_xml_string(xml_content)
        self._data = mujoco.MjData(self._model)

        self._drone_body_id = int(
            mujoco.mj_name2id(self._model, mujoco.mjtObj.mjOBJ_BODY, _DRONE_BODY_NAME)
        )
        self._accel_sensor_id = int(
            mujoco.mj_name2id(self._model, mujoco.mjtObj.mjOBJ_SENSOR, _IMU_ACCEL_SENSOR_NAME)
        )
        self._gyro_sensor_id = int(
            mujoco.mj_name2id(self._model, mujoco.mjtObj.mjOBJ_SENSOR, _IMU_GYRO_SENSOR_NAME)
        )
        self._rf_sensor_id = int(
            mujoco.mj_name2id(
                self._model,
                mujoco.mjtObj.mjOBJ_SENSOR,
                config.sensors.rangefinder.sensor_name,
            )
        )

        self._front_renderer = mujoco.Renderer(
            self._model,
            height=config.sensors.front_camera.height_px,
            width=config.sensors.front_camera.width_px,
        )
        self._downward_renderer = mujoco.Renderer(
            self._model,
            height=config.sensors.downward_camera.height_px,
            width=config.sensors.downward_camera.width_px,
        )

        self.reset(config.mission.default_seed)

    def reset(self, seed: int) -> DroneState:
        """Reset MuJoCo state to the initial spawn pose with a fresh deterministic RNG seed.

        Args:
            seed: Deterministic integer seed.

        Returns:
            Initial `DroneState` after forward kinematics update.
        """
        self._rng = np.random.default_rng(seed)
        mujoco.mj_resetData(self._model, self._data)
        self._data.xfrc_applied[:] = 0.0
        mujoco.mj_forward(self._model, self._data)
        return self.read_drone_state()

    def step(self, command: TeleopCommand, estop_active: bool) -> DroneState:
        """Advance MuJoCo physics by one fixed timestep applying stabilized control wrenches.

        Args:
            command: Safe body-frame velocity/yaw-rate setpoint.
            estop_active: When True, cuts propulsion wrenches to zero immediately.

        Returns:
            Updated `DroneState`.
        """
        if estop_active:
            self._data.xfrc_applied[self._drone_body_id] = np.zeros(
                _WRENCH_DOF_COUNT, dtype=np.float64
            )
        else:
            wrench = self._compute_stabilized_wrench(command)
            self._data.xfrc_applied[self._drone_body_id] = wrench

        mujoco.mj_step(self._model, self._data)
        return self.read_drone_state()

    def _compute_stabilized_wrench(self, command: TeleopCommand) -> np.ndarray:
        """Compute world-frame force and torque stabilizing the quadrotor to a velocity setpoint.

        Args:
            command: Clamped body-frame teleoperation command.

        Returns:
            6-element `[fx, fy, fz, tx, ty, tz]` external wrench in world frame for `xfrc_applied`.
        """
        drone_cfg = self._config.simulation.drone
        state = self.read_drone_state()
        yaw = state.pose.orientation.yaw
        roll = state.pose.orientation.roll
        pitch = state.pose.orientation.pitch

        desired_vel_w = command.to_world_linear_velocity(yaw_rad=yaw)
        vel_w = state.twist.linear
        ang_b = state.twist.angular

        # Desired world-frame acceleration with horizontal tilt limit
        max_horiz_accel = drone_cfg.gravity_mps2 * math.tan(drone_cfg.max_tilt_rad)
        ax_des = drone_cfg.velocity_kp_xy * (desired_vel_w.x - vel_w.x) - (
            drone_cfg.linear_damping * vel_w.x
        )
        ay_des = drone_cfg.velocity_kp_xy * (desired_vel_w.y - vel_w.y) - (
            drone_cfg.linear_damping * vel_w.y
        )
        horiz_norm = math.hypot(ax_des, ay_des)
        if horiz_norm > max_horiz_accel and horiz_norm > 0.0:
            scale = max_horiz_accel / horiz_norm
            ax_des *= scale
            ay_des *= scale

        az_des = (
            drone_cfg.gravity_mps2
            + drone_cfg.velocity_kp_z * (desired_vel_w.z - vel_w.z)
            - drone_cfg.linear_damping * vel_w.z
        )
        fx_w = drone_cfg.mass_kg * ax_des
        fy_w = drone_cfg.mass_kg * ay_des
        fz_w = max(0.0, drone_cfg.mass_kg * az_des)

        # Express desired horizontal acceleration in yaw-aligned body frame for visual pitch/roll
        cos_yaw = math.cos(yaw)
        sin_yaw = math.sin(yaw)
        ax_b = ax_des * cos_yaw + ay_des * sin_yaw
        ay_b = -ax_des * sin_yaw + ay_des * cos_yaw

        desired_pitch = max(
            -drone_cfg.max_tilt_rad,
            min(drone_cfg.max_tilt_rad, ax_b / drone_cfg.gravity_mps2),
        )
        desired_roll = max(
            -drone_cfg.max_tilt_rad,
            min(drone_cfg.max_tilt_rad, -ay_b / drone_cfg.gravity_mps2),
        )

        # Body-frame stabilizing torques rotated to world frame for xfrc_applied
        tau_roll_b = (
            drone_cfg.attitude_kp_rp * (desired_roll - roll)
            - drone_cfg.attitude_kd_rp * ang_b.x
        )
        tau_pitch_b = (
            drone_cfg.attitude_kp_rp * (desired_pitch - pitch)
            - drone_cfg.attitude_kd_rp * ang_b.y
        )
        tau_yaw_b = (
            drone_cfg.yaw_rate_kp * (command.yaw_rate_radps - ang_b.z)
            - drone_cfg.angular_damping * ang_b.z
        )

        rot_mat = self._data.xmat[self._drone_body_id].reshape(3, 3)
        tau_w = rot_mat @ np.array([tau_roll_b, tau_pitch_b, tau_yaw_b], dtype=np.float64)

        return np.array(
            [fx_w, fy_w, fz_w, float(tau_w[0]), float(tau_w[1]), float(tau_w[2])],
            dtype=np.float64,
        )

    def read_drone_state(self) -> DroneState:
        """Read current 6-DoF pose and twist directly from MuJoCo `qpos`/`qvel`."""
        qpos = self._data.qpos
        qvel = self._data.qvel
        pose = Pose3D(
            position=Vector3(x=float(qpos[0]), y=float(qpos[1]), z=float(qpos[2])),
            orientation=EulerAngles.from_quaternion_wxyz(
                w=float(qpos[3]),
                x=float(qpos[4]),
                y=float(qpos[5]),
                z=float(qpos[6]),
            ),
        )
        twist = Twist3D(
            linear=Vector3(x=float(qvel[0]), y=float(qvel[1]), z=float(qvel[2])),
            angular=Vector3(x=float(qvel[3]), y=float(qvel[4]), z=float(qvel[5])),
        )
        return DroneState(sim_time_s=float(self._data.time), pose=pose, twist=twist)

    def read_imu(self) -> ImuSample:
        """Read simulated accelerometer and gyroscope data from MuJoCo sensors."""
        accel_addr = int(self._model.sensor_adr[self._accel_sensor_id])
        gyro_addr = int(self._model.sensor_adr[self._gyro_sensor_id])

        accel = self._data.sensordata[accel_addr : accel_addr + 3].copy()
        gyro = self._data.sensordata[gyro_addr : gyro_addr + 3].copy()

        imu_cfg = self._config.sensors.imu
        if imu_cfg.noise_enabled or self._config.mission.enable_sensor_noise:
            accel += self._rng.normal(0.0, imu_cfg.accel_noise_std_mps2, size=3)
            gyro += self._rng.normal(0.0, imu_cfg.gyro_noise_std_radps, size=3)

        return ImuSample(
            linear_acceleration=Vector3(x=float(accel[0]), y=float(accel[1]), z=float(accel[2])),
            angular_velocity=Vector3(x=float(gyro[0]), y=float(gyro[1]), z=float(gyro[2])),
        )

    def read_rangefinder(self) -> RangefinderSample:
        """Read downward 1D rangefinder distance clamped to configured sensor bounds."""
        rf_cfg = self._config.sensors.rangefinder
        rf_addr = int(self._model.sensor_adr[self._rf_sensor_id])
        raw_dist = float(self._data.sensordata[rf_addr])

        if raw_dist < _MUJOCO_RANGEFINDER_NO_HIT:
            return RangefinderSample(distance_m=rf_cfg.max_range_m, valid=False)

        if self._config.mission.enable_sensor_noise:
            raw_dist += float(self._rng.normal(0.0, rf_cfg.noise_std_m))

        valid = rf_cfg.min_range_m <= raw_dist <= rf_cfg.max_range_m
        clamped = max(0.0, min(rf_cfg.max_range_m, raw_dist))
        return RangefinderSample(distance_m=clamped, valid=valid)

    def render_camera_rgb(self, camera_id: CameraId) -> tuple[bytes, int, int]:
        """Render an RGB24 frame from either the front or downward MuJoCo camera.

        Args:
            camera_id: Logical camera to render.

        Returns:
            Tuple of `(rgb_bytes, width_px, height_px)`.
        """
        if camera_id is CameraId.FRONT:
            spec = self._config.sensors.front_camera
            renderer = self._front_renderer
        else:
            spec = self._config.sensors.downward_camera
            renderer = self._downward_renderer

        renderer.update_scene(self._data, camera=spec.name)
        pixels = renderer.render()
        return (pixels.tobytes(), spec.width_px, spec.height_px)

    def close(self) -> None:
        """Release MuJoCo offscreen renderer contexts."""
        self._front_renderer.close()
        self._downward_renderer.close()
