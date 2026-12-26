"""Contract verification tests keeping Pydantic v2 schemas aligned with TypeScript types."""

from __future__ import annotations

from pathlib import Path

from api.schemas import (
    AuditEventSchema,
    BatterySchema,
    CameraBundleSchema,
    EpisodeSummarySchema,
    HealthResponse,
    TelemetryFrameSchema,
    TeleopRequest,
)


def test_typescript_contracts_contain_all_pydantic_fields() -> None:
    """Ensure every top-level field of core Pydantic schemas exists in `contracts.ts`."""
    ts_path = Path(__file__).resolve().parents[2] / "services" / "web" / "lib" / "contracts.ts"
    ts_source = ts_path.read_text(encoding="utf-8")

    models = (
        HealthResponse,
        TeleopRequest,
        TelemetryFrameSchema,
        BatterySchema,
        CameraBundleSchema,
        EpisodeSummarySchema,
        AuditEventSchema,
    )
    for model in models:
        for field_name in model.model_fields:
            assert f"{field_name}:" in ts_source, (
                f"Field '{field_name}' from {model.__name__} missing in contracts.ts"
            )
