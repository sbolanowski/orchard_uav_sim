"""Canonical domain enumerations shared across application and adapters."""

from __future__ import annotations

from enum import StrEnum


class FlightMode(StrEnum):
    """High-level operational mode of the simulated UAV."""

    DISARMED = "DISARMED"
    IDLE = "IDLE"
    TELEOP = "TELEOP"
    ACRO = "ACRO"
    ESTOP = "ESTOP"


class AcrobaticTrick(StrEnum):
    """Supported 360-degree acrobatic maneuvers."""

    BACKFLIP = "BACKFLIP"
    ROLL_CCW = "ROLL_CCW"
    ROLL_CW = "ROLL_CW"


class CameraId(StrEnum):
    """Logical identifiers for onboard UAV cameras."""

    FRONT = "front"
    DOWNWARD = "downward"


class EventType(StrEnum):
    """Structured audit event categories written to `events.jsonl`."""

    EPISODE_STARTED = "EPISODE_STARTED"
    EPISODE_STOPPED = "EPISODE_STOPPED"
    EPISODE_RESET = "EPISODE_RESET"
    MOTORS_ARMED = "MOTORS_ARMED"
    MOTORS_DISARMED = "MOTORS_DISARMED"
    BATTERY_LOW = "BATTERY_LOW"
    BATTERY_DEPLETED = "BATTERY_DEPLETED"
    ESTOP_TRIGGERED = "ESTOP_TRIGGERED"
    GEOFENCE_CLAMPED = "GEOFENCE_CLAMPED"
    COLLISION = "COLLISION"
    SOFT_LANDING = "SOFT_LANDING"
    HARD_LANDING = "HARD_LANDING"
    TRICK_EXECUTED = "TRICK_EXECUTED"
    ARUCO_LOCKED = "ARUCO_LOCKED"
    ARUCO_LOST = "ARUCO_LOST"
