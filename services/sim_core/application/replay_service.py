"""Application-layer replay query service backed by EpisodeReaderPort."""

from __future__ import annotations

from sim_core.domain.entities import AuditEvent, EpisodeSummary
from sim_core.domain.ports import EpisodeReaderPort


class ReplayService:
    """Use case for listing and loading recorded simulation episodes."""

    def __init__(self, reader: EpisodeReaderPort, max_points_limit: int) -> None:
        """Initialize the replay service.

        Args:
            reader: Episode reader port implementation.
            max_points_limit: Configured upper bound on rows returned per replay query.
        """
        self._reader = reader
        self._max_points_limit = max_points_limit

    def list_episodes(self) -> list[EpisodeSummary]:
        """Return all recorded episode summaries sorted newest-first."""
        return self._reader.list_episodes()

    def load_episode(
        self, run_id: str, max_points: int | None = None
    ) -> tuple[EpisodeSummary, list[dict[str, object]], list[AuditEvent]]:
        """Load episode summary, bounded telemetry series, and audit events.

        Args:
            run_id: Episode identifier.
            max_points: Optional caller-requested limit clamped to `max_points_limit`.

        Returns:
            Tuple of `(summary, telemetry_rows, events)`.
        """
        effective_limit = (
            self._max_points_limit
            if max_points is None
            else max(1, min(max_points, self._max_points_limit))
        )
        return self._reader.load_episode(run_id=run_id, max_points=effective_limit)
