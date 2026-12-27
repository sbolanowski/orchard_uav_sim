"""Thread-safe rolling runtime health monitor measuring RTF, physics Hz, and camera FPS."""

from __future__ import annotations

import threading
from collections import deque
from typing import Final

from sim_core.domain.entities import PerformanceMetrics

_DEFAULT_WINDOW_S: Final[float] = 1.0
_MIN_WINDOW_SPAN_S: Final[float] = 0.05


class RuntimePerformanceMonitor:
    """Computes rolling Real-Time Factor (RTF), physics rate (Hz), and camera rate (FPS)."""

    def __init__(self, window_s: float = _DEFAULT_WINDOW_S) -> None:
        """Initialize the rolling window performance tracker.

        Args:
            window_s: Sliding wall-clock window duration in seconds for rate averaging.
        """
        self._window_s = max(_MIN_WINDOW_SPAN_S, window_s)
        self._lock = threading.Lock()
        # Each physics sample stores (wall_time_s, sim_dt_s, step_count)
        self._physics_samples: deque[tuple[float, float, int]] = deque()
        # Each camera sample stores wall_time_s of frame completion
        self._camera_timestamps: deque[float] = deque()

    def reset(self) -> None:
        """Clear accumulated samples on simulation reset."""
        with self._lock:
            self._physics_samples.clear()
            self._camera_timestamps.clear()

    def record_physics_batch(self, wall_time_s: float, sim_dt_s: float, step_count: int) -> None:
        """Record one batch of fixed-timestep physics substeps.

        Args:
            wall_time_s: Monotonic wall-clock timestamp in seconds.
            sim_dt_s: Total simulated time advanced during the batch in seconds.
            step_count: Number of physics integration steps executed.
        """
        if step_count <= 0 or sim_dt_s < 0.0:
            return
        with self._lock:
            self._physics_samples.append((wall_time_s, sim_dt_s, step_count))
            self._prune_unlocked(wall_time_s)

    def record_camera_frame(self, wall_time_s: float) -> None:
        """Record completion of one offscreen camera capture cycle.

        Args:
            wall_time_s: Monotonic wall-clock timestamp in seconds.
        """
        with self._lock:
            self._camera_timestamps.append(wall_time_s)
            self._prune_unlocked(wall_time_s)

    def snapshot(self, now_wall_s: float) -> PerformanceMetrics:
        """Compute current rolling `PerformanceMetrics` at `now_wall_s`.

        Args:
            now_wall_s: Monotonic wall-clock timestamp in seconds.

        Returns:
            Rounded `PerformanceMetrics` (`sim_rtf`, `physics_hz`, `camera_fps`).
        """
        with self._lock:
            self._prune_unlocked(now_wall_s)

            sim_rtf = 0.0
            physics_hz = 0.0
            if len(self._physics_samples) >= 2:
                span = max(_MIN_WINDOW_SPAN_S, now_wall_s - self._physics_samples[0][0])
                total_sim_dt = sum(item[1] for item in self._physics_samples)
                total_steps = sum(item[2] for item in self._physics_samples)
                sim_rtf = total_sim_dt / span
                physics_hz = total_steps / span

            camera_fps = 0.0
            if len(self._camera_timestamps) >= 2:
                cam_span = max(_MIN_WINDOW_SPAN_S, now_wall_s - self._camera_timestamps[0])
                camera_fps = (len(self._camera_timestamps) - 1) / cam_span

        return PerformanceMetrics(
            sim_rtf=round(sim_rtf, 2),
            physics_hz=round(physics_hz, 1),
            camera_fps=round(camera_fps, 1),
        )

    def _prune_unlocked(self, now_wall_s: float) -> None:
        """Drop samples older than `self._window_s` from both ring buffers."""
        cutoff = now_wall_s - self._window_s
        while self._physics_samples and self._physics_samples[0][0] < cutoff:
            self._physics_samples.popleft()
        while self._camera_timestamps and self._camera_timestamps[0] < cutoff:
            self._camera_timestamps.popleft()
