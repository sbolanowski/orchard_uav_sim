"""Pure immutable domain value objects and coordinate-frame math utilities."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Final

from sim_core.domain.exceptions import DomainValidationError

_QUAT_GIMBAL_CLAMP: Final[float] = 1.0
_QUAT_TWO: Final[float] = 2.0
_EXPECTED_CORNER_COUNT: Final[int] = 4


def _assert_finite(value: float, name: str) -> None:
    """Ensure a numeric coordinate or measurement is finite.

    Args:
        value: Float value to check.
        name: Descriptive field name for error reporting.

    Raises:
        DomainValidationError: If the value is NaN or infinite.
    """
    if not math.isfinite(value):
        raise DomainValidationError(f"Field '{name}' must be finite, received {value}.")


@dataclass(frozen=True)
class Vector3:
    """Three-dimensional Cartesian vector in SI units.

    Attributes:
        x: X component (meters, m/s, m/s^2, or rad/s depending on context).
        y: Y component.
        z: Z component.
    """

    x: float
    y: float
    z: float

    def __post_init__(self) -> None:
        """Validate that all components are finite."""
        _assert_finite(self.x, "x")
        _assert_finite(self.y, "y")
        _assert_finite(self.z, "z")

    def norm(self) -> float:
        """Compute Euclidean magnitude of the vector.

        Returns:
            Non-negative Euclidean L2 norm.
        """
        return math.sqrt(self.x * self.x + self.y * self.y + self.z * self.z)

    def horizontal_norm(self) -> float:
        """Compute planar XY magnitude of the vector.

        Returns:
            Non-negative Euclidean norm in the horizontal XY plane.
        """
        return math.hypot(self.x, self.y)


@dataclass(frozen=True)
class EulerAngles:
    """Intrinsic ZYX (yaw-pitch-roll) orientation angles in radians.

    Attributes:
        roll: Rotation about body +X (Forward) axis in radians.
        pitch: Rotation about body +Y (Left) axis in radians.
        yaw: Rotation about world +Z (Up) axis in radians.
    """

    roll: float
    pitch: float
    yaw: float

    def __post_init__(self) -> None:
        """Validate that all angles are finite."""
        _assert_finite(self.roll, "roll")
        _assert_finite(self.pitch, "pitch")
        _assert_finite(self.yaw, "yaw")

    @classmethod
    def from_quaternion_wxyz(cls, w: float, x: float, y: float, z: float) -> EulerAngles:
        """Convert a unit quaternion `(w, x, y, z)` into intrinsic ZYX Euler angles.

        Args:
            w: Scalar quaternion component.
            x: X imaginary component.
            y: Y imaginary component.
            z: Z imaginary component.

        Returns:
            Equivalent `EulerAngles` in radians.

        Raises:
            DomainValidationError: If any quaternion component is non-finite or zero-norm.
        """
        for val, label in ((w, "w"), (x, "x"), (y, "y"), (z, "z")):
            _assert_finite(val, label)
        norm = math.sqrt(w * w + x * x + y * y + z * z)
        if norm == 0.0:
            raise DomainValidationError("Quaternion norm must be non-zero.")
        qw, qx, qy, qz = w / norm, x / norm, y / norm, z / norm

        sinr_cosp = _QUAT_TWO * (qw * qx + qy * qz)
        cosr_cosp = _QUAT_GIMBAL_CLAMP - _QUAT_TWO * (qx * qx + qy * qy)
        roll = math.atan2(sinr_cosp, cosr_cosp)

        sinp = _QUAT_TWO * (qw * qy - qz * qx)
        clamped_sinp = max(-_QUAT_GIMBAL_CLAMP, min(_QUAT_GIMBAL_CLAMP, sinp))
        pitch = math.asin(clamped_sinp)

        siny_cosp = _QUAT_TWO * (qw * qz + qx * qy)
        cosy_cosp = _QUAT_GIMBAL_CLAMP - _QUAT_TWO * (qy * qy + qz * qz)
        yaw = math.atan2(siny_cosp, cosy_cosp)

        return cls(roll=roll, pitch=pitch, yaw=yaw)


@dataclass(frozen=True)
class Pose3D:
    """Rigid-body 6-DoF pose in the World ENU frame.

    Attributes:
        position: World `(x, y, z)` position in meters.
        orientation: Intrinsic ZYX Euler orientation in radians.
        quaternion_wxyz: Singularity-free unit orientation quaternion `(w, x, y, z)`.
    """

    position: Vector3
    orientation: EulerAngles
    quaternion_wxyz: tuple[float, float, float, float] = (1.0, 0.0, 0.0, 0.0)


@dataclass(frozen=True)
class Twist3D:
    """Rigid-body 6-DoF velocity twist.

    Attributes:
        linear: World-frame linear velocity `(vx, vy, vz)` in m/s.
        angular: Body-frame angular velocity `(wx, wy, wz)` in rad/s.
    """

    linear: Vector3
    angular: Vector3


@dataclass(frozen=True)
class TeleopCommand:
    """Body-frame (`FLU`) manual velocity and yaw-rate setpoint.

    Attributes:
        vx_mps: Forward (`+X_B`) velocity setpoint in m/s.
        vy_mps: Left (`+Y_B`) velocity setpoint in m/s.
        vz_mps: Upward (`+Z_B`) velocity setpoint in m/s.
        yaw_rate_radps: Counter-clockwise yaw rate setpoint in rad/s.
    """

    vx_mps: float = 0.0
    vy_mps: float = 0.0
    vz_mps: float = 0.0
    yaw_rate_radps: float = 0.0

    def __post_init__(self) -> None:
        """Validate all command components are finite."""
        _assert_finite(self.vx_mps, "vx_mps")
        _assert_finite(self.vy_mps, "vy_mps")
        _assert_finite(self.vz_mps, "vz_mps")
        _assert_finite(self.yaw_rate_radps, "yaw_rate_radps")

    @classmethod
    def zero(cls) -> TeleopCommand:
        """Return a neutral hover/stop command with all zero setpoints."""
        return cls(vx_mps=0.0, vy_mps=0.0, vz_mps=0.0, yaw_rate_radps=0.0)

    def to_world_linear_velocity(self, yaw_rad: float) -> Vector3:
        """Rotate body-frame planar velocity `(vx, vy)` into World ENU using current yaw.

        Args:
            yaw_rad: Current UAV yaw heading in radians (world +Z axis).

        Returns:
            Desired world-frame linear velocity vector in m/s.
        """
        cos_yaw = math.cos(yaw_rad)
        sin_yaw = math.sin(yaw_rad)
        world_vx = self.vx_mps * cos_yaw - self.vy_mps * sin_yaw
        world_vy = self.vx_mps * sin_yaw + self.vy_mps * cos_yaw
        return Vector3(x=world_vx, y=world_vy, z=self.vz_mps)


@dataclass(frozen=True)
class SafetyStatus:
    """Safety envelope state evaluated on every control cycle.

    Attributes:
        estop_active: True when Emergency Stop is latched.
        geofence_clamped: True when the command was constrained by geofence bounds.
        deadman_expired: True when teleop input timed out and fell back to zero hover.
        budget_exhausted: True when simulated flight battery reached 0% (60 s budget depleted).
        motors_armed: True when propulsion motors are armed and permitted to spin/move.
        collision_active: True when the UAV collider is actively contacting a scene obstacle.
        collided_obstacle: Identifier of the contacted obstacle (e.g. `tree_01`), or None.
    """

    estop_active: bool
    geofence_clamped: bool
    deadman_expired: bool
    budget_exhausted: bool
    motors_armed: bool = False
    collision_active: bool = False
    collided_obstacle: str | None = None


@dataclass(frozen=True)
class ArUcoDetection:
    """Single ArUco marker detected in the downward camera image.

    Attributes:
        marker_id: Integer fiducial ID from the configured ArUco dictionary.
        center_px: `(u, v)` centroid coordinates in image pixels.
        corners_px: Four `(u, v)` pixel corner coordinates ordered clockwise.
    """

    marker_id: int
    center_px: tuple[float, float]
    corners_px: tuple[tuple[float, float], ...]

    def __post_init__(self) -> None:
        """Validate marker ID and corner geometry."""
        if self.marker_id < 0:
            raise DomainValidationError("marker_id must be non-negative.")
        if len(self.corners_px) != _EXPECTED_CORNER_COUNT:
            raise DomainValidationError(
                f"ArUcoDetection must contain exactly {_EXPECTED_CORNER_COUNT} corners."
            )
        _assert_finite(self.center_px[0], "center_px.u")
        _assert_finite(self.center_px[1], "center_px.v")
