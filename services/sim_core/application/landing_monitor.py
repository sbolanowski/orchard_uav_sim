"""Application-layer touchdown detector and landing quality evaluator."""

from __future__ import annotations

import math
from typing import Final

from sim_core.config.models import LandingPadConfig, LandingQualityConfig
from sim_core.domain.entities import DroneState, LandingQuality
from sim_core.domain.enums import EventType

_METERS_TO_CM: Final[float] = 100.0
_DESCENT_DECAY_ALPHA: Final[float] = 0.2


class LandingQualityMonitor:
    """Evaluates touchdown impact velocity and radial landing error against the ArUco pad.

    Requires the UAV to climb above `airborne_altitude_m` before evaluating touchdown at or
    below `touchdown_altitude_m`, preventing false triggers during initial spawn or ground idle.
    """

    def __init__(
        self,
        landing_config: LandingQualityConfig,
        pad_config: LandingPadConfig,
    ) -> None:
        """Initialize the landing monitor with typed landing and pad configs.

        Args:
            landing_config: Airborne/touchdown altitude hysteresis and impact threshold.
            pad_config: Landing pad center coordinates and radial tolerance.
        """
        self._landing = landing_config
        self._pad = pad_config
        self._was_airborne: bool = False
        self._recent_descent_vz_mps: float = 0.0
        self._last_landing: LandingQuality | None = None

    @property
    def last_landing(self) -> LandingQuality | None:
        """Return the most recent landing quality assessment, or None if not yet landed."""
        return self._last_landing

    def reset(self) -> None:
        """Clear airborne latch and last landing summary on simulation reset."""
        self._was_airborne = False
        self._recent_descent_vz_mps = 0.0
        self._last_landing = None

    def update(self, state: DroneState) -> LandingQuality | None:
        """Observe one UAV kinematic state and emit a `LandingQuality` on touchdown.

        Args:
            state: Current UAV 6-DoF kinematic state.

        Returns:
            Newly emitted `LandingQuality` on the exact touchdown transition, otherwise None.
        """
        z_m = state.pose.position.z
        downward_speed = max(0.0, -state.twist.linear.z)

        if z_m >= self._landing.airborne_altitude_m:
            self._was_airborne = True

        if self._was_airborne:
            if downward_speed > self._recent_descent_vz_mps:
                self._recent_descent_vz_mps = downward_speed
            else:
                self._recent_descent_vz_mps += _DESCENT_DECAY_ALPHA * (
                    downward_speed - self._recent_descent_vz_mps
                )

            if z_m <= self._landing.touchdown_altitude_m:
                impact_vz = round(max(downward_speed, self._recent_descent_vz_mps), 3)
                pad_cx, pad_cy, _ = self._pad.center_m
                radial_error_m = math.hypot(
                    state.pose.position.x - pad_cx,
                    state.pose.position.y - pad_cy,
                )
                error_cm = round(radial_error_m * _METERS_TO_CM, 2)
                on_pad = radial_error_m <= self._pad.landing_tolerance_radius_m
                classification = (
                    EventType.SOFT_LANDING.value
                    if impact_vz <= self._landing.soft_landing_max_vz_mps
                    else EventType.HARD_LANDING.value
                )
                quality = LandingQuality(
                    classification=classification,
                    impact_vz_mps=impact_vz,
                    landing_error_cm=error_cm,
                    on_pad=on_pad,
                    sim_time_s=round(state.sim_time_s, 4),
                )
                self._was_airborne = False
                self._recent_descent_vz_mps = 0.0
                self._last_landing = quality
                return quality

        return None
