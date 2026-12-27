"""MuJoCo physics simulation and thread-safe decoupled headless camera rendering adapter."""

from __future__ import annotations

import math
import threading
from pathlib import Path
from typing import Final

import mujoco
import numpy as np

from sim_core.config.constants import GENERATED_SUBDIR, PAD_TEXTURE_FILENAME
from sim_core.config.models import AppConfig
from sim_core.domain.entities import DroneState, ImuSample, RangefinderSample
from sim_core.domain.enums import AcrobaticTrick, CameraId
from sim_core.domain.value_objects import EulerAngles, Pose3D, TeleopCommand, Twist3D, Vector3
from sim_core.infrastructure.mujoco.world_builder import build_phase0_mjcf_xml
from sim_core.infrastructure.vision.aruco_pad import generate_aruco_pad_texture

_DRONE_BODY_NAME: Final[str] = "drone"
_DRONE_COLLIDER_GEOM_NAME: Final[str] = "drone_collider"
_COLLIDER_SUFFIX: Final[str] = "_collider"
_IMU_ACCEL_SENSOR_NAME: Final[str] = "imu_accel"
_IMU_GYRO_SENSOR_NAME: Final[str] = "imu_gyro"
_MUJOCO_RANGEFINDER_NO_HIT: Final[float] = 0.0
_WRENCH_DOF_COUNT: Final[int] = 6
_MAX_THRUST_TO_WEIGHT_RATIO: Final[float] = 2.2
_MIN_VERTICAL_ACCEL_REF_MPS2: Final[float] = 2.5
_MIN_COS_TILT_COMPENSATION: Final[float] = 0.55


