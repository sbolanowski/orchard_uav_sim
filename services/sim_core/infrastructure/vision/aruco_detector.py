"""OpenCV ArUco fiducial marker detector and crisp JPEG camera frame encoder.

Marker overlays and labels are rendered client-side as resolution-independent vector SVG
using the exact detected pixel corners (`corners_px`), avoiding pixelated raster text.
"""

from __future__ import annotations

from typing import Final

import cv2
import numpy as np

from sim_core.config.models import ArUcoConfig
from sim_core.domain.value_objects import ArUcoDetection
from sim_core.infrastructure.vision.aruco_pad import resolve_aruco_dictionary

_RGB_CHANNELS: Final[int] = 3


class OpenCvArUcoDetector:
    """OpenCV-backed implementation of `ArUcoDetectorPort`."""

    def __init__(self, aruco_config: ArUcoConfig, jpeg_quality: int) -> None:
        """Initialize the OpenCV ArUco detector and JPEG encoder settings.

        Args:
            aruco_config: Configured dictionary and target marker IDs.
            jpeg_quality: JPEG compression quality in `[10, 100]`.
        """
        self._config = aruco_config
        self._jpeg_quality = jpeg_quality
        self._allowed_ids = frozenset(aruco_config.marker_ids)
        dictionary = resolve_aruco_dictionary(aruco_config.dictionary_name)
        parameters = cv2.aruco.DetectorParameters()
        self._detector = cv2.aruco.ArucoDetector(dictionary, parameters)

    def encode_jpeg(self, rgb_bytes: bytes, width_px: int, height_px: int) -> bytes:
        """Encode raw RGB24 bytes into a JPEG payload.

        Args:
            rgb_bytes: Row-major RGB uint8 buffer.
            width_px: Frame width in pixels.
            height_px: Frame height in pixels.

        Returns:
            JPEG-encoded bytes.
        """
        rgb_array = np.frombuffer(rgb_bytes, dtype=np.uint8).reshape(
            (height_px, width_px, _RGB_CHANNELS)
        )
        bgr_array = cv2.cvtColor(rgb_array, cv2.COLOR_RGB2BGR)
        return self._encode_bgr(bgr_array)

    def detect_and_annotate_jpeg(
        self, rgb_bytes: bytes, width_px: int, height_px: int
    ) -> tuple[tuple[ArUcoDetection, ...], bytes]:
        """Detect configured ArUco markers and return exact vector corners with clean JPEG.

        Args:
            rgb_bytes: Row-major RGB uint8 buffer from the downward camera.
            width_px: Frame width in pixels.
            height_px: Frame height in pixels.

        Returns:
            Tuple of `(sorted_detections, clean_jpeg_bytes)`.
        """
        rgb_array = np.frombuffer(rgb_bytes, dtype=np.uint8).reshape(
            (height_px, width_px, _RGB_CHANNELS)
        )
        bgr_array = cv2.cvtColor(rgb_array, cv2.COLOR_RGB2BGR)
        gray = cv2.cvtColor(bgr_array, cv2.COLOR_BGR2GRAY)

        corners_list, ids_array, _ = self._detector.detectMarkers(gray)
        detections: list[ArUcoDetection] = []

        if ids_array is not None and len(ids_array) > 0:
            for corners_item, raw_id in zip(corners_list, ids_array.flatten(), strict=True):
                marker_id = int(raw_id)
                if marker_id not in self._allowed_ids:
                    continue
                pts = corners_item.reshape(4, 2)
                cx = float(np.mean(pts[:, 0]))
                cy = float(np.mean(pts[:, 1]))
                corners_tuple = tuple((float(pt[0]), float(pt[1])) for pt in pts)
                detections.append(
                    ArUcoDetection(
                        marker_id=marker_id,
                        center_px=(cx, cy),
                        corners_px=corners_tuple,
                    )
                )

        detections.sort(key=lambda item: item.marker_id)
        return (tuple(detections), self._encode_bgr(bgr_array))

    def _encode_bgr(self, bgr_array: np.ndarray) -> bytes:
        """Encode a BGR OpenCV image array into JPEG bytes."""
        success, encoded = cv2.imencode(
            ".jpg",
            bgr_array,
            [int(cv2.IMWRITE_JPEG_QUALITY), self._jpeg_quality],
        )
        if not success:
            raise RuntimeError("OpenCV failed to encode camera frame to JPEG.")
        return encoded.tobytes()
