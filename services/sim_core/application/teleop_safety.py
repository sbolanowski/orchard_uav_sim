"""Application-layer safety controller enforcing teleop saturation, dead-man, and geofence."""

from __future__ import annotations

import math

from sim_core.config.models import GeofenceConfig, TeleopConfig, TimingConfig
from sim_core.domain.entities import DroneState
from sim_core.domain.enums import FlightMode
from sim_core.domain.value_objects import SafetyStatus, TeleopCommand


def _clamp(value: float, low: float, high: float) -> float:
    """Clamp a float into the closed interval `[low, high]`."""
    return max(low, min(high, value))


class TeleopSafetyController:
    """Evaluates and clamps manual teleop commands against all flight safety rules."""

    def __init__(
        self,
        teleop_config: TeleopConfig,
        geofence_config: GeofenceConfig,
        timing_config: TimingConfig,
    ) -> None:
        """Initialize the safety controller with typed configuration limits.

        Args:
            teleop_config: Velocity and yaw-rate saturation bounds.
            geofence_config: World-frame geofence boundaries and soft margin.
            timing_config: Autonomy budget and teleop dead-man timeout settings.
        """
        self._teleop = teleop_config
        self._geofence = geofence_config
        self._timing = timing_config

    def evaluate(
        self,
        requested: TeleopCommand,
        state: DroneState,
        now_monotonic_s: float,
        last_command_monotonic_s: float,
        estop_active: bool,
        flight_time_s: float | None = None,
        motors_armed: bool = True,
        collided_obstacle: str | None = None,
    ) -> tuple[TeleopCommand, SafetyStatus, FlightMode]:
        """Compute the safe body-frame command, safety status flags, and active flight mode.

        Args:
            requested: Latest operator body-frame (`FLU`) teleop setpoint.
            state: Current UAV kinematic state.
            now_monotonic_s: Current monotonic clock timestamp in seconds.
            last_command_monotonic_s: Monotonic timestamp when `requested` was received.
            estop_active: Whether Emergency Stop is currently latched.
            flight_time_s: Active battery/flight duration elapsed since arming in seconds.
                Defaults to `state.sim_time_s` when omitted.
            motors_armed: Whether propulsion motors are armed. When False, movement is locked.

        Returns:
            Tuple of `(safe_command, safety_status, flight_mode)`.
        """
        effective_flight_s = state.sim_time_s if flight_time_s is None else flight_time_s
        budget_exhausted = effective_flight_s >= self._timing.autonomy_budget_s

        collision_active = collided_obstacle is not None

        if estop_active:
            return (
                TeleopCommand.zero(),
                SafetyStatus(
                    estop_active=True,
                    geofence_clamped=False,
                    deadman_expired=False,
                    budget_exhausted=budget_exhausted,
                    motors_armed=False,
                    collision_active=collision_active,
                    collided_obstacle=collided_obstacle,
                ),
                FlightMode.ESTOP,
            )

        if not motors_armed:
            return (
                TeleopCommand.zero(),
                SafetyStatus(
                    estop_active=False,
                    geofence_clamped=False,
                    deadman_expired=False,
                    budget_exhausted=budget_exhausted,
                    motors_armed=False,
                    collision_active=collision_active,
                    collided_obstacle=collided_obstacle,
                ),
                FlightMode.DISARMED,
            )

        elapsed_since_cmd = now_monotonic_s - last_command_monotonic_s
        deadman_expired = elapsed_since_cmd > self._timing.teleop_deadman_timeout_s

        if deadman_expired:
            base_cmd = TeleopCommand.zero()
        else:
            base_cmd = TeleopCommand(
                vx_mps=_clamp(
                    requested.vx_mps,
                    -self._teleop.max_linear_vel_xy_mps,
                    self._teleop.max_linear_vel_xy_mps,
                ),
                vy_mps=_clamp(
                    requested.vy_mps,
                    -self._teleop.max_linear_vel_xy_mps,
                    self._teleop.max_linear_vel_xy_mps,
                ),
                vz_mps=_clamp(
                    requested.vz_mps,
                    -self._teleop.max_linear_vel_z_mps,
                    self._teleop.max_linear_vel_z_mps,
                ),
                yaw_rate_radps=_clamp(
                    requested.yaw_rate_radps,
                    -self._teleop.max_yaw_rate_radps,
                    self._teleop.max_yaw_rate_radps,
                ),
            )

        if budget_exhausted and base_cmd.vz_mps > 0.0:
            base_cmd = TeleopCommand(
                vx_mps=base_cmd.vx_mps,
                vy_mps=base_cmd.vy_mps,
                vz_mps=0.0,
                yaw_rate_radps=base_cmd.yaw_rate_radps,
            )

        safe_cmd, geofence_clamped = self._apply_geofence(base_cmd, state)
        has_active_motion = (
            abs(safe_cmd.vx_mps) > 0.0
            or abs(safe_cmd.vy_mps) > 0.0
            or abs(safe_cmd.vz_mps) > 0.0
            or abs(safe_cmd.yaw_rate_radps) > 0.0
        )
        mode = FlightMode.TELEOP if (not deadman_expired and has_active_motion) else FlightMode.IDLE
        if state.pose.position.z > self._geofence.min_z_m * 3.0 and not estop_active:
            mode = FlightMode.TELEOP

        status = SafetyStatus(
            estop_active=False,
            geofence_clamped=geofence_clamped,
            deadman_expired=deadman_expired,
            budget_exhausted=budget_exhausted,
            motors_armed=True,
            collision_active=collision_active,
            collided_obstacle=collided_obstacle,
        )
        return (safe_cmd, status, mode)

    def _apply_geofence(
        self, command: TeleopCommand, state: DroneState
    ) -> tuple[TeleopCommand, bool]:
        """Prevent outward world-frame velocity when approaching geofence boundaries."""
        gf = self._geofence
        margin = gf.soft_margin_m
        pos = state.pose.position
        yaw = state.pose.orientation.yaw

        world_vel = command.to_world_linear_velocity(yaw_rad=yaw)
        wx, wy, wz = world_vel.x, world_vel.y, world_vel.z
        clamped = False

        if (pos.x >= gf.max_x_m - margin and wx > 0.0) or (
            pos.x <= gf.min_x_m + margin and wx < 0.0
        ):
            wx = 0.0
            clamped = True

        if (pos.y >= gf.max_y_m - margin and wy > 0.0) or (
            pos.y <= gf.min_y_m + margin and wy < 0.0
        ):
            wy = 0.0
            clamped = True

        if (pos.z >= gf.max_z_m - margin and wz > 0.0) or (pos.z <= gf.min_z_m and wz < 0.0):
            wz = 0.0
            clamped = True

        if not clamped:
            return (command, False)

        # Rotate clamped world velocity back into body FLU frame
        cos_yaw = math.cos(yaw)
        sin_yaw = math.sin(yaw)
        body_vx = wx * cos_yaw + wy * sin_yaw
        body_vy = -wx * sin_yaw + wy * cos_yaw

        return (
            TeleopCommand(
                vx_mps=body_vx,
                vy_mps=body_vy,
                vz_mps=wz,
                yaw_rate_radps=command.yaw_rate_radps,
            ),
            True,
        )
