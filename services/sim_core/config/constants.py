"""Named constant definitions preventing magic numbers across CitrusGuard-Sim."""

from __future__ import annotations

from typing import Final

DEFAULT_CONFIG_DIR_ENV: Final[str] = "CONFIG_DIR"
DEFAULT_ARTIFACTS_DIR_ENV: Final[str] = "ARTIFACTS_DIR"
DEFAULT_MISSION_CONFIG_ENV: Final[str] = "MISSION_CONFIG"
DEFAULT_SIM_MODE_ENV: Final[str] = "SIM_MODE"
DEFAULT_SIM_CORE_URL_ENV: Final[str] = "SIM_CORE_URL"

SIMULATION_YAML_RELPATH: Final[str] = "constants/simulation.yaml"
SENSORS_YAML_RELPATH: Final[str] = "constants/sensors.yaml"
ORCHARD_YAML_RELPATH: Final[str] = "constants/orchard.yaml"
DEFAULT_MISSION_RELPATH: Final[str] = "missions/phase0_teleop.yaml"

EPISODES_SUBDIR: Final[str] = "episodes"
GENERATED_SUBDIR: Final[str] = "generated"
TELEMETRY_FILENAME: Final[str] = "telemetry.parquet"
EVENTS_FILENAME: Final[str] = "events.jsonl"
SUMMARY_FILENAME: Final[str] = "summary.json"
PAD_TEXTURE_FILENAME: Final[str] = "aruco_landing_pad.png"

REQUIRED_ARUCO_MARKER_COUNT: Final[int] = 4
VECTOR3_LENGTH: Final[int] = 3
MIN_JPEG_QUALITY: Final[int] = 10
MAX_JPEG_QUALITY: Final[int] = 100
MIN_IMAGE_DIMENSION_PX: Final[int] = 32
MILLISECONDS_PER_SECOND: Final[int] = 1000
DEGREES_PER_HALF_CIRCLE: Final[float] = 180.0
SIM_MODE_LIVE: Final[str] = "live"
SIM_MODE_REPLAY: Final[str] = "replay"

SUPPORTED_ARUCO_DICTIONARIES: Final[frozenset[str]] = frozenset(
    {
        "DICT_4X4_50",
        "DICT_4X4_100",
        "DICT_5X5_50",
        "DICT_6X6_50",
    }
)
