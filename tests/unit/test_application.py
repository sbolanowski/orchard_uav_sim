"""Unit tests for application use cases (TeleopSafetyController and SimulationRuntime)."""

from __future__ import annotations

import ast
import math
from pathlib import Path

import pytest

from sim_core.application import (
    BatterySensorModel,
    LandingQualityMonitor,
    ReplayService,
    RuntimePerformanceMonitor,
    SimulationRuntime,
    TeleopSafetyController,
)
from sim_core.config import load_app_config
from sim_core.domain import (
    AcrobaticTrick,
    ArUcoDetection,
    AuditEvent,
    CameraId,
    DroneState,
    EpisodeMetadata,
    EpisodeSummary,
    EulerAngles,
    EventType,
    FlightMode,
    ImuSample,
    Pose3D,
    RangefinderSample,
    TelemetrySnapshot,
    TeleopCommand,
    Twist3D,
    Vector3,
)

FORBIDDEN_APP_IMPORTS = frozenset({"mujoco", "cv2", "fastapi", "pyarrow", "uvicorn"})


class FakePhysicsEngine:
    """Deterministic in-memory fake implementing `PhysicsEnginePort`."""

    def __init__(self) -> None:
        self._time = 0.0
        self._pos = Vector3(0.0, 0.0, 0.12)
        self._vel = Vector3(0.0, 0.0, 0.0)
        self.collided_obstacle: str | None = None
        self._active_trick: AcrobaticTrick | None = None
        self.closed = False

    def reset(self, seed: int) -> DroneState:
        """Reset fake state."""
        _ = seed
        self._time = 0.0
        self._pos = Vector3(0.0, 0.0, 0.12)
        self._vel = Vector3(0.0, 0.0, 0.0)
        return self.read_drone_state()

    def step(self, command: TeleopCommand, estop_active: bool) -> DroneState:
        """Integrate simple kinematics for fast deterministic tests."""
        dt = 0.05
        self._time += dt
        if estop_active:
            self._vel = Vector3(0.0, 0.0, -1.0)
        else:
            self._vel = Vector3(command.vx_mps, command.vy_mps, command.vz_mps)
        self._pos = Vector3(
            x=self._pos.x + self._vel.x * dt,
            y=self._pos.y + self._vel.y * dt,
            z=max(0.05, self._pos.z + self._vel.z * dt),
        )
        return self.read_drone_state()

    def read_drone_state(self) -> DroneState:
        """Return current fake state."""
        return DroneState(
            sim_time_s=self._time,
            pose=Pose3D(position=self._pos, orientation=EulerAngles(0.0, 0.0, 0.0)),
            twist=Twist3D(linear=self._vel, angular=Vector3(0.0, 0.0, 0.0)),
        )

    def read_imu(self) -> ImuSample:
        """Return nominal hover IMU."""
        return ImuSample(
            linear_acceleration=Vector3(0.0, 0.0, 9.81),
            angular_velocity=Vector3(0.0, 0.0, 0.0),
        )

    def read_rangefinder(self) -> RangefinderSample:
        """Return altitude as rangefinder reading."""
        return RangefinderSample(distance_m=self._pos.z, valid=True)

    def read_obstacle_collision(self) -> str | None:
        """Return currently simulated obstacle contact ID."""
        return self.collided_obstacle

    def trigger_trick(self, trick: AcrobaticTrick) -> bool:
        """Record an active acrobatic trick if idle."""
        if self._active_trick is not None:
            return False
        self._active_trick = trick
        return True

    def read_active_trick(self) -> AcrobaticTrick | None:
        """Return currently active acrobatic trick."""
        return self._active_trick

    def render_camera_rgb(self, camera_id: CameraId) -> tuple[bytes, int, int]:
        """Return tiny synthetic RGB payload."""
        _ = camera_id
        return (b"\x00" * (32 * 32 * 3), 32, 32)

    def close(self) -> None:
        """Mark closed."""
        self.closed = True