class MuJoCoPhysicsEngine:
    """MuJoCo implementation of `PhysicsEnginePort` supporting concurrent physics and rendering.

    Physics stepping operates on `self._data` guarded briefly only when copying `qpos`/`qvel`
    into a dedicated `self._render_data` instance. Offscreen renderers are initialized lazily
    on the calling render thread to preserve strict OpenGL/OSMesa thread affinity.
    """

    def __init__(self, config: AppConfig, artifacts_dir: Path) -> None:
        """Compile the procedural MuJoCo world and initialize simulation data buffers.

        Args:
            config: Validated application configuration bundle.
            artifacts_dir: Base artifacts directory used to store generated pad textures.
        """
        self._config = config
        self._artifacts_dir = artifacts_dir
        self._rng = np.random.default_rng(config.mission.default_seed)
        self._state_lock = threading.Lock()
        self._render_lock = threading.Lock()

        texture_path = artifacts_dir / GENERATED_SUBDIR / PAD_TEXTURE_FILENAME
        generate_aruco_pad_texture(
            pad_config=config.world.landing_pad,
            aruco_config=config.sensors.aruco,
            output_path=texture_path,
        )

        xml_content = build_phase0_mjcf_xml(config=config, pad_texture_path=texture_path)
        self._model = mujoco.MjModel.from_xml_string(xml_content)
        self._data = mujoco.MjData(self._model)
        self._render_data = mujoco.MjData(self._model)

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
        self._drone_collider_geom_id = int(
            mujoco.mj_name2id(
                self._model,
                mujoco.mjtObj.mjOBJ_GEOM,
                _DRONE_COLLIDER_GEOM_NAME,
            )
        )
        self._obstacle_geom_map: dict[int, str] = {}
        for geom_id in range(self._model.ngeom):
            geom_name = mujoco.mj_id2name(self._model, mujoco.mjtObj.mjOBJ_GEOM, geom_id)
            if (
                geom_name
                and geom_name != _DRONE_COLLIDER_GEOM_NAME
                and geom_name.endswith(_COLLIDER_SUFFIX)
            ):
                self._obstacle_geom_map[geom_id] = geom_name[: -len(_COLLIDER_SUFFIX)]

        self._front_renderer: mujoco.Renderer | None = None
        self._downward_renderer: mujoco.Renderer | None = None
        self._filtered_thrust_n: float = 0.0
        self._active_trick: AcrobaticTrick | None = None
        self._trick_phase: str = "POP"
        self._trick_phase_elapsed_s: float = 0.0
        self._trick_accumulated_rad: float = 0.0

        self.reset(config.mission.default_seed)

    def reset(self, seed: int) -> DroneState:
        """Reset MuJoCo state to the initial spawn pose with a fresh deterministic RNG seed.

        Args:
            seed: Deterministic integer seed.

        Returns:
            Initial `DroneState` after forward kinematics update.
        """
        with self._state_lock:
            self._rng = np.random.default_rng(seed)
            self._filtered_thrust_n = 0.0
            self._active_trick = None
            self._trick_phase = "POP"
            self._trick_phase_elapsed_s = 0.0
            self._trick_accumulated_rad = 0.0
            mujoco.mj_resetData(self._model, self._data)
            self._data.xfrc_applied[:] = 0.0
            mujoco.mj_forward(self._model, self._data)
            return self._read_drone_state_unlocked()

    def step(self, command: TeleopCommand, estop_active: bool) -> DroneState:
        """Advance MuJoCo physics by one fixed timestep applying stabilized control wrenches.

        Args:
            command: Safe body-frame velocity/yaw-rate setpoint.
            estop_active: When True, cuts propulsion wrenches to zero immediately.

        Returns:
            Updated `DroneState`.
        """
        with self._state_lock:
            if estop_active:
                self._filtered_thrust_n = 0.0
                self._active_trick = None
                self._data.xfrc_applied[self._drone_body_id] = np.zeros(
                    _WRENCH_DOF_COUNT, dtype=np.float64
                )
            elif self._active_trick is not None:
                wrench = self._compute_acro_wrench_unlocked()
                self._data.xfrc_applied[self._drone_body_id] = wrench
            else:
                wrench = self._compute_stabilized_wrench_unlocked(command)
                self._data.xfrc_applied[self._drone_body_id] = wrench

            mujoco.mj_step(self._model, self._data)
            return self._read_drone_state_unlocked()

    def trigger_trick(self, trick: AcrobaticTrick) -> bool:
        """Start a 3-phase acrobatic 360-degree maneuver if none is currently running."""
        with self._state_lock:
            if self._active_trick is not None:
                return False
            self._active_trick = trick
            self._trick_phase = "POP"
            self._trick_phase_elapsed_s = 0.0
            self._trick_accumulated_rad = 0.0
            return True

    def read_active_trick(self) -> AcrobaticTrick | None:
        """Return the currently executing acrobatic trick, or None."""
        with self._state_lock:
            return self._active_trick

    def _compute_acro_wrench_unlocked(self) -> np.ndarray:
        """Execute 3-phase (POP -> FLIP -> RECOVER) rigid-body 360-degree acrobatic maneuver."""
        assert self._active_trick is not None
        acro = self._config.simulation.acrobatics
        drone_cfg = self._config.simulation.drone
        dt = self._config.simulation.timing.physics_dt_s
        weight_n = drone_cfg.mass_kg * drone_cfg.gravity_mps2

        state = self._read_drone_state_unlocked()
        vel_w = state.twist.linear
        ang_b = state.twist.angular
        rot_mat = self._data.xmat[self._drone_body_id].reshape(3, 3)
        body_z_world = rot_mat[:, 2]

        if self._trick_phase == "POP":
            # Phase 1: Vertical punch while level to gain altitude clearance before inverting
            thrust_n = acro.pop_thrust_ratio * weight_n
            self._filtered_thrust_n = thrust_n
            fx_w = thrust_n * float(body_z_world[0]) - drone_cfg.linear_damping * vel_w.x
            fy_w = thrust_n * float(body_z_world[1]) - drone_cfg.linear_damping * vel_w.y
            fz_w = thrust_n * float(body_z_world[2]) - drone_cfg.linear_damping * vel_w.z

            tau_roll_b = (
                -drone_cfg.attitude_kp_rp * state.pose.orientation.roll
                - drone_cfg.attitude_kd_rp * ang_b.x
            )
            tau_pitch_b = (
                -drone_cfg.attitude_kp_rp * state.pose.orientation.pitch
                - drone_cfg.attitude_kd_rp * ang_b.y
            )
            tau_yaw_b = -drone_cfg.angular_damping * ang_b.z
            tau_w = rot_mat @ np.array([tau_roll_b, tau_pitch_b, tau_yaw_b], dtype=np.float64)

            self._trick_phase_elapsed_s += dt
            if self._trick_phase_elapsed_s >= acro.pop_duration_s:
                self._trick_phase = "FLIP"
                self._trick_phase_elapsed_s = 0.0
                self._trick_accumulated_rad = 0.0

            return np.array(
                [fx_w, fy_w, fz_w, float(tau_w[0]), float(tau_w[1]), float(tau_w[2])],
                dtype=np.float64,
            )

        if self._trick_phase == "FLIP":
            # Phase 2: Singularity-free body angular-rate torque around the trick axis
            if self._active_trick is AcrobaticTrick.BACKFLIP:
                tau_roll_b = -acro.stabilize_kd * ang_b.x
                tau_pitch_b = acro.rate_kp * (-acro.flip_rate_radps - ang_b.y)
                tau_yaw_b = -acro.stabilize_kd * ang_b.z
                self._trick_accumulated_rad += max(0.0, -ang_b.y) * dt
            elif self._active_trick is AcrobaticTrick.ROLL_CCW:
                tau_roll_b = acro.rate_kp * (-acro.flip_rate_radps - ang_b.x)
                tau_pitch_b = -acro.stabilize_kd * ang_b.y
                tau_yaw_b = -acro.stabilize_kd * ang_b.z
                self._trick_accumulated_rad += max(0.0, -ang_b.x) * dt
            else:
                tau_roll_b = acro.rate_kp * (acro.flip_rate_radps - ang_b.x)
                tau_pitch_b = -acro.stabilize_kd * ang_b.y
                tau_yaw_b = -acro.stabilize_kd * ang_b.z
                self._trick_accumulated_rad += max(0.0, ang_b.x) * dt

            thrust_n = acro.flip_thrust_ratio * weight_n
            self._filtered_thrust_n = thrust_n
            fx_w = thrust_n * float(body_z_world[0]) - drone_cfg.linear_damping * vel_w.x
            fy_w = thrust_n * float(body_z_world[1]) - drone_cfg.linear_damping * vel_w.y
            fz_w = thrust_n * float(body_z_world[2]) - drone_cfg.linear_damping * vel_w.z
            tau_w = rot_mat @ np.array([tau_roll_b, tau_pitch_b, tau_yaw_b], dtype=np.float64)

            self._trick_phase_elapsed_s += dt
            if (
                self._trick_accumulated_rad >= acro.flip_target_rad
                or self._trick_phase_elapsed_s >= acro.max_flip_duration_s
            ):
                self._trick_phase = "RECOVER"
                self._trick_phase_elapsed_s = 0.0
                self._filtered_thrust_n = weight_n

            return np.array(
                [fx_w, fy_w, fz_w, float(tau_w[0]), float(tau_w[1]), float(tau_w[2])],
                dtype=np.float64,
            )

        # Phase 3: Upright leveling & vertical catch recovery
        self._trick_phase_elapsed_s += dt
        wrench = self._compute_stabilized_wrench_unlocked(
            TeleopCommand(vz_mps=acro.recover_vz_mps)
        )
        if self._trick_phase_elapsed_s >= acro.recover_duration_s:
            self._active_trick = None
            self._trick_phase = "POP"
            self._trick_phase_elapsed_s = 0.0
            self._trick_accumulated_rad = 0.0
        return wrench

    def _compute_stabilized_wrench_unlocked(self, command: TeleopCommand) -> np.ndarray:
        """Compute underactuated quadrotor body-axis thrust and attitude torques with inertia.

        Horizontal motion is physically coupled through body pitch/roll attitude: the attitude
        controller tilts the quadrotor, and collective thrust acts strictly along the tilted
        body `+Z` axis with first-order motor spool lag (`thrust_tau_s`) and aerodynamic drag.
        """
        drone_cfg = self._config.simulation.drone
        dt = self._config.simulation.timing.physics_dt_s
        state = self._read_drone_state_unlocked()
        yaw = state.pose.orientation.yaw
        roll = state.pose.orientation.roll
        pitch = state.pose.orientation.pitch

        desired_vel_w = command.to_world_linear_velocity(yaw_rad=yaw)
        vel_w = state.twist.linear
        ang_b = state.twist.angular

        # Outer velocity loop: smooth desired world acceleration (allows natural glide & flare)
        ax_des = drone_cfg.velocity_kp_xy * (desired_vel_w.x - vel_w.x)
        ay_des = drone_cfg.velocity_kp_xy * (desired_vel_w.y - vel_w.y)
        az_des = drone_cfg.gravity_mps2 + drone_cfg.velocity_kp_z * (desired_vel_w.z - vel_w.z)

        az_ref = max(_MIN_VERTICAL_ACCEL_REF_MPS2, az_des)
        max_horiz_accel = az_ref * math.tan(drone_cfg.max_tilt_rad)
        horiz_norm = math.hypot(ax_des, ay_des)
        if horiz_norm > max_horiz_accel and horiz_norm > 0.0:
            scale = max_horiz_accel / horiz_norm
            ax_des *= scale
            ay_des *= scale

        # Desired body tilt from horizontal acceleration rotated into yaw-aligned body frame
        cos_yaw = math.cos(yaw)
        sin_yaw = math.sin(yaw)
        ax_b = ax_des * cos_yaw + ay_des * sin_yaw
        ay_b = -ax_des * sin_yaw + ay_des * cos_yaw

        desired_pitch = max(
            -drone_cfg.max_tilt_rad,
            min(drone_cfg.max_tilt_rad, math.atan2(ax_b, az_ref)),
        )
        desired_roll = max(
            -drone_cfg.max_tilt_rad,
            min(drone_cfg.max_tilt_rad, math.atan2(-ay_b, az_ref)),
        )

        # Collective thrust magnitude with first-order ESC/motor spool inertia lag
        rot_mat = self._data.xmat[self._drone_body_id].reshape(3, 3)
        body_z_world = rot_mat[:, 2]
        cos_tilt = max(_MIN_COS_TILT_COMPENSATION, float(body_z_world[2]))
        target_thrust_n = max(0.0, drone_cfg.mass_kg * max(0.0, az_des) / cos_tilt)
        max_thrust_n = _MAX_THRUST_TO_WEIGHT_RATIO * drone_cfg.mass_kg * drone_cfg.gravity_mps2
        target_thrust_n = min(max_thrust_n, target_thrust_n)

        alpha = min(1.0, dt / drone_cfg.thrust_tau_s)
        self._filtered_thrust_n += alpha * (target_thrust_n - self._filtered_thrust_n)

        # True underactuated thrust vector along body +Z axis + aerodynamic air drag
        fx_w = self._filtered_thrust_n * float(body_z_world[0]) - (
            drone_cfg.linear_damping * vel_w.x
        )
        fy_w = self._filtered_thrust_n * float(body_z_world[1]) - (
            drone_cfg.linear_damping * vel_w.y
        )
        fz_w = self._filtered_thrust_n * float(body_z_world[2]) - (
            drone_cfg.linear_damping * vel_w.z
        )

        # Inner attitude PD controller driving physical rotational inertia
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

        tau_w = rot_mat @ np.array([tau_roll_b, tau_pitch_b, tau_yaw_b], dtype=np.float64)

        return np.array(
            [fx_w, fy_w, fz_w, float(tau_w[0]), float(tau_w[1]), float(tau_w[2])],
            dtype=np.float64,
        )

    def _read_drone_state_unlocked(self) -> DroneState:
        """Read current 6-DoF pose and twist directly from MuJoCo `qpos`/`qvel`."""
        qpos = self._data.qpos
        qvel = self._data.qvel
        qw = float(qpos[3])
        qx = float(qpos[4])
        qy = float(qpos[5])
        qz = float(qpos[6])
        q_norm = math.sqrt(qw * qw + qx * qx + qy * qy + qz * qz) or 1.0
        pose = Pose3D(
            position=Vector3(x=float(qpos[0]), y=float(qpos[1]), z=float(qpos[2])),
            orientation=EulerAngles.from_quaternion_wxyz(w=qw, x=qx, y=qy, z=qz),
            quaternion_wxyz=(qw / q_norm, qx / q_norm, qy / q_norm, qz / q_norm),
        )
        twist = Twist3D(
            linear=Vector3(x=float(qvel[0]), y=float(qvel[1]), z=float(qvel[2])),
            angular=Vector3(x=float(qvel[3]), y=float(qvel[4]), z=float(qvel[5])),
        )
        return DroneState(sim_time_s=float(self._data.time), pose=pose, twist=twist)

    def read_drone_state(self) -> DroneState:
        """Thread-safely read current kinematic `DroneState`."""
        with self._state_lock:
            return self._read_drone_state_unlocked()

    def read_imu(self) -> ImuSample:
        """Read simulated accelerometer and gyroscope data from MuJoCo sensors."""
        with self._state_lock:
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
        with self._state_lock:
            rf_addr = int(self._model.sensor_adr[self._rf_sensor_id])
            raw_dist = float(self._data.sensordata[rf_addr])
            noise = (
                float(self._rng.normal(0.0, rf_cfg.noise_std_m))
                if self._config.mission.enable_sensor_noise
                else 0.0
            )

        if raw_dist < _MUJOCO_RANGEFINDER_NO_HIT:
            return RangefinderSample(distance_m=rf_cfg.max_range_m, valid=False)

        raw_dist += noise
        valid = rf_cfg.min_range_m <= raw_dist <= rf_cfg.max_range_m
        clamped = max(0.0, min(rf_cfg.max_range_m, raw_dist))
        return RangefinderSample(distance_m=clamped, valid=valid)

    def read_obstacle_collision(self) -> str | None:
        """Inspect active MuJoCo contacts and return collided obstacle ID, if any."""
        if self._drone_collider_geom_id < 0 or not self._obstacle_geom_map:
            return None
        with self._state_lock:
            for idx in range(int(self._data.ncon)):
                contact = self._data.contact[idx]
                g1 = int(contact.geom1)
                g2 = int(contact.geom2)
                if g1 == self._drone_collider_geom_id and g2 in self._obstacle_geom_map:
                    return self._obstacle_geom_map[g2]
                if g2 == self._drone_collider_geom_id and g1 in self._obstacle_geom_map:
                    return self._obstacle_geom_map[g1]
        return None

    def _ensure_renderers_unlocked(self) -> None:
        """Lazily construct low-overhead offscreen renderers (no reflections/shadows/haze)."""
        if self._front_renderer is None:
            self._front_renderer = mujoco.Renderer(
                self._model,
                height=self._config.sensors.front_camera.height_px,
                width=self._config.sensors.front_camera.width_px,
            )
            self._disable_expensive_render_flags(self._front_renderer)
        if self._downward_renderer is None:
            self._downward_renderer = mujoco.Renderer(
                self._model,
                height=self._config.sensors.downward_camera.height_px,
                width=self._config.sensors.downward_camera.width_px,
            )
            self._disable_expensive_render_flags(self._downward_renderer)

    @staticmethod
    def _disable_expensive_render_flags(renderer: mujoco.Renderer) -> None:
        """Disable reflections, shadows, and haze in the MuJoCo scene to reduce CPU usage."""
        flags = renderer.scene.flags
        flags[mujoco.mjtRndFlag.mjRND_SHADOW] = 0
        flags[mujoco.mjtRndFlag.mjRND_REFLECTION] = 0
        flags[mujoco.mjtRndFlag.mjRND_HAZE] = 0

    def render_camera_rgb(self, camera_id: CameraId) -> tuple[bytes, int, int]:
        """Render an RGB24 frame using a synchronized `MjData` copy without blocking physics.

        Args:
            camera_id: Logical camera to render.

        Returns:
            Tuple of `(rgb_bytes, width_px, height_px)`.
        """
        with self._render_lock:
            self._ensure_renderers_unlocked()
            with self._state_lock:
                self._render_data.qpos[:] = self._data.qpos
                self._render_data.qvel[:] = self._data.qvel
                self._render_data.time = self._data.time

            mujoco.mj_forward(self._model, self._render_data)

            if camera_id is CameraId.FRONT:
                spec = self._config.sensors.front_camera
                renderer = self._front_renderer
            else:
                spec = self._config.sensors.downward_camera
                renderer = self._downward_renderer

            assert renderer is not None
            renderer.update_scene(self._render_data, camera=spec.name)
            pixels = renderer.render()
            return (pixels.tobytes(), spec.width_px, spec.height_px)

    def close(self) -> None:
        """Release MuJoCo offscreen renderer contexts safely."""
        with self._render_lock:
            if self._front_renderer is not None:
                self._front_renderer.close()
                self._front_renderer = None
            if self._downward_renderer is not None:
                self._downward_renderer.close()
                self._downward_renderer = None
