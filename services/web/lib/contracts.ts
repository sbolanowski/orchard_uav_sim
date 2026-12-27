/**
 * Strict TypeScript contracts mirroring `services/api/schemas.py`.
 * Every field name and unit matches the backend Pydantic v2 specification.
 */

export interface HealthResponse {
  status: string;
  service: string;
  sim_mode: "live" | "replay" | string;
  sim_core_reachable: boolean;
  mission_name: string;
  config_hash: string;
}

export interface PublicConfig {
  schema_version: string;
  config_hash: string;
  mission_name: string;
  phase: number;
  default_seed: number;
  sim_mode: "live" | "replay" | string;
  timing: {
    physics_dt_s: number;
    telemetry_rate_hz: number;
    camera_rate_hz: number;
    autonomy_budget_s: number;
    teleop_deadman_timeout_s: number;
  };
  teleop: {
    max_linear_vel_xy_mps: number;
    max_linear_vel_z_mps: number;
    max_yaw_rate_radps: number;
    default_speed_scale: number;
    min_speed_scale: number;
    max_speed_scale: number;
  };
  geofence: {
    min_x_m: number;
    max_x_m: number;
    min_y_m: number;
    max_y_m: number;
    min_z_m: number;
    max_z_m: number;
  };
  landing_pad: {
    size_m: number;
    thickness_m: number;
    center_m: [number, number, number];
    landing_tolerance_radius_m: number;
    aruco_marker_ids: number[];
    marker_offset_ratio: number;
    marker_size_ratio: number;
  };
  cameras: {
    front: { width_px: number; height_px: number; fovy_deg: number };
    downward: { width_px: number; height_px: number; fovy_deg: number };
  };
  battery?: {
    cell_count: number;
    full_voltage_v: number;
    nominal_voltage_v: number;
    empty_voltage_v: number;
    low_battery_pct: number;
    critical_battery_pct: number;
  };
  orchard?: {
    lemon_radius_m: number;
    phase0_trees: TreePlacementConfig[];
  };
}

export interface TreePlacementConfig {
  tree_id: string;
  x_m: number;
  y_m: number;
  trunk_height_m: number;
  trunk_radius_m: number;
  canopy_radius_m: number;
  lemon_count: number;
  rotation_rad: number;
}

export type AcrobaticTrickName = "BACKFLIP" | "ROLL_CCW" | "ROLL_CW";

export interface Pose3D {
  x: number;
  y: number;
  z: number;
  roll: number;
  pitch: number;
  yaw: number;
  qw: number;
  qx: number;
  qy: number;
  qz: number;
}

export interface Velocity3D {
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
}

export interface ImuData {
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
}

export interface RangefinderData {
  distance_m: number;
  valid: boolean;
}

export interface TeleopCommandPayload {
  vx_mps: number;
  vy_mps: number;
  vz_mps: number;
  yaw_rate_radps: number;
}

export interface SafetyFlags {
  estop_active: boolean;
  geofence_clamped: boolean;
  deadman_expired: boolean;
  budget_exhausted: boolean;
  motors_armed: boolean;
  collision_active: boolean;
  collided_obstacle: string | null;
}

export interface BatteryData {
  soc_pct: number;
  voltage_v: number;
  current_a: number;
  remaining_s: number;
  low_warning: boolean;
  critical: boolean;
}

export interface ArUcoMarkerSummary {
  marker_id: number;
  center_px: [number, number];
  corners_px?: [number, number][];
  corner_count: number;
}

export interface LandingQualityData {
  classification: string;
  impact_vz_mps: number;
  landing_error_cm: number;
  on_pad: boolean;
  sim_time_s: number;
}

export interface PerformanceData {
  sim_rtf: number;
  physics_hz: number;
  camera_fps: number;
}

export interface TelemetryFrame {
  run_id: string;
  seq: number;
  sim_time_s: number;
  wall_time_ms: number;
  budget_remaining_s: number;
  mode: string;
  recording: boolean;
  pose: Pose3D;
  velocity: Velocity3D;
  imu: ImuData;
  rangefinder: RangefinderData;
  teleop_applied: TeleopCommandPayload;
  safety: SafetyFlags;
  battery: BatteryData;
  last_landing: LandingQualityData | null;
  performance: PerformanceData;
  active_trick: string | null;
  aruco_markers: ArUcoMarkerSummary[];
}

export interface CameraFramePayload {
  camera_id: string;
  width_px: number;
  height_px: number;
  jpeg_b64: string;
}