class FakeArUcoDetector:
    """In-memory fake implementing `ArUcoDetectorPort`."""

    def encode_jpeg(self, rgb_bytes: bytes, width_px: int, height_px: int) -> bytes:
        """Return deterministic mock JPEG bytes."""
        _ = (rgb_bytes, width_px, height_px)
        return b"\xff\xd8FAKE_FRONT\xff\xd9"

    def detect_and_annotate_jpeg(
        self, rgb_bytes: bytes, width_px: int, height_px: int
    ) -> tuple[tuple[ArUcoDetection, ...], bytes]:
        """Return one synthetic marker detection and mock JPEG."""
        _ = (rgb_bytes, width_px, height_px)
        det = ArUcoDetection(
            marker_id=0,
            center_px=(16.0, 16.0),
            corners_px=((8.0, 8.0), (24.0, 8.0), (24.0, 24.0), (8.0, 24.0)),
        )
        return ((det,), b"\xff\xd8FAKE_DOWN\xff\xd9")


class FakeEpisodeStore:
    """In-memory fake implementing `EpisodeRecorderPort` and `EpisodeReaderPort`."""

    def __init__(self) -> None:
        self._recording = False
        self._meta: EpisodeMetadata | None = None
        self.samples: list[TelemetrySnapshot] = []
        self.events: list[AuditEvent] = []
        self.saved: list[EpisodeSummary] = []

    @property
    def is_recording(self) -> bool:
        """Return active recording state."""
        return self._recording

    def start_episode(self, metadata: EpisodeMetadata) -> None:
        """Start recording."""
        self._meta = metadata
        self._recording = True
        self.samples = []
        self.events = []

    def record_sample(self, snapshot: TelemetrySnapshot) -> None:
        """Record snapshot."""
        if self._recording:
            self.samples.append(snapshot)

    def record_event(self, event: AuditEvent) -> None:
        """Record audit event."""
        if self._recording:
            self.events.append(event)

    def finalize_episode(self) -> EpisodeSummary:
        """Finalize and save summary."""
        assert self._meta is not None
        summary = EpisodeSummary(
            metadata=self._meta,
            duration_s=self.samples[-1].sim_time_s if self.samples else 0.0,
            sample_count=len(self.samples),
            event_count=len(self.events),
            max_altitude_m=max((s.drone.pose.position.z for s in self.samples), default=0.0),
            estop_triggered=any(s.safety.estop_active for s in self.samples),
            aruco_frames_with_lock=sum(1 for s in self.samples if s.aruco_detections),
        )
        self.saved.append(summary)
        self._recording = False
        return summary

    def list_episodes(self) -> list[EpisodeSummary]:
        """Return saved summaries."""
        return list(self.saved)

    def load_episode(
        self, run_id: str, max_points: int
    ) -> tuple[EpisodeSummary, list[dict[str, object]], list[AuditEvent]]:
        """Load matching saved episode."""
        _ = max_points
        for summary in self.saved:
            if summary.metadata.run_id == run_id:
                return (summary, [], list(self.events))
        raise KeyError(run_id)


def _state_at(
    x: float, y: float, z: float, yaw: float = 0.0, sim_time_s: float = 1.0
) -> DroneState:
    """Create a DroneState fixture at the specified coordinates."""
    return DroneState(
        sim_time_s=sim_time_s,
        pose=Pose3D(position=Vector3(x, y, z), orientation=EulerAngles(0.0, 0.0, yaw)),
        twist=Twist3D(linear=Vector3(0.0, 0.0, 0.0), angular=Vector3(0.0, 0.0, 0.0)),
    )


