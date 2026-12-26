# orchard_uav_sim

An OS-agnostic, reproducible autonomous UAV simulation platform built with **MuJoCo**, **Python**, **FastAPI**, **Next.js**, and **MLflow**. Designed for a mini-orchard of **4–6 trees** with **3–5 lemons** per tree, a **60-second autonomy budget**, persistent anti-duplicate mapping, preventive Return-to-Pad (RTH), and precision landing on a **4-ArUco landing pad**.

> **Current Status:** **Phase 0 Complete** (Clean Architecture core, typed zero-magic-number configs, headless MuJoCo + 4-ArUco world, dual cameras, decoupled FastAPI gateway, Next.js 3D cockpit, teleoperation, deterministic Parquet/JSONL replay, and multi-arch Docker stack).

## Documentation & Roadmap

- [Documentation Index](./docs/README.md)
- [Expanded Technical Specification](./docs/technical-specification.md)
- [6-Phase Roadmap & 34 Tasks](./docs/milestones/roadmap.md)
- [Architecture Decision Records (ADRs)](./docs/adr/README.md)

## Quickstart (macOS Apple Silicon M-Series, Linux, Windows WSL2)

Copy the environment defaults (optional—defaults work out of the box):

```bash
cp .env.example .env
```

### 1. Live Phase 0 Cockpit (`sim_core` + `api` + `web`)

```bash
docker compose --profile phase0 up --build
```

Open **[http://localhost:3100](http://localhost:3100)** in your browser (API gateway on `http://localhost:8100`):
- **3D Viewport:** Free *OrbitControls*, *Follow Drone*, and *Snap to Pad*.
- **Dual Cameras:** Live `front_cam` and `downward_cam` with live OpenCV **4-ArUco** detection overlay (`IDs 0, 1, 2, 3`).
- **Teleoperation:** `WASD` / Arrow keys (move), `Space`/`R` (climb), `Shift`/`F` (descend), `Q`/`E` (yaw), `Esc` (Emergency Stop), plus clickable on-screen controls.
- **Record & Replay:** Toggle recording to persist `telemetry.parquet`, `events.jsonl`, and `summary.json` under `artifacts/episodes/`.

### 2. Zero-Compute Replay Mode (`api` + `web`, zero MuJoCo)

```bash
docker compose --profile replay up --build
```

Inspect recorded episodes (including the pre-packaged `sample_phase0_demo`) at **[http://localhost:3100](http://localhost:3100)** without running MuJoCo or OpenGL.

### 3. End-to-End Smoke Verification

With the `phase0` profile running:

```bash
make smoke
```

## Developer Quality Gates

```bash
make lint        # ruff check across services, tests, scripts
make typecheck   # mypy --strict across sim_core and api
make test        # unit, integration (MuJoCo + ArUco + FastAPI), and contract tests
```