export interface CameraBundle {
  run_id: string;
  seq: number;
  sim_time_s: number;
  front: CameraFramePayload;
  downward: CameraFramePayload;
  aruco_markers: ArUcoMarkerSummary[];
}

export interface EpisodeSummary {
  run_id: string;
  schema_version: string;
  mission_name: string;
  seed: number;
  config_hash: string;
  created_at_utc: string;
  duration_s: number;
  sample_count: number;
  event_count: number;
  max_altitude_m: number;
  estop_triggered: boolean;
  aruco_frames_with_lock: number;
  landing_classification: string | null;
  landing_impact_vz_mps: number | null;
  landing_error_cm: number | null;
  landed_on_pad: boolean | null;
}

export interface AuditEvent {
  sim_time_s: number;
  wall_time_ms: number;
  event_type: string;
  message: string;
  payload: Record<string, string | number | boolean>;
}

export interface ReplayRow {
  seq: number;
  sim_time_s: number;
  wall_time_ms: number;
  budget_remaining_s: number;
  mode: string;
  x: number;
  y: number;
  z: number;
  roll: number;
  pitch: number;
  yaw: number;
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
  imu_ax: number;
  imu_ay: number;
  imu_az: number;
  imu_gx: number;
  imu_gy: number;
  imu_gz: number;
  rangefinder_m: number;
  rangefinder_valid: boolean;
  cmd_vx: number;
  cmd_vy: number;
  cmd_vz: number;
  cmd_yaw_rate: number;
  estop_active: boolean;
  motors_armed?: boolean;
  geofence_clamped: boolean;
  battery_soc_pct?: number;
  battery_voltage_v?: number;
  battery_current_a?: number;
  aruco_count: number;
  aruco_ids_json: string;
}

export interface EpisodeDetail {
  summary: EpisodeSummary;
  telemetry: ReplayRow[];
  events: AuditEvent[];
}

/** Convert a flat Parquet replay row into the unified `TelemetryFrame` contract. */
export function replayRowToTelemetryFrame(
  runId: string,
  row: ReplayRow
): TelemetryFrame {
  let markerIds: number[] = [];
  try {
    const parsed: unknown = JSON.parse(row.aruco_ids_json || "[]");
    if (Array.isArray(parsed)) {
      markerIds = parsed.filter((v): v is number => typeof v === "number");
    }
  } catch {
    markerIds = [];
  }

  return {
    run_id: runId,
    seq: row.seq,
    sim_time_s: row.sim_time_s,
    wall_time_ms: row.wall_time_ms,
    budget_remaining_s: row.budget_remaining_s,
    mode: row.mode,
    recording: false,
    pose: {
      x: row.x,
      y: row.y,
      z: row.z,
      roll: row.roll,
      pitch: row.pitch,
      yaw: row.yaw,
      qw: 1,
      qx: 0,
      qy: 0,
      qz: 0,
    },
    velocity: {
      vx: row.vx,
      vy: row.vy,
      vz: row.vz,
      wx: row.wx,
      wy: row.wy,
      wz: row.wz,
    },
    imu: {
      ax: row.imu_ax,
      ay: row.imu_ay,
      az: row.imu_az,
      gx: row.imu_gx,
      gy: row.imu_gy,
      gz: row.imu_gz,
    },
    rangefinder: {
      distance_m: row.rangefinder_m,
      valid: row.rangefinder_valid,
    },
    teleop_applied: {
      vx_mps: row.cmd_vx,
      vy_mps: row.cmd_vy,
      vz_mps: row.cmd_vz,
      yaw_rate_radps: row.cmd_yaw_rate,
    },
    safety: {
      estop_active: row.estop_active,
      geofence_clamped: row.geofence_clamped,
      deadman_expired: false,
      budget_exhausted: row.budget_remaining_s <= 0,
      motors_armed: row.motors_armed ?? true,
      collision_active: false,
      collided_obstacle: null,
    },
    battery: {
      soc_pct: row.battery_soc_pct ?? Math.max(0, Math.min(100, (row.budget_remaining_s / 60) * 100)),
      voltage_v: row.battery_voltage_v ?? 11.8,
      current_a: row.battery_current_a ?? 0,
      remaining_s: row.budget_remaining_s,
      low_warning: (row.battery_soc_pct ?? 100) <= 20,
      critical: (row.battery_soc_pct ?? 100) <= 12,
    },
    last_landing: null,
    performance: {
      sim_rtf: 1.0,
      physics_hz: 0,
      camera_fps: 0,
    },
    active_trick: null,
    aruco_markers: markerIds.map((id) => ({
      marker_id: id,
      center_px: [0, 0] as [number, number],
      corner_count: 4,
    })),
  };
}
