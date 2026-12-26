"""Procedural 4-ArUco landing pad texture generator."""

from __future__ import annotations

from pathlib import Path
from typing import Final

import cv2
import numpy as np

from sim_core.config.models import ArUcoConfig, LandingPadConfig

_PAD_BG_RGB: Final[tuple[int, int, int]] = (242, 244, 247)
_PAD_BORDER_RGB: Final[tuple[int, int, int]] = (30, 41, 59)
_CROSSHAIR_RGB: Final[tuple[int, int, int]] = (217, 119, 6)
_QUIET_ZONE_RGB: Final[tuple[int, int, int]] = (255, 255, 255)
_QUIET_ZONE_PADDING_RATIO: Final[float] = 0.14
_CIRCLE_RADIUS_RATIO: Final[float] = 0.095
_RGB_CHANNELS: Final[int] = 3

_ARUCO_DICT_MAP: Final[dict[str, int]] = {
    "DICT_4X4_50": cv2.aruco.DICT_4X4_50,
    "DICT_4X4_100": cv2.aruco.DICT_4X4_100,
    "DICT_5X5_50": cv2.aruco.DICT_5X5_50,
    "DICT_6X6_50": cv2.aruco.DICT_6X6_50,
}

# Quadrant center sign multipliers (dx, dy) for the 4 corner markers
_CORNER_QUADRANT_SIGNS: Final[tuple[tuple[float, float], ...]] = (
    (-1.0, -1.0),
    (1.0, -1.0),
    (1.0, 1.0),
    (-1.0, 1.0),
)


def resolve_aruco_dictionary(dictionary_name: str) -> cv2.aruco.Dictionary:
    """Resolve an OpenCV ArUco predefined dictionary from its config name.

    Args:
        dictionary_name: Canonical dictionary string (e.g., `DICT_4X4_50`).

    Returns:
        OpenCV `Dictionary` object.

    Raises:
        ValueError: If the dictionary name is not supported.
    """
    dict_id = _ARUCO_DICT_MAP.get(dictionary_name)
    if dict_id is None:
        raise ValueError(f"Unsupported ArUco dictionary: {dictionary_name}")
    return cv2.aruco.getPredefinedDictionary(dict_id)


def generate_aruco_pad_texture(
    pad_config: LandingPadConfig,
    aruco_config: ArUcoConfig,
    output_path: Path,
) -> Path:
    """Render and save a deterministic 4-ArUco landing pad PNG texture.

    Places the four configured ArUco marker IDs symmetrically in the pad quadrants
    with high-contrast white quiet zones, an outer safety border, and a central
    alignment crosshair.

    Args:
        pad_config: Landing pad sizing and layout ratios.
        aruco_config: ArUco dictionary and four unique marker IDs.
        output_path: Destination PNG file path.

    Returns:
        Path to the generated PNG texture file.
    """
    size_px = pad_config.texture_size_px
    canvas = np.full((size_px, size_px, _RGB_CHANNELS), _PAD_BG_RGB, dtype=np.uint8)

    border_px = max(2, round(size_px * pad_config.border_ratio))
    cv2.rectangle(
        canvas,
        (border_px // 2, border_px // 2),
        (size_px - 1 - border_px // 2, size_px - 1 - border_px // 2),
        _PAD_BORDER_RGB,
        thickness=border_px,
    )

    center_px = size_px // 2
    cross_half = max(4, round(size_px * pad_config.crosshair_half_ratio))
    cross_thick = max(2, round(size_px * pad_config.crosshair_thickness_ratio))
    circle_radius = max(6, round(size_px * _CIRCLE_RADIUS_RATIO))
    cv2.circle(canvas, (center_px, center_px), circle_radius, _CROSSHAIR_RGB, thickness=cross_thick)
    cv2.line(
        canvas,
        (center_px - cross_half, center_px),
        (center_px + cross_half, center_px),
        _CROSSHAIR_RGB,
        thickness=cross_thick,
    )
    cv2.line(
        canvas,
        (center_px, center_px - cross_half),
        (center_px, center_px + cross_half),
        _CROSSHAIR_RGB,
        thickness=cross_thick,
    )

    aruco_dict = resolve_aruco_dictionary(aruco_config.dictionary_name)
    marker_px = max(32, round(size_px * pad_config.marker_size_ratio))
    quiet_pad_px = max(8, round(marker_px * _QUIET_ZONE_PADDING_RATIO))
    offset_px = round(size_px * pad_config.marker_offset_ratio)

    for marker_id, (sx, sy) in zip(aruco_config.marker_ids, _CORNER_QUADRANT_SIGNS, strict=True):
        cx = round(center_px + sx * offset_px)
        cy = round(center_px + sy * offset_px)

        qz_half = marker_px // 2 + quiet_pad_px
        cv2.rectangle(
            canvas,
            (cx - qz_half, cy - qz_half),
            (cx + qz_half, cy + qz_half),
            _QUIET_ZONE_RGB,
            thickness=-1,
        )

        marker_gray = cv2.aruco.generateImageMarker(aruco_dict, marker_id, marker_px)
        marker_rgb = cv2.cvtColor(marker_gray, cv2.COLOR_GRAY2RGB)
        x0 = cx - marker_px // 2
        y0 = cy - marker_px // 2
        canvas[y0 : y0 + marker_px, x0 : x0 + marker_px] = marker_rgb

    output_path.parent.mkdir(parents=True, exist_ok=True)
    canvas_bgr = cv2.cvtColor(canvas, cv2.COLOR_RGB2BGR)
    if not cv2.imwrite(str(output_path), canvas_bgr):
        raise RuntimeError(f"Failed to write landing pad texture to {output_path}")
    return output_path
