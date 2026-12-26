# Lightweight multi-arch FastAPI public gateway (zero MuJoCo / OpenGL dependencies)
FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    CONFIG_DIR=/app/configs \
    ARTIFACTS_DIR=/app/artifacts \
    MISSION_CONFIG=missions/phase0_teleop.yaml \
    SIM_MODE=live \
    SIM_CORE_URL=http://sim_core:8001

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY pyproject.toml README.md ./
COPY services/sim_core ./services/sim_core
COPY services/api ./services/api
COPY configs ./configs

RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir ".[api]"

RUN useradd --create-home --uid 1000 citrus && \
    mkdir -p /app/artifacts/episodes && \
    chown -R citrus:citrus /app

USER citrus

EXPOSE 8000

HEALTHCHECK --interval=10s --timeout=4s --start-period=10s --retries=5 \
    CMD curl -fsS http://127.0.0.1:8000/health || exit 1

CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000"]
