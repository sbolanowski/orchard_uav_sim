"""Strict bidirectional contract verification between Pydantic v2 schemas and TypeScript types."""

from __future__ import annotations

import re
from pathlib import Path

from pydantic import BaseModel

from api.schemas import (
    ArUcoMarkerSchema,
    AuditEventSchema,
    BatterySchema,
    CameraBundleSchema,
    CameraFrameSchema,
    EpisodeDetailResponse,
    EpisodeSummarySchema,
    HealthResponse,
    ImuSchema,
    LandingQualitySchema,
    PerformanceSchema,
    PoseSchema,
    RangefinderSchema,
    SafetySchema,
    TelemetryFrameSchema,
    TeleopRequest,
    VelocitySchema,
)
from sim_core.domain import (
    BatterySample,
    DroneState,
    EulerAngles,
    FlightMode,
    ImuSample,
    LandingQuality,
    PerformanceMetrics,
    Pose3D,
    RangefinderSample,
    SafetyStatus,
    TelemetrySnapshot,
    TeleopCommand,
    Twist3D,
    Vector3,
)
from sim_core.interfaces.serialization import serialize_telemetry

_INTERFACE_HEADER_RE = re.compile(r"export\s+interface\s+(\w+)\s*\{")
_FIELD_LINE_RE = re.compile(r"^\s*([A-Za-z_][A-Za-z0-9_]*)\??\s*:")

# Explicit 1-to-1 registry pairing every backend Pydantic contract to its frontend TS interface
_CONTRACT_PAIRS: tuple[tuple[type[BaseModel], str], ...] = (
    (HealthResponse, "HealthResponse"),
    (TeleopRequest, "TeleopCommandPayload"),
    (PoseSchema, "Pose3D"),
    (VelocitySchema, "Velocity3D"),
    (ImuSchema, "ImuData"),
    (RangefinderSchema, "RangefinderData"),
    (SafetySchema, "SafetyFlags"),
    (BatterySchema, "BatteryData"),
    (LandingQualitySchema, "LandingQualityData"),
    (PerformanceSchema, "PerformanceData"),
    (ArUcoMarkerSchema, "ArUcoMarkerSummary"),
    (TelemetryFrameSchema, "TelemetryFrame"),
    (CameraFrameSchema, "CameraFramePayload"),
    (CameraBundleSchema, "CameraBundle"),
    (EpisodeSummarySchema, "EpisodeSummary"),
    (AuditEventSchema, "AuditEvent"),
    (EpisodeDetailResponse, "EpisodeDetail"),
)


def _parse_ts_interface_fields(ts_source: str) -> dict[str, set[str]]:
    """Extract top-level field names for every exported TypeScript interface.

    Args:
        ts_source: Raw TypeScript source code from `contracts.ts`.

    Returns:
        Mapping from interface name to the set of its top-level declared field names.
    """
    interfaces: dict[str, set[str]] = {}
    lines = ts_source.splitlines()
    idx = 0
    while idx < len(lines):
        header_match = _INTERFACE_HEADER_RE.search(lines[idx])
        if not header_match:
            idx += 1
            continue
        iface_name = header_match.group(1)
        depth = lines[idx].count("{") - lines[idx].count("}")
        fields: set[str] = set()
        idx += 1
        while idx < len(lines) and depth > 0:
            line = lines[idx]
            if depth == 1:
                field_match = _FIELD_LINE_RE.match(line)
                if field_match:
                    fields.add(field_match.group(1))
            depth += line.count("{") - line.count("}")
            idx += 1
        interfaces[iface_name] = fields
    return interfaces


def test_pydantic_and_typescript_interfaces_are_bidirectionally_in_sync() -> None:
    """Assert exact field-set equality for every Pydantic <-> TypeScript contract pair."""
    ts_path = Path(__file__).resolve().parents[2] / "services" / "web" / "lib" / "contracts.ts"
    ts_interfaces = _parse_ts_interface_fields(ts_path.read_text(encoding="utf-8"))

    for model, ts_name in _CONTRACT_PAIRS:
        assert ts_name in ts_interfaces, (
            f"TypeScript interface '{ts_name}' for {model.__name__} missing in contracts.ts"
        )
        pydantic_fields = set(model.model_fields.keys())
        ts_fields = ts_interfaces[ts_name]

        missing_in_ts = pydantic_fields - ts_fields
        extra_in_ts = ts_fields - pydantic_fields
        assert not missing_in_ts and not extra_in_ts, (
            f"Schema drift between {model.__name__} and TS '{ts_name}': "
            f"missing_in_ts={sorted(missing_in_ts)}, extra_in_ts={sorted(extra_in_ts)}"
        )


def test_serialized_telemetry_validates_against_pydantic_schema() -> None:
    """Ensure `sim_core.interfaces.serialization.serialize_telemetry` satisfies API schema."""
    snapshot = TelemetrySnapshot(
        run_id="contract_check",
        seq=1,
        sim_time_s=1.25,
        wall_time_ms=1_700_000_000_000,
        budget_remaining_s=58.75,
        mode=FlightMode.TELEOP,
        recording=True,
        drone=DroneState(
            sim_time_s=1.25,
            pose=Pose3D(
                position=Vector3(0.5, -0.2, 1.5),
                orientation=EulerAngles(0.01, -0.02, 0.3),
            ),
            twist=Twist3D(linear=Vector3(0.4, 0.0, 0.1), angular=Vector3(0.0, 0.0, 0.05)),
        ),
        imu=ImuSample(
            linear_acceleration=Vector3(0.0, 0.0, 9.81),
            angular_velocity=Vector3(0.0, 0.0, 0.05),
        ),
        rangefinder=RangefinderSample(distance_m=1.45, valid=True),
        teleop_applied=TeleopCommand(vx_mps=0.4, vy_mps=0.0, vz_mps=0.1, yaw_rate_radps=0.05),
        safety=SafetyStatus(
            estop_active=False,
            geofence_clamped=False,
            deadman_expired=False,
            budget_exhausted=False,
            motors_armed=True,
            collision_active=False,
            collided_obstacle=None,
        ),
        battery=BatterySample(
            soc_pct=97.9,
            voltage_v=12.45,
            current_a=12.2,
            remaining_s=58.75,
            low_warning=False,
            critical=False,
        ),
        last_landing=LandingQuality(
            classification="SOFT_LANDING",
            impact_vz_mps=0.28,
            landing_error_cm=9.4,
            on_pad=True,
            sim_time_s=1.2,
        ),
        performance=PerformanceMetrics(sim_rtf=1.0, physics_hz=200.0, camera_fps=12.0),
    )

    payload = serialize_telemetry(snapshot)
    validated = TelemetryFrameSchema.model_validate(payload)
    assert validated.performance.physics_hz == 200.0
    assert validated.last_landing is not None
    assert validated.last_landing.classification == "SOFT_LANDING"
