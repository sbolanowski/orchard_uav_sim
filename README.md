# orchard_uav_sim

![Status: Work In Progress](https://img.shields.io/badge/Status-Work%20In%20Progress-f59e0b?style=flat-square)
![Phase 0: Complete](https://img.shields.io/badge/Phase%200-Complete-10b981?style=flat-square)
![MuJoCo](https://img.shields.io/badge/MuJoCo-3.2+-0ea5e9?style=flat-square)
![Python](https://img.shields.io/badge/Python-3.12+-3776ab?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=flat-square&logo=fastapi&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-15-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-Digital%20Twin-049ef4?style=flat-square&logo=threedotjs&logoColor=white)
![OpenCV](https://img.shields.io/badge/OpenCV-4--ArUco-5c3ee8?style=flat-square&logo=opencv&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-arm64%20%7C%20amd64-2496ed?style=flat-square&logo=docker&logoColor=white)
![MLflow](https://img.shields.io/badge/MLflow-Planned-0194e2?style=flat-square&logo=mlflow&logoColor=white)

> [!WARNING]
> **Project Under Active Construction (Work In Progress)**
> `orchard_uav_sim` is currently in active development. **Phase 0** (simulation foundation, teleoperation, dual cameras, 4-screen cockpit, and deterministic replay) is complete and runnable; **Phases 1 through 5** are planned and tracked below.

An OS-agnostic, reproducible autonomous UAV simulation platform built with **MuJoCo**, **Python**, **FastAPI**, **Next.js (Three.js)**, and **MLflow**.

---

## Quick Start — Launch & Run

Works natively out of the box on **macOS Apple Silicon (M-series `linux/arm64`)**, **Linux (`linux/amd64`)**, and **Windows (WSL2)** via Docker Compose.

### Prerequisites
- **Docker** with **Docker Compose v2**

### 1. Optional Environment Setup
Defaults work out of the box (`API_PORT=8100`, `WEB_PORT=3100`). To customize ports or presets:

```bash
cp .env.example .env
```

### 2. Launch Full Live Cockpit (`sim_core` + `api` + `web`)

```bash
docker compose --profile phase0 up --build
```

Once the containers report `healthy`:
- **Web Cockpit:** [http://localhost:3100](http://localhost:3100)
- **FastAPI Gateway & OpenAPI Docs:** [http://localhost:8100/docs](http://localhost:8100/docs)

#### Live Flight Controls
1. Click **ARM MOTORS** to unlock propulsion (the 60 s simulated 3S LiPo battery only discharges while armed; when disarmed, thrust is locked and current draw is `0.0 A`).
2. Fly via keyboard or clickable cockpit buttons:
   - `W / A / S / D` or Arrow keys: horizontal flight
   - `Space / R`: climb · `Shift / F`: descend
   - `Q / E`: yaw left / right
   - `Esc`: Emergency Stop (immediate disarm & zero thrust)
3. Toggle **REC** to persist episodes (`telemetry.parquet`, `events.jsonl`, `summary.json`) under `artifacts/episodes/`.

### 3. Zero-Compute Replay Mode (`api` + `web`, No MuJoCo)

Inspect recorded flights (including the pre-packaged `sample_phase0_demo`) without running MuJoCo or OpenGL:

```bash
docker compose --profile replay up --build
```

Open [http://localhost:3100](http://localhost:3100) and switch to **4. Replay & Audit**.

### 4. Stop Containers & Local Quality Gates

```bash
make down        # Stop all compose services
make lint        # Run ruff across services and tests
make typecheck   # Run mypy --strict across sim_core and api
make test        # Run unit, integration (MuJoCo + ArUco + FastAPI), and contract tests
```

---

## Project Objective

`orchard_uav_sim` is designed to develop, benchmark, and audit **autonomous aerial inspection algorithms** in a controlled agricultural mini-orchard before real-world deployment:

- **Simulated Mini-Orchard:** Procedural **4–6 citrus trees** with **3–5 lemons per tree**, realistic canopies, full-height collision volumes, and enforced minimum inter-tree spacing.
- **Strict 60-Second Autonomy Budget:** Simulated 3S LiPo battery sensor (`60 s` flight envelope) requiring time-aware mission planning and preventive **Return-to-Pad (RTH)** before battery depletion.
- **Dual Onboard Cameras & Precision Landing:** Forward optical camera for orchard inspection and downward camera tracking a **4-ArUco landing pad (`IDs 0, 1, 2, 3`)** for centimeter-level precision landing.
- **Persistent Anti-Duplicate 3D Mapping:** Auditable 3D fruit inventory with persistent `tree_id` clustering and multi-frame confirmation to eliminate double-counting during `360°` tree orbits.
- **Clean Architecture & Reproducibility:** Strict separation of pure domain logic, typed YAML configurations (zero magic numbers), decoupled simulation (`sim_core`) and gateway (`api`), deterministic episode replay, and upcoming MLflow/ONNX RL training pipelines.

---

## Proposed Roadmap

```mermaid
flowchart TB
    subgraph row1["Foundation to Environment"]
        direction LR
        P0["Phase 0: Foundation, Teleop & Cockpit (DONE)"] --> P1["Phase 1: Orbit, 60s RTH & ArUco Landing (ToDo)"] --> P2["Phase 2: Mini-Orchard, Noise & Wind (ToDo)"]
    end

    subgraph row2["Perception to Autonomy & Sim-to-Real"]
        direction RL
        P3["Phase 3: EKF & Anti-Duplicate Mapping (ToDo)"] --> P4["Phase 4: 60s Survey, MLflow & Studio (ToDo)"] --> P5["Phase 5: PX4, ORB-SLAM3 & CI (ToDo)"]
    end

    row1 --> row2
    row2 -.->|"Iterative Sim-to-Real Feedback"| row1

    classDef done fill:#064e3b,stroke:#6ee7b7,stroke-width:2px,color:#ecfdf5
    classDef todo fill:#111827,stroke:#4b5563,stroke-width:1.5px,color:#d1d5db
    classDef group fill:#090d14,stroke:#334155,stroke-width:1px,color:#94a3b8

    class P0 done
    class P1,P2,P3,P4,P5 todo
    class row1,row2 group
```

---

## Planned Implementation by Phase

### Phase 0 — Foundation, Teleop, Dual-Cam Cockpit & Replay *(Completed)*
Establish the cross-platform Docker stack (`sim_core`, `api`, `web`), Clean Architecture core with typed YAML configuration, headless MuJoCo physics + dedicated OSMesa dual-camera renderer, OpenCV 4-ArUco detection, simulated 3S LiPo battery & motor arming lock, ultra-low-latency WebSocket teleoperation, a 4-screen zero-scroll cockpit, and deterministic Parquet/JSONL episode replay.

### Phase 1 — Autonomous Takeoff, Circular Orbit & ArUco Precision Landing
Introduce the closed-loop autonomous flight stack within the 60-second budget: canonical Mission Finite State Machine (`IDLE -> TAKEOFF -> ORBIT -> RTH -> PRECISION_LAND -> LANDED / FAILSAFE`), cascaded PID altitude/position/yaw controller, circular orbit trajectory generator, dynamic `T_return` preventive RTH budget estimator, and calibrated downward 4-ArUco `solvePnP` precision landing controller.

### Phase 2 — Procedural Mini-Orchard & Sensor Realism
Expand the MuJoCo world into a deterministic seeded mini-orchard (`4–6` trees, `3–5` lemons/tree, `12–30` total lemons) with an evaluation-only hidden ground-truth registry (`ground_truth.json`), realistic IMU bias/drift and 1D rangefinder noise/dropout models, spatio-temporal wind gusts, and calibrated front depth buffer rendering.

### Phase 3 — State Estimation, Persistent Mapping & Anti-Duplicate Counting
Implement an Extended Kalman Filter (EKF) fusing IMU, rangefinder, and ArUco pad anchors; a front-camera lemon detector (HSV baseline + ONNX Runtime adapter); 3D ray/depth back-projection into World `ENU`; persistent `tree_id` spatial clustering and multi-frame anti-duplicate confirmation; structured `/ws/map_audit` events; and an interactive Mapping Audit Panel in the cockpit.

### Phase 4 — Full 60 s Orchard Survey, MLflow & `/training` Studio
Deliver a time-aware multi-tree survey planner that balances tree coverage against dynamic `T_return` reserves; an `mlops` Docker profile with MLflow experiment tracking; a Gymnasium-compatible RL/residual control trainer exporting `.onnx` policies; a dedicated Next.js `/training` Studio for launching experiments and comparing checkpoints side-by-side on shared seeds; and a `bench` ablation runner.

### Phase 5 — Optional Sim-to-Mission & Visual-Inertial Extensions
Validate Clean Architecture portability via opt-in external robotics profiles: PX4 SITL + MAVSDK offboard control bridge with MuJoCo failsafe parity benchmarks, isolated ORB-SLAM3 visual-inertial state estimator adapter, seeded visual/physical domain randomization presets, and automated multi-arch (`linux/arm64` + `linux/amd64`) CI/CD pipelines.

---

## Implementation Progress

### Phase 0 — Completed

#### What Has Been Built
- **Decoupled Multi-Arch Stack:** `sim_core` (200 Hz MuJoCo inertia physics + dedicated OSMesa camera thread), `api` (FastAPI gateway with zero MuJoCo dependency), and `web` (modular Next.js + Three.js cockpit).
- **Flight Dynamics & Safety:** Underactuated quadrotor inertia model (`F = T · R·e_z - drag·v` with motor thrust lag), explicit **ARM / DISARM** safety lock, simulated **60 s 3S LiPo battery** (`<= 20%` red `MASTER CAUTION / BATT` alert), ultra-low-latency bidirectional WebSocket `/ws/teleop`, and full-height cylindrical tree colliders with minimum `1×` tree-diameter spacing.
- **4-Screen Zero-Scroll Cockpit:**
  1. **Flight HUD:** Crisp `720×450` front camera with fighter-style pitch ladder, altitude/speed tapes, Airbus-style rounded-rect Primary Flight Display (`±45°`), and tactile flight controls.
  2. **Digital Twin:** Live Three.js 3D world with *Free Orbit*, *Follow Drone*, *Snap to Pad*, and *Top-Down* camera modes, golden trajectory trail, citrus trees, and 4-ArUco landing pad.
  3. **Sensors & Cams:** Full-height front optical & downward ArUco cameras with crisp vector SVG `4/4` marker overlays, 3S LiPo telemetry, ENU pose (standard RGB `X/Y/Z` axes), IMU/rangefinder readouts, and live charts with Y-axis units.
  4. **Replay & Audit:** Deterministic zero-MuJoCo playback of recorded `.parquet` + `.jsonl` flight episodes with timeline scrubbing and event auditing.

#### Cockpit Screenshots

| 1. Flight HUD & Airbus-Style PFD | 2. Digital Twin (3D Viewport) |
| :---: | :---: |
| ![Flight HUD](assets/screenshots/01_flight_hud.png) | ![Digital Twin](assets/screenshots/02_digital_twin.png) |

| 3. Sensors & Cams (Vector ArUco Lock & Live Plots) | 4. Replay & Audit (Deterministic Playback) |
| :---: | :---: |
| ![Sensors and Cams](assets/screenshots/03_sensors_and_cams.png) | ![Replay and Audit](assets/screenshots/04_replay_and_audit.png) |

#### Planned Flight Demos (`Takeoff to 3.0 m -> 360° Circular Orbit -> Return & Land`)

**Digital Twin — Follow Drone Mode**

![Digital Twin Follow Drone Flight](assets/gifs/flight_digital_twin_follow.gif)

**Sensors & Cams — Dual Cameras, ArUco Lock & Live Telemetry**

![Sensors and Cams Flight](assets/gifs/flight_sensors_and_cams.gif)

---

### Remaining Phases — ToDo

- [ ] **Phase 1 — Autonomous Takeoff, Circular Orbit & ArUco Precision Landing** *(ToDo)*
  - Mission FSM, cascaded PID controller, circular orbit planner, dynamic 60 s RTH estimator, downward 4-ArUco `solvePnP` precision landing, and cockpit FSM HUD.
- [ ] **Phase 2 — Procedural Mini-Orchard & Sensor Realism** *(ToDo)*
  - Seeded 4–6 tree / 3–5 lemon generator, isolated hidden ground-truth registry, IMU/rangefinder noise & dropout models, wind gusts, and calibrated front depth buffer.
- [ ] **Phase 3 — State Estimation, Persistent Mapping & Anti-Duplicate Counting** *(ToDo)*
  - EKF sensor fusion, front-camera lemon detector (HSV + ONNX adapter), 3D back-projection, persistent `tree_id` & anti-duplicate mapper, `/ws/map_audit`, and Next.js Audit Panel.
- [ ] **Phase 4 — Full 60 s Orchard Survey, MLflow & `/training` Studio** *(ToDo)*
  - Multi-tree time-aware survey planner, MLflow `mlops` profile, Gymnasium RL trainer & ONNX export, `/training` studio UI, and reproducible `bench` ablation suite.
- [ ] **Phase 5 — Optional Sim-to-Mission & Visual-Inertial Extensions** *(ToDo)*
  - Optional PX4 SITL + MAVSDK bridge, MuJoCo vs. PX4 failsafe parity benchmarks, optional ORB-SLAM3 adapter, domain randomization pipeline, and multi-arch CI/CD.
