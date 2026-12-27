"""Decoupled fixed-timestep simulation runtime with latest-snapshot mailboxes."""

from __future__ import annotations

import threading
import time
from datetime import UTC, datetime

from sim_core.application.battery_sensor import BatterySensorModel
from sim_core.application.landing_monitor import LandingQualityMonitor
from sim_core.application.perf_monitor import RuntimePerformanceMonitor
from sim_core.application.teleop_safety import TeleopSafetyController
from sim_core.config.constants import MILLISECONDS_PER_SECOND
from sim_core.config.models import AppConfig
from sim_core.domain.entities import (
    AuditEvent,
    CameraBundle,
    CameraFrame,
    EpisodeMetadata,
    EpisodeSummary,
    LandingQuality,
    TelemetrySnapshot,
)
from sim_core.domain.enums import AcrobaticTrick, CameraId, EventType, FlightMode
from sim_core.domain.ports import (
    ArUcoDetectorPort,
    EpisodeRecorderPort,
    PhysicsEnginePort,
)
from sim_core.domain.value_objects import ArUcoDetection, SafetyStatus, TeleopCommand


def _utc_now_iso() -> str:
    """Return current UTC time formatted as compact ISO-8601 string."""
    return datetime.now(tz=UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _generate_run_id(mission_name: str, seed: int) -> str:
    """Create a sortable, URL-safe unique episode run identifier."""
    stamp = datetime.now(tz=UTC).strftime("%Y%m%d_%H%M%S_%f")
    return f"{mission_name}_s{seed}_{stamp}"


def _wall_time_ms() -> int:
    """Return current wall-clock Unix timestamp in milliseconds."""
    return int(time.time() * MILLISECONDS_PER_SECOND)


class SimulationRuntime:
    """Manages the decoupled physics loop, camera capture, teleop input, and recording.

    All MuJoCo stepping and rendering execute on a single dedicated thread to satisfy
    OpenGL thread-affinity requirements while isolating control stability from UI
    WebSocket backpressure (NFR-02).
    """

    def __init__(
        self,
        config: AppConfig,
        physics: PhysicsEnginePort,
        detector: ArUcoDetectorPort,
        recorder: EpisodeRecorderPort,
    ) -> None:
        """Initialize the simulation runtime with injected Clean Architecture ports.

        Args:
            config: Validated application configuration.
            physics: Physics engine port implementation.
            detector: ArUco detector and JPEG encoder port implementation.
            recorder: Episode recorder port implementation.
        """
        self._config = config
        self._physics = physics
        self._detector = detector
        self._recorder = recorder
        self._safety = TeleopSafetyController(
            teleop_config=config.simulation.teleop,
            geofence_config=config.simulation.geofence,
            timing_config=config.simulation.timing,
        )
        self._battery = BatterySensorModel(
            battery_config=config.sensors.battery,
            teleop_config=config.simulation.teleop,
            autonomy_budget_s=config.simulation.timing.autonomy_budget_s,
        )
        self._landing_monitor = LandingQualityMonitor(
            landing_config=config.simulation.landing,
            pad_config=config.world.landing_pad,
        )
        self._perf_monitor = RuntimePerformanceMonitor()

        self._control_lock = threading.Lock()
        self._mailbox_lock = threading.Lock()
        self._stop_event = threading.Event()
        self._physics_thread: threading.Thread | None = None
        self._camera_thread: threading.Thread | None = None

        self._seed: int = config.mission.default_seed
        self._run_id: str = _generate_run_id(config.mission.name, self._seed)
        self._requested_cmd: TeleopCommand = TeleopCommand.zero()
        self._last_cmd_monotonic: float = 0.0
        self._estop_active: bool = False
        self._motors_armed: bool = False
        self._pending_reset: tuple[int, bool] | None = None
        self._pending_recording_toggle: bool | None = None

        self._telemetry_seq: int = 0
        self._camera_seq: int = 0
        self._latest_aruco: tuple[ArUcoDetection, ...] = ()
        self._prev_geofence_clamped: bool = False
        self._prev_collided_obstacle: str | None = None
        self._prev_aruco_locked: bool = False
        self._prev_battery_low: bool = False
        self._prev_battery_depleted: bool = False

        self._latest_telemetry: TelemetrySnapshot | None = None
        self._latest_cameras: CameraBundle | None = None
        self._cached_downward_frame: CameraFrame | None = None
        self._last_saved_summary: EpisodeSummary | None = None

        if config.mission.auto_record:
            self._start_recording_internal(sim_time_s=0.0)

        # Populate initial telemetry synchronously; camera thread initializes GL renderers cleanly
        self._publish_initial_state(include_cameras=False)

    def _publish_initial_state(self, include_cameras: bool = True) -> None:
        """Populate initial telemetry (and optionally camera) mailboxes before loops start."""
        state = self._physics.read_drone_state()
        imu = self._physics.read_imu()
        rf = self._physics.read_rangefinder()
        if include_cameras:
            self._capture_cameras_internal(state.sim_time_s)
        elapsed_battery_s = (
            self._config.simulation.timing.autonomy_budget_s - self._battery.remaining_s
        )
        safe_cmd, safety, mode = self._safety.evaluate(
            requested=TeleopCommand.zero(),
            state=state,
            now_monotonic_s=time.monotonic(),
            last_command_monotonic_s=0.0,
            estop_active=self._estop_active,
            flight_time_s=elapsed_battery_s,
            motors_armed=self._motors_armed,
            collided_obstacle=self._physics.read_obstacle_collision(),
        )
        bat_sample = self._battery.read()
        snapshot = TelemetrySnapshot(
            run_id=self._run_id,
            seq=self._telemetry_seq,
            sim_time_s=state.sim_time_s,
            wall_time_ms=_wall_time_ms(),
            budget_remaining_s=bat_sample.remaining_s,
            mode=mode,
            recording=self._recorder.is_recording,
            drone=state,
            imu=imu,
            rangefinder=rf,
            teleop_applied=safe_cmd,
            safety=safety,
            aruco_detections=self._latest_aruco,
            battery=bat_sample,
            last_landing=self._landing_monitor.last_landing,
            performance=self._perf_monitor.snapshot(time.monotonic()),
        )
        with self._mailbox_lock:
            self._latest_telemetry = snapshot

    def start(self) -> None:
        """Start decoupled physics (200 Hz) and camera rendering background threads."""
        if self._physics_thread is not None and self._physics_thread.is_alive():
            return
        self._stop_event.clear()
        self._physics_thread = threading.Thread(
            target=self._run_physics_loop,
            name="citrusguard-physics-loop",
            daemon=True,
        )
        self._camera_thread = threading.Thread(
            target=self._run_camera_loop,
            name="citrusguard-camera-loop",
            daemon=True,
        )
        self._physics_thread.start()
        self._camera_thread.start()

    def stop(self) -> None:
        """Gracefully stop physics and camera loops, finalize active recording, and close."""
        self._stop_event.set()
        if self._physics_thread is not None:
            self._physics_thread.join(timeout=3.0)
            self._physics_thread = None
        if self._camera_thread is not None:
            self._camera_thread.join(timeout=3.0)
            self._camera_thread = None
        if self._recorder.is_recording:
            self._last_saved_summary = self._recorder.finalize_episode()
        self._physics.close()

    def set_teleop(self, command: TeleopCommand) -> None:
        """Update the latest operator teleoperation velocity setpoint."""
        with self._control_lock:
            self._requested_cmd = command
            self._last_cmd_monotonic = time.monotonic()

    def trigger_estop(self) -> None:
        """Latch Emergency Stop immediately and disarm motors."""
        with self._control_lock:
            self._estop_active = True
            self._motors_armed = False
            self._requested_cmd = TeleopCommand.zero()

    def trigger_trick(self, trick: AcrobaticTrick) -> tuple[bool, str]:
        """Trigger an acrobatic 360-degree maneuver if armed and above safe altitude.

        Args:
            trick: Requested acrobatic maneuver (`BACKFLIP`, `ROLL_CCW`, or `ROLL_CW`).

        Returns:
            Tuple of `(accepted, reason)` describing whether the maneuver started.
        """
        with self._control_lock:
            if self._estop_active:
                return (False, "estop_active")
            if not self._motors_armed:
                return (False, "motors_disarmed")
            if self._battery.is_depleted:
                return (False, "battery_depleted")

        state = self._physics.read_drone_state()
        min_alt = self._config.simulation.acrobatics.min_altitude_m
        if state.pose.position.z < min_alt:
            return (False, f"altitude_below_{min_alt:.1f}m")

        started = self._physics.trigger_trick(trick)
        if not started:
            return (False, "trick_already_active")

        self._recorder.record_event(
            AuditEvent(
                sim_time_s=state.sim_time_s,
                wall_time_ms=_wall_time_ms(),
                event_type=EventType.TRICK_EXECUTED,
                message=f"Acrobatic maneuver triggered: {trick.value}.",
                payload={
                    "trick": trick.value,
                    "altitude_m": round(state.pose.position.z, 3),
                },
            )
        )
        return (True, "ok")

    def set_motors_armed(self, armed: bool) -> bool:
        """Arm or disarm UAV propulsion motors.

        Motors cannot be armed while Emergency Stop is latched or the battery is depleted.
        While disarmed, the drone cannot move and the simulated battery does not discharge.

        Args:
            armed: True to start/arm motors, False to stop/disarm motors.

        Returns:
            Resulting `motors_armed` state after applying safety checks.
        """
        with self._control_lock:
            if armed:
                if self._estop_active or self._battery.is_depleted:
                    self._motors_armed = False
                    return False
                if not self._motors_armed:
                    self._motors_armed = True
                    self._recorder.record_event(
                        AuditEvent(
                            sim_time_s=self._physics.read_drone_state().sim_time_s,
                            wall_time_ms=_wall_time_ms(),
                            event_type=EventType.MOTORS_ARMED,
                            message="Motors armed by operator; battery discharge started.",
                            payload={"battery_soc_pct": self._battery.read().soc_pct},
                        )
                    )
                return True

            if self._motors_armed:
                self._motors_armed = False
                self._requested_cmd = TeleopCommand.zero()
                self._recorder.record_event(
                    AuditEvent(
                        sim_time_s=self._physics.read_drone_state().sim_time_s,
                        wall_time_ms=_wall_time_ms(),
                        event_type=EventType.MOTORS_DISARMED,
                        message="Motors disarmed by operator; battery discharge paused.",
                        payload={"battery_soc_pct": self._battery.read().soc_pct},
                    )
                )
            return False

    def request_reset(self, seed: int | None = None, record_episode: bool = False) -> str:
        """Schedule a deterministic simulation reset on the simulation thread.

        Args:
            seed: Optional new integer RNG seed; keeps current seed when omitted.
            record_episode: When True, automatically starts recording the new episode.

        Returns:
            New episode `run_id` assigned to the reset session.
        """
        with self._control_lock:
            next_seed = self._seed if seed is None else seed
            next_run_id = _generate_run_id(self._config.mission.name, next_seed)
            self._seed = next_seed
            self._run_id = next_run_id
            self._estop_active = False
            self._motors_armed = False
            self._requested_cmd = TeleopCommand.zero()
            self._last_cmd_monotonic = 0.0
            self._pending_reset = (next_seed, record_episode)
            return next_run_id

    def set_recording(self, enabled: bool) -> None:
        """Request starting or stopping episode recording on the simulation thread."""
        with self._control_lock:
            self._pending_recording_toggle = enabled

    def step_once_sync(self, now_monotonic_s: float | None = None) -> TelemetrySnapshot:
        """Execute one deterministic physics tick synchronously (useful for tests & CLI).

        Args:
            now_monotonic_s: Optional explicit monotonic timestamp for deterministic testing.

        Returns:
            Newly captured `TelemetrySnapshot`.
        """
        now_mono = time.monotonic() if now_monotonic_s is None else now_monotonic_s
        self._process_pending_controls()

        with self._control_lock:
            requested = self._requested_cmd
            last_cmd_mono = self._last_cmd_monotonic
            estop = self._estop_active
            armed = self._motors_armed
            run_id = self._run_id

        prev_state = self._physics.read_drone_state()
        budget_total = self._config.simulation.timing.autonomy_budget_s
        elapsed_battery_s = budget_total - self._battery.remaining_s
        safe_cmd, safety, mode = self._safety.evaluate(
            requested=requested,
            state=prev_state,
            now_monotonic_s=now_mono,
            last_command_monotonic_s=last_cmd_mono,
            estop_active=estop,
            flight_time_s=elapsed_battery_s,
            motors_armed=armed,
        )

        propulsion_off = safety.estop_active or not safety.motors_armed or self._battery.is_depleted
        next_state = self._physics.step(command=safe_cmd, estop_active=propulsion_off)
        collided_obstacle = self._physics.read_obstacle_collision()
        if collided_obstacle is not None:
            safety = SafetyStatus(
                estop_active=safety.estop_active,
                geofence_clamped=safety.geofence_clamped,
                deadman_expired=safety.deadman_expired,
                budget_exhausted=safety.budget_exhausted,
                motors_armed=safety.motors_armed,
                collision_active=True,
                collided_obstacle=collided_obstacle,
            )
        step_dt = max(0.0, next_state.sim_time_s - prev_state.sim_time_s)
        self._perf_monitor.record_physics_batch(now_mono, step_dt, 1)
        bat_sample = self._battery.step(
            dt_s=step_dt,
            motors_armed=safety.motors_armed,
            altitude_m=next_state.pose.position.z,
            command=safe_cmd,
        )
        if self._battery.is_depleted and armed:
            with self._control_lock:
                self._motors_armed = False

        landing_event = self._landing_monitor.update(next_state)
        if landing_event is not None:
            self._record_landing_event(landing_event)

        imu = self._physics.read_imu()
        rf = self._physics.read_rangefinder()
        active_trick = self._physics.read_active_trick()
        effective_mode = FlightMode.ACRO if active_trick is not None else mode

        self._telemetry_seq += 1
        snapshot = TelemetrySnapshot(
            run_id=run_id,
            seq=self._telemetry_seq,
            sim_time_s=next_state.sim_time_s,
            wall_time_ms=_wall_time_ms(),
            budget_remaining_s=bat_sample.remaining_s,
            mode=effective_mode,
            recording=self._recorder.is_recording,
            drone=next_state,
            imu=imu,
            rangefinder=rf,
            teleop_applied=safe_cmd,
            safety=safety,
            aruco_detections=self._latest_aruco,
            battery=bat_sample,
            last_landing=self._landing_monitor.last_landing,
            performance=self._perf_monitor.snapshot(now_mono),
            active_trick=active_trick.value if active_trick is not None else None,
        )

        self._record_edge_events(snapshot)
        self._recorder.record_sample(snapshot)

        with self._mailbox_lock:
            self._latest_telemetry = snapshot
        return snapshot

    def capture_cameras_sync(self) -> CameraBundle:
        """Render both cameras and update the latest camera mailbox synchronously."""
        sim_time_s = self._physics.read_drone_state().sim_time_s
        return self._capture_cameras_internal(sim_time_s)

    def get_latest_telemetry(self) -> TelemetrySnapshot:
        """Return the most recent immutable `TelemetrySnapshot` from the mailbox."""
        with self._mailbox_lock:
            if self._latest_telemetry is None:
                raise RuntimeError("Telemetry mailbox is not initialized.")
            return self._latest_telemetry

    def get_latest_cameras(self) -> CameraBundle:
        """Return the most recent immutable `CameraBundle` from the mailbox."""
        with self._mailbox_lock:
            if self._latest_cameras is not None:
                return self._latest_cameras
        return self.capture_cameras_sync()

    def get_last_saved_summary(self) -> EpisodeSummary | None:
        """Return the summary of the most recently finalized recorded episode, if any."""
        with self._mailbox_lock:
            return self._last_saved_summary

    def _run_physics_loop(self) -> None:
        """Pure 200 Hz fixed-timestep physics & battery loop isolated from camera rendering."""
        timing = self._config.simulation.timing
        dt = timing.physics_dt_s
        max_substeps = timing.max_catchup_substeps
        telemetry_period = 1.0 / timing.telemetry_rate_hz

        next_step_wall = time.monotonic()
        last_telemetry_wall = 0.0

        while not self._stop_event.is_set():
            now_mono = time.monotonic()
            self._process_pending_controls()

            with self._control_lock:
                requested = self._requested_cmd
                last_cmd_mono = self._last_cmd_monotonic
                estop = self._estop_active
                armed = self._motors_armed
                run_id = self._run_id

            behind_s = now_mono - next_step_wall
            substeps = max(1, min(max_substeps, int(behind_s / dt) + 1))

            next_state = self._physics.read_drone_state()
            safe_cmd = TeleopCommand.zero()
            safety_out = None
            mode_out = None
            bat_sample = self._battery.read()

            batch_sim_dt = 0.0
            for _ in range(substeps):
                prev_state = next_state
                elapsed_battery_s = timing.autonomy_budget_s - self._battery.remaining_s
                safe_cmd, safety_out, mode_out = self._safety.evaluate(
                    requested=requested,
                    state=prev_state,
                    now_monotonic_s=now_mono,
                    last_command_monotonic_s=last_cmd_mono,
                    estop_active=estop,
                    flight_time_s=elapsed_battery_s,
                    motors_armed=armed,
                )
                propulsion_off = (
                    safety_out.estop_active
                    or not safety_out.motors_armed
                    or self._battery.is_depleted
                )
                next_state = self._physics.step(
                    command=safe_cmd, estop_active=propulsion_off
                )
                step_dt = max(0.0, next_state.sim_time_s - prev_state.sim_time_s)
                batch_sim_dt += step_dt
                bat_sample = self._battery.step(
                    dt_s=step_dt,
                    motors_armed=safety_out.motors_armed,
                    altitude_m=next_state.pose.position.z,
                    command=safe_cmd,
                )
                if self._battery.is_depleted and armed:
                    armed = False
                    with self._control_lock:
                        self._motors_armed = False
                landing_event = self._landing_monitor.update(next_state)
                if landing_event is not None:
                    self._record_landing_event(landing_event)
                next_step_wall += dt

            self._perf_monitor.record_physics_batch(time.monotonic(), batch_sim_dt, substeps)

            if now_mono - next_step_wall > dt * max_substeps:
                next_step_wall = now_mono

            if (
                now_mono - last_telemetry_wall >= telemetry_period
                and safety_out is not None
                and mode_out is not None
            ):
                imu = self._physics.read_imu()
                rf = self._physics.read_rangefinder()
                collided_obstacle = self._physics.read_obstacle_collision()
                if collided_obstacle is not None:
                    safety_out = SafetyStatus(
                        estop_active=safety_out.estop_active,
                        geofence_clamped=safety_out.geofence_clamped,
                        deadman_expired=safety_out.deadman_expired,
                        budget_exhausted=safety_out.budget_exhausted,
                        motors_armed=safety_out.motors_armed,
                        collision_active=True,
                        collided_obstacle=collided_obstacle,
                    )
                self._telemetry_seq += 1
                with self._mailbox_lock:
                    aruco_snapshot = self._latest_aruco
                active_trick = self._physics.read_active_trick()
                effective_mode = FlightMode.ACRO if active_trick is not None else mode_out
                snapshot = TelemetrySnapshot(
                    run_id=run_id,
                    seq=self._telemetry_seq,
                    sim_time_s=next_state.sim_time_s,
                    wall_time_ms=_wall_time_ms(),
                    budget_remaining_s=bat_sample.remaining_s,
                    mode=effective_mode,
                    recording=self._recorder.is_recording,
                    drone=next_state,
                    imu=imu,
                    rangefinder=rf,
                    teleop_applied=safe_cmd,
                    safety=safety_out,
                    aruco_detections=aruco_snapshot,
                    battery=bat_sample,
                    last_landing=self._landing_monitor.last_landing,
                    performance=self._perf_monitor.snapshot(now_mono),
                    active_trick=active_trick.value if active_trick is not None else None,
                )
                self._record_edge_events(snapshot)
                self._recorder.record_sample(snapshot)
                with self._mailbox_lock:
                    self._latest_telemetry = snapshot
                last_telemetry_wall = now_mono

            sleep_s = next_step_wall - time.monotonic()
            if sleep_s > 0.0:
                time.sleep(sleep_s)

    def _run_camera_loop(self) -> None:
        """Dedicated offscreen camera + OpenCV ArUco thread isolated from physics stepping."""
        camera_period = 1.0 / self._config.simulation.timing.camera_rate_hz
        while not self._stop_event.is_set():
            tick_start = time.monotonic()
            sim_time_s = self._physics.read_drone_state().sim_time_s
            self._capture_cameras_internal(sim_time_s)
            elapsed = time.monotonic() - tick_start
            sleep_s = camera_period - elapsed
            if sleep_s > 0.0:
                self._stop_event.wait(timeout=sleep_s)

    def _process_pending_controls(self) -> None:
        """Apply any queued reset or recording-toggle commands on the simulation thread."""
        with self._control_lock:
            pending_reset = self._pending_reset
            self._pending_reset = None
            pending_rec = self._pending_recording_toggle
            self._pending_recording_toggle = None

        if pending_reset is not None:
            seed, auto_record = pending_reset
            if self._recorder.is_recording:
                self._recorder.record_event(
                    AuditEvent(
                        sim_time_s=self._physics.read_drone_state().sim_time_s,
                        wall_time_ms=_wall_time_ms(),
                        event_type=EventType.EPISODE_STOPPED,
                        message="Recording stopped due to simulation reset.",
                    )
                )
                summary = self._recorder.finalize_episode()
                with self._mailbox_lock:
                    self._last_saved_summary = summary

            self._physics.reset(seed)
            self._battery.reset()
            self._landing_monitor.reset()
            self._perf_monitor.reset()
            self._telemetry_seq = 0
            self._camera_seq = 0
            self._prev_geofence_clamped = False
            self._prev_collided_obstacle = None
            self._prev_aruco_locked = False
            self._prev_battery_low = False
            self._prev_battery_depleted = False
            if auto_record:
                self._start_recording_internal(sim_time_s=0.0)
                self._recorder.record_event(
                    AuditEvent(
                        sim_time_s=0.0,
                        wall_time_ms=_wall_time_ms(),
                        event_type=EventType.EPISODE_RESET,
                        message="Simulation reset with recording enabled.",
                        payload={"seed": seed},
                    )
                )
            self._publish_initial_state(include_cameras=False)

        if pending_rec is not None:
            sim_time_s = self._physics.read_drone_state().sim_time_s
            if pending_rec and not self._recorder.is_recording:
                with self._control_lock:
                    self._run_id = _generate_run_id(self._config.mission.name, self._seed)
                self._start_recording_internal(sim_time_s=sim_time_s)
            elif not pending_rec and self._recorder.is_recording:
                self._recorder.record_event(
                    AuditEvent(
                        sim_time_s=sim_time_s,
                        wall_time_ms=_wall_time_ms(),
                        event_type=EventType.EPISODE_STOPPED,
                        message="Recording stopped by operator.",
                    )
                )
                summary = self._recorder.finalize_episode()
                with self._mailbox_lock:
                    self._last_saved_summary = summary

    def _start_recording_internal(self, sim_time_s: float) -> None:
        """Start a new episode recording buffer with current metadata."""
        metadata = EpisodeMetadata(
            run_id=self._run_id,
            schema_version=self._config.simulation.schema_version,
            mission_name=self._config.mission.name,
            seed=self._seed,
            config_hash=self._config.config_hash,
            created_at_utc=_utc_now_iso(),
        )
        self._recorder.start_episode(metadata)
        self._recorder.record_event(
            AuditEvent(
                sim_time_s=sim_time_s,
                wall_time_ms=_wall_time_ms(),
                event_type=EventType.EPISODE_STARTED,
                message="Episode recording started.",
                payload={"seed": self._seed, "mission": self._config.mission.name},
            )
        )

    def _capture_cameras_internal(self, sim_time_s: float) -> CameraBundle:
        """Render front camera every tick and downward ArUco camera at configured stride."""
        front_rgb, fw, fh = self._physics.render_camera_rgb(CameraId.FRONT)
        front_jpeg = self._detector.encode_jpeg(front_rgb, fw, fh)

        stride = self._config.simulation.timing.downward_camera_stride
        should_render_down = (
            self._cached_downward_frame is None or self._camera_seq % stride == 0
        )

        if should_render_down:
            down_rgb, dw, dh = self._physics.render_camera_rgb(CameraId.DOWNWARD)
            detections, down_jpeg = self._detector.detect_and_annotate_jpeg(down_rgb, dw, dh)
            down_frame = CameraFrame(
                camera_id=CameraId.DOWNWARD,
                width_px=dw,
                height_px=dh,
                jpeg_bytes=down_jpeg,
                sim_time_s=sim_time_s,
            )
            self._cached_downward_frame = down_frame
        else:
            assert self._cached_downward_frame is not None
            down_frame = self._cached_downward_frame
            with self._mailbox_lock:
                detections = self._latest_aruco

        self._camera_seq += 1
        self._perf_monitor.record_camera_frame(time.monotonic())
        with self._control_lock:
            run_id = self._run_id

        bundle = CameraBundle(
            run_id=run_id,
            seq=self._camera_seq,
            sim_time_s=sim_time_s,
            front=CameraFrame(
                camera_id=CameraId.FRONT,
                width_px=fw,
                height_px=fh,
                jpeg_bytes=front_jpeg,
                sim_time_s=sim_time_s,
            ),
            downward=down_frame,
            aruco_detections=detections,
        )
        with self._mailbox_lock:
            self._latest_aruco = detections
            self._latest_cameras = bundle
        return bundle

    def _record_landing_event(self, quality: LandingQuality) -> None:
        """Emit a structured SOFT_LANDING or HARD_LANDING audit event on touchdown."""
        event_type = (
            EventType.SOFT_LANDING
            if quality.classification == EventType.SOFT_LANDING.value
            else EventType.HARD_LANDING
        )
        pad_label = "on pad" if quality.on_pad else "off pad"
        self._recorder.record_event(
            AuditEvent(
                sim_time_s=quality.sim_time_s,
                wall_time_ms=_wall_time_ms(),
                event_type=event_type,
                message=(
                    f"{quality.classification} ({pad_label}): "
                    f"impact_vz={quality.impact_vz_mps:.2f} m/s, "
                    f"error={quality.landing_error_cm:.1f} cm."
                ),
                payload={
                    "classification": quality.classification,
                    "impact_vz_mps": quality.impact_vz_mps,
                    "landing_error_cm": quality.landing_error_cm,
                    "on_pad": quality.on_pad,
                },
            )
        )

    def _record_edge_events(self, snapshot: TelemetrySnapshot) -> None:
        """Record edge-triggered safety and ArUco lock audit events."""
        if snapshot.safety.geofence_clamped and not self._prev_geofence_clamped:
            self._recorder.record_event(
                AuditEvent(
                    sim_time_s=snapshot.sim_time_s,
                    wall_time_ms=snapshot.wall_time_ms,
                    event_type=EventType.GEOFENCE_CLAMPED,
                    message="Velocity command clamped by geofence boundary.",
                    payload={
                        "x": round(snapshot.drone.pose.position.x, 3),
                        "y": round(snapshot.drone.pose.position.y, 3),
                        "z": round(snapshot.drone.pose.position.z, 3),
                    },
                )
            )
        self._prev_geofence_clamped = snapshot.safety.geofence_clamped

        collided = snapshot.safety.collided_obstacle
        if collided is not None and collided != self._prev_collided_obstacle:
            self._recorder.record_event(
                AuditEvent(
                    sim_time_s=snapshot.sim_time_s,
                    wall_time_ms=snapshot.wall_time_ms,
                    event_type=EventType.COLLISION,
                    message=f"UAV collider contacted obstacle '{collided}'.",
                    payload={
                        "obstacle_id": collided,
                        "x": round(snapshot.drone.pose.position.x, 3),
                        "y": round(snapshot.drone.pose.position.y, 3),
                        "z": round(snapshot.drone.pose.position.z, 3),
                    },
                )
            )
        self._prev_collided_obstacle = collided

        aruco_locked = len(snapshot.aruco_detections) > 0
        if aruco_locked and not self._prev_aruco_locked:
            self._recorder.record_event(
                AuditEvent(
                    sim_time_s=snapshot.sim_time_s,
                    wall_time_ms=snapshot.wall_time_ms,
                    event_type=EventType.ARUCO_LOCKED,
                    message="Downward camera acquired ArUco pad markers.",
                    payload={"count": len(snapshot.aruco_detections)},
                )
            )
        elif not aruco_locked and self._prev_aruco_locked:
            self._recorder.record_event(
                AuditEvent(
                    sim_time_s=snapshot.sim_time_s,
                    wall_time_ms=snapshot.wall_time_ms,
                    event_type=EventType.ARUCO_LOST,
                    message="Downward camera lost ArUco pad lock.",
                )
            )
        self._prev_aruco_locked = aruco_locked

        if snapshot.battery.low_warning and not self._prev_battery_low:
            self._recorder.record_event(
                AuditEvent(
                    sim_time_s=snapshot.sim_time_s,
                    wall_time_ms=snapshot.wall_time_ms,
                    event_type=EventType.BATTERY_LOW,
                    message="Battery reached low warning threshold.",
                    payload={
                        "soc_pct": snapshot.battery.soc_pct,
                        "voltage_v": snapshot.battery.voltage_v,
                    },
                )
            )
        self._prev_battery_low = snapshot.battery.low_warning

        depleted = snapshot.battery.remaining_s <= 0.0
        if depleted and not self._prev_battery_depleted:
            self._recorder.record_event(
                AuditEvent(
                    sim_time_s=snapshot.sim_time_s,
                    wall_time_ms=snapshot.wall_time_ms,
                    event_type=EventType.BATTERY_DEPLETED,
                    message="Battery depleted (0%); motors disarmed.",
                )
            )
        self._prev_battery_depleted = depleted
