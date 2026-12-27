"""Pure domain core package for CitrusGuard-Sim (zero external library imports)."""

from __future__ import annotations

from sim_core.domain.entities import (
    AuditEvent,
    BatterySample,
    CameraBundle,
    CameraFrame,
    DroneState,
    EpisodeMetadata,
    EpisodeSummary,
    ImuSample,
    LandingQuality,
    PerformanceMetrics,
    RangefinderSample,
    TelemetrySnapshot,
)
from sim_core.domain.enums import AcrobaticTrick, CameraId, EventType, FlightMode
from sim_core.domain.exceptions import (
    DomainError,
    DomainValidationError,
    EpisodeNotFoundError,
    SafetyViolationError,
)
from sim_core.domain.ports import (
    ArUcoDetectorPort,
    EpisodeReaderPort,
    EpisodeRecorderPort,
    PhysicsEnginePort,
)
from sim_core.domain.value_objects import (
    ArUcoDetection,
    EulerAngles,
    Pose3D,
    SafetyStatus,
    TeleopCommand,
    Twist3D,
    Vector3,
)

__all__ = [
    "AcrobaticTrick",
    "ArUcoDetection",
    "ArUcoDetectorPort",
    "AuditEvent",
    "BatterySample",
    "CameraBundle",
    "CameraFrame",
    "CameraId",
    "DomainError",
    "DomainValidationError",
    "DroneState",
    "EpisodeMetadata",
    "EpisodeNotFoundError",
    "EpisodeReaderPort",
    "EpisodeRecorderPort",
    "EpisodeSummary",
    "EulerAngles",
    "EventType",
    "FlightMode",
    "ImuSample",
    "LandingQuality",
    "PerformanceMetrics",
    "PhysicsEnginePort",
    "Pose3D",
    "RangefinderSample",
    "SafetyStatus",
    "SafetyViolationError",
    "TelemetrySnapshot",
    "TeleopCommand",
    "Twist3D",
    "Vector3",
]