def test_safety_controller_saturates_velocities_and_enforces_deadman() -> None:
    """Overspeed teleop commands are clamped and stale commands fall back to zero."""
    config = load_app_config()
    ctrl = TeleopSafetyController(
        teleop_config=config.simulation.teleop,
        geofence_config=config.simulation.geofence,
        timing_config=config.simulation.timing,
    )
    state = _state_at(0.0, 0.0, 1.5)

    safe_cmd, status, mode = ctrl.evaluate(
        requested=TeleopCommand(vx_mps=99.0, vy_mps=-50.0, vz_mps=20.0, yaw_rate_radps=10.0),
        state=state,
        now_monotonic_s=10.1,
        last_command_monotonic_s=10.0,
        estop_active=False,
    )
    assert safe_cmd.vx_mps == pytest.approx(config.simulation.teleop.max_linear_vel_xy_mps)
    assert safe_cmd.vy_mps == pytest.approx(-config.simulation.teleop.max_linear_vel_xy_mps)
    assert safe_cmd.vz_mps == pytest.approx(config.simulation.teleop.max_linear_vel_z_mps)
    assert safe_cmd.yaw_rate_radps == pytest.approx(config.simulation.teleop.max_yaw_rate_radps)
    assert not status.deadman_expired
    assert mode is FlightMode.TELEOP

    # Dead-man timeout expired
    expired_cmd, expired_status, _ = ctrl.evaluate(
        requested=TeleopCommand(vx_mps=1.0),
        state=state,
        now_monotonic_s=15.0,
        last_command_monotonic_s=10.0,
        estop_active=False,
    )
    assert expired_cmd == TeleopCommand.zero()
    assert expired_status.deadman_expired


def test_safety_controller_enforces_geofence_and_estop() -> None:
    """Outward velocity at the geofence boundary is zeroed; E-Stop latches mode ESTOP."""
    config = load_app_config()
    ctrl = TeleopSafetyController(
        teleop_config=config.simulation.teleop,
        geofence_config=config.simulation.geofence,
        timing_config=config.simulation.timing,
    )
    near_max_x = config.simulation.geofence.max_x_m - 0.1
    state = _state_at(near_max_x, 0.0, 1.5, yaw=0.0)

    safe_cmd, status, _ = ctrl.evaluate(
        requested=TeleopCommand(vx_mps=1.5, vy_mps=0.5, vz_mps=0.0),
        state=state,
        now_monotonic_s=5.0,
        last_command_monotonic_s=4.9,
        estop_active=False,
    )
    assert status.geofence_clamped
    assert safe_cmd.vx_mps == pytest.approx(0.0, abs=1e-6)
    assert safe_cmd.vy_mps == pytest.approx(0.5, abs=1e-6)

    # Rotated drone facing +Y pushing into +Y boundary
    near_max_y = config.simulation.geofence.max_y_m - 0.1
    state_yawed = _state_at(0.0, near_max_y, 1.5, yaw=math.pi / 2.0)
    clamped_y, status_y, _ = ctrl.evaluate(
        requested=TeleopCommand(vx_mps=1.0),
        state=state_yawed,
        now_monotonic_s=5.0,
        last_command_monotonic_s=4.9,
        estop_active=False,
    )
    assert status_y.geofence_clamped
    assert clamped_y.vx_mps == pytest.approx(0.0, abs=1e-6)

    # E-Stop overrides everything
    estop_cmd, estop_status, estop_mode = ctrl.evaluate(
        requested=TeleopCommand(vx_mps=1.0, vz_mps=1.0),
        state=state,
        now_monotonic_s=5.0,
        last_command_monotonic_s=4.9,
        estop_active=True,
    )
    assert estop_cmd == TeleopCommand.zero()
    assert estop_status.estop_active
    assert estop_mode is FlightMode.ESTOP


