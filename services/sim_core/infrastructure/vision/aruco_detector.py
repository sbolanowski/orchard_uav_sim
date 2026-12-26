"""OpenCV ArUco fiducial marker detector and JPEG camera frame encoder."""

from __future__ import annotations

from typing import Final

import cv2
import numpy as np

from sim_core.config.models import ArUcoConfig
from sim_core.domain.value_objects import ArUcoDetection
from sim_core.infrastructure.vision.aruco_pad import resolve_aruco_dictionary

_RGB_CHANNELS: Final[int] = 3
_BOX_COLOR_BGR: Final[tuple[int, int, int]] = (80, 235, 95)
_CENTER_COLOR_BGR: Final[tuple[int, int, int]] = (0, 215, 255)
_HUD_BG_BGR: Final[tuple[int, int, int]] = (18, 24, 34)
_HUD_TEXT_LOCK_BGR: Final[tuple[int, int, int]] = (95, 240, 120)
_HUD_TEXT_SEARCH_BGR: Final[tuple[int, int, int]] = (120, 180, 255)
_HUD_BAR_HEIGHT_PX: Final[int] = 22
_HUD_TEXT_ORIGIN: Final[tuple[int, int]] = (8, 15)
_HUD_FONT_SCALE: Final[float] = 0.45
_CENTER_RADIUS_PX: Final[int] = 3
_LABEL_OFFSET_Y_PX: Final[int] = 6


class OpenCvArUcoDetector:
    """OpenCV-backed implementation of `ArUcoDetectorPort`."""

    def __init__(self, aruco_config: ArUcoConfig, jpeg_quality: int) -> None:
        """Initialize the OpenCV ArUco detector and JPEG encoder settings.

        Args:
            aruco_config: Configured dictionary, target marker IDs, and HUD styling.
            jpeg_quality: JPEG compression quality in `[10, 100]`.
        """
        self._config = aruco_config
        self._jpeg_quality = jpeg_quality
        self._allowed_ids = frozenset(aruco_config.marker_ids)
        dictionary = resolve_aruco_dictionary(aruco_config.dictionary_name)
        parameters = cv2.aruco.DetectorParameters()
        self._detector = cv2.aruco.ArucoDetector(dictionary, parameters)

    def encode_jpeg(self, rgb_bytes: bytes, width_px: int, height_px: int) -> bytes:
        """Encode raw RGB24 bytes into a JPEG payload without HUD overlays.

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
        """Detect configured ArUco markers and draw HUD overlays onto the JPEG frame.

        Args:
            rgb_bytes: Row-major RGB uint8 buffer from the downward camera.
            width_px: Frame width in pixels.
            height_px: Frame height in pixels.

        Returns:
            Tuple of `(sorted_detections, annotated_jpeg_bytes)`.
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

                poly = np.round(pts).astype(np.int32).reshape((-1, 1, 2))
                cv2.polylines(
                    bgr_array,
                    [poly],
                    isClosed=True,
                    color=_BOX_COLOR_BGR,
                    thickness=self._config.overlay_box_thickness_px,
                )
                cv2.circle(
                    bgr_array,
                    (round(cx), round(cy)),
                    _CENTER_RADIUS_PX,
                    _CENTER_COLOR_BGR,
                    thickness=-1,
                )
                label_y = max(_HUD_BAR_HEIGHT_PX + 12, round(cy) - _LABEL_OFFSET_Y_PX)
                cv2.putText(
                    bgr_array,
                    f"ID {marker_id}",
                    (round(cx) - 16, label_y),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    self._config.overlay_font_scale,
                    _BOX_COLOR_BGR,
                    thickness=1,
                    lineType=cv2.LINE_AA,
                )

        detections.sort(key=lambda item: item.marker_id)
        cv2.rectangle(bgr_array, (0, 0), (width_px, _HUD_BAR_HEIGHT_PX), _HUD_BG_BGR, thickness=-1)
        expected_total = len(self._config.marker_ids)
        if detections:
            ids_str = ",".join(str(d.marker_id) for d in detections)
            status_text = f"ARUCO LOCK {len(detections)}/{expected_total} [{ids_str}]"
            status_color = _HUD_TEXT_LOCK_BGR
        else:
            status_text = f"ARUCO SEARCHING 0/{expected_total}"
            status_color = _HUD_TEXT_SEARCH_BGR

        cv2.putText(
            bgr_array,
            status_text,
            _HUD_TEXT_ORIGIN,
            cv2.FONT_HERSHEY_SIMPLEX,
            _HUD_FONT_SCALE,
            status_color,
            thickness=1,
            lineType=cv2.LINE_AA,
        )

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
