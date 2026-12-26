# Multi-arch (linux/arm64 + linux/amd64) headless MuJoCo + OpenCV simulation service
FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    MUJOCO_GL=osmesa \
    CONFIG_DIR=/app/configs \
    ARTIFACTS_DIR=/app/artifacts \
    MISSION_CONFIG=missions/phase0_teleop.yaml

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    libgl1 \
    libglib2.0-0 \
    libosmesa6 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY pyproject.toml README.md ./
COPY services/sim_core ./services/sim_core
COPY configs ./configs

RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir ".[sim]"

RUN useradd --create-home --uid 1000 citrus && \
    mkdir -p /app/artifacts/episodes /app/artifacts/generated && \
    chown -R citrus:citrus /app

USER citrus

EXPOSE 8001

HEALTHCHECK --interval=10s --timeout=4s --start-period=15s --retries=5 \
    CMD curl -fsS http://127.0.0.1:8001/health || exit 1

CMD ["uvicorn", "sim_core.interfaces.server:app", "--host", "0.0.0.0", "--port", "8001"]
