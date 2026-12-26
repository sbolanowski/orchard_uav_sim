"""Unit tests for pure domain entities, value objects, math, and layer isolation."""

from __future__ import annotations

import ast
import math
from pathlib import Path

import pytest

from sim_core.domain import (
    ArUcoDetection,
    CameraFrame,
    CameraId,
    DomainValidationError,
    DroneState,
    EulerAngles,
    Pose3D,
    RangefinderSample,
    TeleopCommand,
    Twist3D,
    Vector3,
)

FORBIDDEN_DOMAIN_IMPORTS = frozenset(
    {
        "mujoco",
        "cv2",
        "numpy",
        "fastapi",
        "pydantic",
        "pyarrow",
        "yaml",
        "mlflow",
        "uvicorn",
        "httpx",
        "PIL",
    }
)


def test_vector3_norms_and_finite_validation() -> None:
    """Vector3 computes accurate 3D and XY norms and rejects non-finite values."""
    vec = Vector3(x=3.0, y=4.0, z=12.0)
    assert vec.horizontal_norm() == pytest.approx(5.0)
    assert vec.norm() == pytest.approx(13.0)

    with pytest.raises(DomainValidationError):
        Vector3(x=float("nan"), y=0.0, z=0.0)


def test_euler_from_quaternion_identity_and_yaw_90_deg() -> None:
    """Quaternion conversion accurately recovers identity and +90 deg yaw."""
    identity = EulerAngles.from_quaternion_wxyz(1.0, 0.0, 0.0, 0.0)
    assert identity.roll == pytest.approx(0.0)
    assert identity.pitch == pytest.approx(0.0)
    assert identity.yaw == pytest.approx(0.0)

    half_angle = math.pi / 4.0
    yaw_90 = EulerAngles.from_quaternion_wxyz(
        w=math.cos(half_angle),
        x=0.0,
        y=0.0,
        z=math.sin(half_angle),
    )
    assert yaw_90.roll == pytest.approx(0.0, abs=1e-6)
    assert yaw_90.pitch == pytest.approx(0.0, abs=1e-6)
    assert yaw_90.yaw == pytest.approx(math.pi / 2.0, abs=1e-6)


def test_euler_from_zero_quaternion_raises_validation_error() -> None:
    """Zero-norm quaternion is rejected with DomainValidationError."""
    with pytest.raises(DomainValidationError, match="non-zero"):
        EulerAngles.from_quaternion_wxyz(0.0, 0.0, 0.0, 0.0)


def test_teleop_body_to_world_rotation() -> None:
    """Body forward velocity rotates into World +Y when yaw is +90 degrees."""
    cmd = TeleopCommand(vx_mps=2.0, vy_mps=0.0, vz_mps=0.5, yaw_rate_radps=0.0)
    world_vel = cmd.to_world_linear_velocity(yaw_rad=math.pi / 2.0)

    assert world_vel.x == pytest.approx(0.0, abs=1e-6)
    assert world_vel.y == pytest.approx(2.0, abs=1e-6)
    assert world_vel.z == pytest.approx(0.5, abs=1e-6)


def test_aruco_detection_requires_four_corners() -> None:
    """ArUcoDetection rejects invalid marker IDs or incomplete corner lists."""
    valid = ArUcoDetection(
        marker_id=2,
        center_px=(100.0, 120.0),
        corners_px=((90.0, 110.0), (110.0, 110.0), (110.0, 130.0), (90.0, 130.0)),
    )
    assert valid.marker_id == 2

    with pytest.raises(DomainValidationError):
        ArUcoDetection(
            marker_id=-1,
            center_px=(0.0, 0.0),
            corners_px=((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)),
        )

    with pytest.raises(DomainValidationError, match="4 corners"):
        ArUcoDetection(
            marker_id=0,
            center_px=(0.0, 0.0),
            corners_px=((0.0, 0.0), (1.0, 0.0)),
        )


def test_entity_invariants_reject_invalid_values() -> None:
    """Domain entities enforce non-negative timestamps, ranges, and image dimensions."""
    pose = Pose3D(position=Vector3(0.0, 0.0, 1.0), orientation=EulerAngles(0.0, 0.0, 0.0))
    twist = Twist3D(linear=Vector3(0.0, 0.0, 0.0), angular=Vector3(0.0, 0.0, 0.0))

    with pytest.raises(DomainValidationError):
        DroneState(sim_time_s=-0.1, pose=pose, twist=twist)

    with pytest.raises(DomainValidationError):
        RangefinderSample(distance_m=-1.0, valid=False)

    with pytest.raises(DomainValidationError):
        CameraFrame(
            camera_id=CameraId.FRONT,
            width_px=0,
            height_px=240,
            jpeg_bytes=b"",
            sim_time_s=0.0,
        )


def test_domain_layer_has_zero_forbidden_external_imports() -> None:
    """Enforce Clean Architecture: domain modules import only Python stdlib and domain."""
    domain_dir = Path(__file__).resolve().parents[2] / "services" / "sim_core" / "domain"
    for py_file in domain_dir.glob("*.py"):
        tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    root_pkg = alias.name.split(".")[0]
                    assert root_pkg not in FORBIDDEN_DOMAIN_IMPORTS, (
                        f"Forbidden import '{alias.name}' in {py_file.name}"
                    )
            elif isinstance(node, ast.ImportFrom) and node.module:
                root_pkg = node.module.split(".")[0]
                assert root_pkg not in FORBIDDEN_DOMAIN_IMPORTS, (
                    f"Forbidden import '{node.module}' in {py_file.name}"
                )
                assert not node.module.startswith("sim_core.infrastructure"), (
                    f"Domain must not depend on infrastructure ({py_file.name})"
                )
                assert not node.module.startswith("sim_core.application"), (
                    f"Domain must not depend on application ({py_file.name})"
                )