def test_simulation_runtime_sync_step_and_recording_lifecycle() -> None:
    """SimulationRuntime steps physics, records episodes, and replays via ReplayService."""
    config = load_app_config()
    physics = FakePhysicsEngine()
    detector = FakeArUcoDetector()
    store = FakeEpisodeStore()

    runtime = SimulationRuntime(config=config, physics=physics, detector=detector, recorder=store)
    runtime.set_recording(True)
    assert runtime.set_motors_armed(True)
    runtime.set_teleop(TeleopCommand(vz_mps=1.0))

    now = 100.0
    runtime._last_cmd_monotonic = now  # deterministic sync test timestamp
    for idx in range(5):
        snap = runtime.step_once_sync(now_monotonic_s=now + idx * 0.05)
        assert snap.recording
        assert snap.safety.motors_armed

    runtime.set_recording(False)
    runtime.step_once_sync(now_monotonic_s=now + 0.3)

    assert len(store.saved) == 1
    saved = store.saved[0]
    assert saved.sample_count == 5

    replay_svc = ReplayService(reader=store, max_points_limit=100)
    assert len(replay_svc.list_episodes()) == 1


def test_disarmed_drone_cannot_move_and_does_not_drain_battery() -> None:
    """While motors are disarmed, teleop commands are ignored and battery stays at 100%."""
    config = load_app_config()
    physics = FakePhysicsEngine()
    detector = FakeArUcoDetector()
    store = FakeEpisodeStore()

    runtime = SimulationRuntime(config=config, physics=physics, detector=detector, recorder=store)

    # Attempt to fly while DISARMED: must remain stationary and preserve 100% battery
    runtime.set_teleop(TeleopCommand(vx_mps=2.0, vz_mps=1.5))
    runtime._last_cmd_monotonic = 200.0
    for idx in range(10):
        snap = runtime.step_once_sync(now_monotonic_s=200.0 + idx * 0.05)
        assert snap.mode is FlightMode.DISARMED
        assert not snap.safety.motors_armed
        assert snap.teleop_applied == TeleopCommand.zero()
        assert snap.battery.soc_pct == pytest.approx(100.0)
        assert snap.battery.current_a == pytest.approx(0.0)
        assert snap.budget_remaining_s == pytest.approx(
            config.simulation.timing.autonomy_budget_s
        )
        assert snap.drone.pose.position.x == pytest.approx(0.0)

    # Now ARM motors: drone climbs and battery discharges cleanly
    assert runtime.set_motors_armed(True)
    runtime.set_teleop(TeleopCommand(vz_mps=1.5))
    runtime._last_cmd_monotonic = 201.0
    armed_snap = runtime.step_once_sync(now_monotonic_s=201.0)
    assert armed_snap.safety.motors_armed
    assert armed_snap.teleop_applied.vz_mps == pytest.approx(1.5)
    assert armed_snap.battery.current_a > 0.0
    assert armed_snap.battery.remaining_s < config.simulation.timing.autonomy_budget_s
    assert armed_snap.battery.soc_pct < 100.0

    # Disarm pauses discharge immediately
    soc_before_disarm = armed_snap.battery.remaining_s
    assert not runtime.set_motors_armed(False)
    paused_snap = runtime.step_once_sync(now_monotonic_s=201.1)
    assert paused_snap.mode is FlightMode.DISARMED
    assert paused_snap.battery.current_a == pytest.approx(0.0)
    assert paused_snap.battery.remaining_s == pytest.approx(soc_before_disarm)


def test_battery_sensor_model_discharges_over_60s_and_flags_warnings() -> None:
    """BatterySensorModel drains linearly across 60s when armed and triggers low/critical flags."""
    config = load_app_config()
    battery = BatterySensorModel(
        battery_config=config.sensors.battery,
        teleop_config=config.simulation.teleop,
        autonomy_budget_s=config.simulation.timing.autonomy_budget_s,
    )

    idle = battery.step(dt_s=10.0, motors_armed=False, altitude_m=0.1, command=TeleopCommand.zero())
    assert idle.soc_pct == pytest.approx(100.0)
    assert idle.current_a == pytest.approx(0.0)

    mid = battery.step(
        dt_s=48.0, motors_armed=True, altitude_m=1.5, command=TeleopCommand(vx_mps=1.0)
    )
    assert mid.soc_pct == pytest.approx(20.0)
    assert mid.low_warning
    assert not mid.critical
    assert mid.current_a > config.sensors.battery.hover_current_a

    empty = battery.step(dt_s=15.0, motors_armed=True, altitude_m=1.5, command=TeleopCommand.zero())
    assert empty.soc_pct == pytest.approx(0.0)
    assert empty.remaining_s == pytest.approx(0.0)
    assert empty.critical
    assert battery.is_depleted


