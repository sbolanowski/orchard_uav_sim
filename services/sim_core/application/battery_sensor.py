"""Simulated onboard LiPo battery sensor modeling the 60-second flight autonomy budget."""

from __future__ import annotations

import math
from typing import Final

from sim_core.config.models import BatterySensorConfig, TeleopConfig
from sim_core.domain.entities import BatterySample
from sim_core.domain.value_objects import TeleopCommand

_PERCENT_SCALE: Final[float] = 100.0
_AIRBORNE_ALTITUDE_THRESHOLD_M: Final[float] = 0.18


class BatterySensorModel:
    """Deterministic battery discharge & voltage/current telemetry model.

    Charge ONLY drains while motors are armed (`motors_armed=True`). While disarmed,
    draw current drops to `0.0 A`, open-circuit voltage recovers, and `remaining_s`
    is preserved indefinitely.
    """

    def __init__(
        self,
        battery_config: BatterySensorConfig,
        teleop_config: TeleopConfig,
        autonomy_budget_s: float,
    ) -> None:
        """Initialize a fully charged battery sensor model.

        Args:
            battery_config: Electrical specs and warning thresholds from `sensors.yaml`.
            teleop_config: Max velocity bounds used to normalize aerodynamic load factor.
            autonomy_budget_s: Nominal full-charge autonomy duration in seconds (60.0 s).
        """
        self._cfg = battery_config
        self._teleop = teleop_config
        self._budget_s = autonomy_budget_s
        self._remaining_s: float = autonomy_budget_s
        self._last_sample: BatterySample = self._build_sample(
            motors_armed=False,
            airborne=False,
            load_ratio=0.0,
        )

    @property
    def is_depleted(self) -> bool:
        """Return True when the battery has reached 0% charge."""
        return self._remaining_s <= 0.0

    @property
    def remaining_s(self) -> float:
        """Return remaining autonomy budget in seconds."""
        return self._remaining_s

    def reset(self) -> BatterySample:
        """Recharge battery to 100% and return the disarmed open-circuit sample."""
        self._remaining_s = self._budget_s
        self._last_sample = self._build_sample(
            motors_armed=False,
            airborne=False,
            load_ratio=0.0,
        )
        return self._last_sample

    def step(
        self,
        dt_s: float,
        motors_armed: bool,
        altitude_m: float,
        command: TeleopCommand,
    ) -> BatterySample:
        """Advance battery discharge by `dt_s` if and only if motors are armed.

        Args:
            dt_s: Physics step duration in seconds.
            motors_armed: Whether propulsion motors are currently armed.
            altitude_m: Current World ENU altitude in meters.
            command: Effective body-frame velocity command.

        Returns:
            Updated immutable `BatterySample`.
        """
        if not motors_armed:
            self._last_sample = self._build_sample(
                motors_armed=False,
                airborne=False,
                load_ratio=0.0,
            )
            return self._last_sample

        if dt_s > 0.0 and self._remaining_s > 0.0:
            self._remaining_s = max(0.0, self._remaining_s - dt_s)

        airborne = altitude_m > _AIRBORNE_ALTITUDE_THRESHOLD_M or command.vz_mps > 0.0
        horiz_ratio = (
            math.hypot(command.vx_mps, command.vy_mps) / self._teleop.max_linear_vel_xy_mps
        )
        climb_ratio = max(0.0, command.vz_mps) / self._teleop.max_linear_vel_z_mps
        load_ratio = max(0.0, min(1.0, 0.5 * horiz_ratio + 0.5 * climb_ratio))

        self._last_sample = self._build_sample(
            motors_armed=self._remaining_s > 0.0,
            airborne=airborne,
            load_ratio=load_ratio,
        )
        return self._last_sample

    def read(self) -> BatterySample:
        """Return the most recent immutable `BatterySample`."""
        return self._last_sample

    def _build_sample(
        self,
        motors_armed: bool,
        airborne: bool,
        load_ratio: float,
    ) -> BatterySample:
        """Compute SOC %, realistic LiPo pack voltage (with sag), current draw, and flags."""
        soc_fraction = max(0.0, min(1.0, self._remaining_s / self._budget_s))
        soc_pct = soc_fraction * _PERCENT_SCALE

        if not motors_armed or self._remaining_s <= 0.0:
            current_a = 0.0
        elif airborne:
            current_a = self._cfg.hover_current_a + load_ratio * self._cfg.max_load_extra_current_a
        else:
            current_a = self._cfg.idle_armed_current_a

        # Piecewise LiPo discharge curve (steep initial drop, flat plateau, steep knee at end)
        open_circuit_v = (
            self._cfg.empty_voltage_v
            + (self._cfg.full_voltage_v - self._cfg.empty_voltage_v) * (soc_fraction**0.85)
        )
        max_current = self._cfg.hover_current_a + self._cfg.max_load_extra_current_a
        sag_v = self._cfg.load_voltage_sag_v * (current_a / max(1e-6, max_current))
        voltage_v = max(self._cfg.empty_voltage_v * 0.92, open_circuit_v - sag_v)

        return BatterySample(
            soc_pct=round(soc_pct, 2),
            voltage_v=round(voltage_v, 2),
            current_a=round(current_a, 2),
            remaining_s=round(self._remaining_s, 3),
            low_warning=soc_pct <= self._cfg.low_battery_pct,
            critical=soc_pct <= self._cfg.critical_battery_pct,
        )
