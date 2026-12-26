"""Domain-level exception hierarchy for CitrusGuard-Sim."""

from __future__ import annotations


class DomainError(Exception):
    """Base exception for all domain-layer failures."""


class DomainValidationError(DomainError):
    """Raised when a domain entity or value object violates an invariant."""


class SafetyViolationError(DomainError):
    """Raised when an operation attempts to bypass a safety boundary."""


class EpisodeNotFoundError(DomainError):
    """Raised when a requested recorded episode cannot be located."""