def test_runtime_records_edge_triggered_collision_events() -> None:
    """Obstacle contact populates safety flags and logs one COLLISION event per contact edge."""
    config = load_app_config()
    physics = FakePhysicsEngine()
    detector = FakeArUcoDetector()
    store = FakeEpisodeStore()

    runtime = SimulationRuntime(config=config, physics=physics, detector=detector, recorder=store)
    runtime.set_recording(True)
    runtime.set_motors_armed(True)

    physics.collided_obstacle = "tree_01"
    snap1 = runtime.step_once_sync(now_monotonic_s=50.0)
    snap2 = runtime.step_once_sync(now_monotonic_s=50.05)
    assert snap1.safety.collision_active
    assert snap1.safety.collided_obstacle == "tree_01"
    assert snap2.safety.collision_active

    physics.collided_obstacle = None
    snap3 = runtime.step_once_sync(now_monotonic_s=50.1)
    assert not snap3.safety.collision_active
    assert snap3.safety.collided_obstacle is None

    collision_events = [ev for ev in store.events if ev.event_type is EventType.COLLISION]
    assert len(collision_events) == 1
    assert collision_events[0].payload["obstacle_id"] == "tree_01"


def test_landing_quality_monitor_classifies_soft_and_hard_touchdowns() -> None:
    """LandingQualityMonitor ignores ground idle and classifies soft vs. hard landings."""
    config = load_app_config()
    monitor = LandingQualityMonitor(
        landing_config=config.simulation.landing,
        pad_config=config.world.landing_pad,
    )

    # No false trigger while sitting on pad before takeoff
    assert monitor.update(_state_at(0.0, 0.0, 0.14, sim_time_s=0.1)) is None

    # Climb above airborne threshold, then touch down gently on pad
    assert monitor.update(_state_at(0.0, 0.0, 1.2, sim_time_s=1.0)) is None
    soft_touchdown = DroneState(
        sim_time_s=2.0,
        pose=Pose3D(position=Vector3(0.12, -0.05, 0.15), orientation=EulerAngles(0.0, 0.0, 0.0)),
        twist=Twist3D(linear=Vector3(0.0, 0.0, -0.32), angular=Vector3(0.0, 0.0, 0.0)),
    )
    soft = monitor.update(soft_touchdown)
    assert soft is not None
    assert soft.classification == EventType.SOFT_LANDING.value
    assert soft.on_pad
    assert soft.impact_vz_mps == pytest.approx(0.32, abs=1e-3)
    assert soft.landing_error_cm == pytest.approx(math.hypot(0.12, -0.05) * 100.0, abs=0.1)

    # Second flight with hard off-pad slam
    assert monitor.update(_state_at(1.5, 0.0, 1.5, sim_time_s=3.0)) is None
    hard_touchdown = DroneState(
        sim_time_s=4.0,
        pose=Pose3D(position=Vector3(1.5, 0.0, 0.15), orientation=EulerAngles(0.0, 0.0, 0.0)),
        twist=Twist3D(linear=Vector3(0.0, 0.0, -1.45), angular=Vector3(0.0, 0.0, 0.0)),
    )
    hard = monitor.update(hard_touchdown)
    assert hard is not None
    assert hard.classification == EventType.HARD_LANDING.value
    assert not hard.on_pad
    assert hard.impact_vz_mps == pytest.approx(1.45, abs=1e-3)
    assert hard.landing_error_cm == pytest.approx(150.0, abs=0.1)


def test_runtime_performance_monitor_computes_rtf_physics_hz_and_camera_fps() -> None:
    """RuntimePerformanceMonitor computes accurate rolling RTF, physics Hz, and camera FPS."""
    perf = RuntimePerformanceMonitor(window_s=1.0)

    # 10 batches of 20 steps (dt=0.005 -> 0.1s sim) across 1.0s wall time => RTF=1.0, 200 Hz
    for idx in range(11):
        t = 10.0 + idx * 0.1
        perf.record_physics_batch(
            wall_time_s=t,
            sim_dt_s=0.1 if idx > 0 else 0.0,
            step_count=20 if idx > 0 else 1,
        )

    # 13 camera frames across 1.0s wall time => 12.0 FPS
    for idx in range(13):
        perf.record_camera_frame(wall_time_s=10.0 + idx / 12.0)

    snap = perf.snapshot(now_wall_s=11.0)
    assert snap.sim_rtf == pytest.approx(1.0, abs=0.05)
    assert snap.physics_hz == pytest.approx(201.0, abs=5.0)
    assert snap.camera_fps == pytest.approx(12.0, abs=0.5)

    perf.reset()
    cleared = perf.snapshot(now_wall_s=12.0)
    assert cleared.sim_rtf == 0.0
    assert cleared.physics_hz == 0.0
    assert cleared.camera_fps == 0.0


def test_runtime_trigger_trick_enforces_safety_and_logs_event() -> None:
    """Acrobatic tricks require armed motors and safe altitude, and log TRICK_EXECUTED."""
    config = load_app_config()
    physics = FakePhysicsEngine()
    detector = FakeArUcoDetector()
    store = FakeEpisodeStore()

    runtime = SimulationRuntime(config=config, physics=physics, detector=detector, recorder=store)
    runtime.set_recording(True)
    runtime.step_once_sync(now_monotonic_s=299.0)

    # Rejected while disarmed
    ok, reason = runtime.trigger_trick(AcrobaticTrick.BACKFLIP)
    assert not ok
    assert reason == "motors_disarmed"

    # Armed on the ground (< 1.0 m) -> rejected for altitude safety
    assert runtime.set_motors_armed(True)
    ok_low, reason_low = runtime.trigger_trick(AcrobaticTrick.BACKFLIP)
    assert not ok_low
    assert "altitude" in reason_low

    # Climb above safe altitude -> accepted, switches mode to ACRO, logs TRICK_EXECUTED
    physics._pos = Vector3(0.0, 0.0, 2.0)
    ok_high, reason_high = runtime.trigger_trick(AcrobaticTrick.BACKFLIP)
    assert ok_high
    assert reason_high == "ok"

    snap = runtime.step_once_sync(now_monotonic_s=300.0)
    assert snap.mode is FlightMode.ACRO
    assert snap.active_trick == AcrobaticTrick.BACKFLIP.value

    trick_events = [ev for ev in store.events if ev.event_type is EventType.TRICK_EXECUTED]
    assert len(trick_events) == 1
    assert trick_events[0].payload["trick"] == "BACKFLIP"


def test_application_layer_has_zero_framework_imports() -> None:
    """Clean Architecture check: application layer never imports MuJoCo, OpenCV, or FastAPI."""
    app_dir = Path(__file__).resolve().parents[2] / "services" / "sim_core" / "application"
    for py_file in app_dir.glob("*.py"):
        tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    assert alias.name.split(".")[0] not in FORBIDDEN_APP_IMPORTS
            elif isinstance(node, ast.ImportFrom) and node.module:
                assert node.module.split(".")[0] not in FORBIDDEN_APP_IMPORTS
                assert not node.module.startswith("sim_core.infrastructure")
