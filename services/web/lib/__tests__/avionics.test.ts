import { describe, expect, it } from "vitest";

import {
  clampPitchDeg,
  computeHomeNavigation,
  enuQuaternionToThree,
  enuToThreeCoords,
  normalizeHeadingDeg,
  wrapSignedAngleDeg,
} from "@/lib/avionics";
import { replayRowToTelemetryFrame, type ReplayRow } from "@/lib/contracts";

describe("avionics coordinate and heading math", () => {
  it("converts World ENU yaw radians to aviation compass headings [0, 360)", () => {
    expect(normalizeHeadingDeg(0)).toBeCloseTo(90, 5); // East
    expect(normalizeHeadingDeg(Math.PI / 2)).toBeCloseTo(0, 5); // North
    expect(normalizeHeadingDeg(Math.PI)).toBeCloseTo(270, 5); // West
    expect(normalizeHeadingDeg(-Math.PI / 2)).toBeCloseTo(180, 5); // South
    expect(normalizeHeadingDeg(5 * Math.PI / 2)).toBeCloseTo(0, 5); // Multi-turn wrap
  });

  it("wraps signed angular differences into [-180, +180]", () => {
    expect(wrapSignedAngleDeg(0)).toBeCloseTo(0, 5);
    expect(wrapSignedAngleDeg(190)).toBeCloseTo(-170, 5);
    expect(wrapSignedAngleDeg(-190)).toBeCloseTo(170, 5);
    expect(wrapSignedAngleDeg(360)).toBeCloseTo(0, 5);
  });

  it("computes HOME pad distance, bearing, relative heading, and on-pad state", () => {
    // Directly over pad
    const atOrigin = computeHomeNavigation(0, 0, 0);
    expect(atOrigin.distanceM).toBe(0);
    expect(atOrigin.isOverPad).toBe(true);
    expect(atOrigin.relativeDeg).toBe(0);

    // 4 m East of pad facing East (yaw=0 -> heading=90°): Home is West (270°), ±180° behind
    const eastFacingEast = computeHomeNavigation(4, 0, 0);
    expect(eastFacingEast.distanceM).toBeCloseTo(4, 5);
    expect(eastFacingEast.bearingDeg).toBeCloseTo(270, 5);
    expect(Math.abs(eastFacingEast.relativeDeg)).toBeCloseTo(180, 5);
    expect(eastFacingEast.isOverPad).toBe(false);

    // 3 m South of pad facing East (heading=90°): Home is North (0°), 90° to the left (-90°)
    const southFacingEast = computeHomeNavigation(0, -3, 0);
    expect(southFacingEast.distanceM).toBeCloseTo(3, 5);
    expect(southFacingEast.bearingDeg).toBeCloseTo(0, 5);
    expect(southFacingEast.relativeDeg).toBeCloseTo(-90, 5);
  });

  it("maps World ENU (x=East, y=North, z=Up) into Three.js Y-up (x, z, -y)", () => {
    expect(enuToThreeCoords(2.5, 4.0, 1.8)).toEqual([2.5, 1.8, -4.0]);
  });

  it("maps ENU unit quaternions (w,x,y,z) into Three.js (x,z,-y,w) without gimbal lock", () => {
    // 90° pitch up (backflip midpoint): ENU (w=cos(-45°), x=0, y=sin(-45°), z=0)
    const s = Math.SQRT1_2;
    expect(enuQuaternionToThree(s, 0, -s, 0)).toEqual([0, 0, s, s]);
    // 90° CW roll: ENU (w=cos(45°), x=sin(45°), y=0, z=0) -> Three.js +X rotation
    expect(enuQuaternionToThree(s, s, 0, 0)).toEqual([s, 0, 0, s]);
  });

  it("clamps PFD pitch angles symmetrically to ±45 degrees by default", () => {
    expect(clampPitchDeg(12.5)).toBe(12.5);
    expect(clampPitchDeg(68)).toBe(45);
    expect(clampPitchDeg(-72)).toBe(-45);
  });
});

describe("replayRowToTelemetryFrame contract adapter", () => {
  it("converts a flat Parquet replay row into a valid TelemetryFrame with ArUco parsing", () => {
    const row: ReplayRow = {
      seq: 12,
      sim_time_s: 3.5,
      wall_time_ms: 1700000000000,
      budget_remaining_s: 56.5,
      mode: "TELEOP",
      x: 1.0,
      y: -2.0,
      z: 3.0,
      roll: 0.05,
      pitch: -0.04,
      yaw: 0.5,
      vx: 0.2,
      vy: 0.1,
      vz: 0.0,
      wx: 0,
      wy: 0,
      wz: 0,
      imu_ax: 0,
      imu_ay: 0,
      imu_az: 9.81,
      imu_gx: 0,
      imu_gy: 0,
      imu_gz: 0,
      rangefinder_m: 2.95,
      rangefinder_valid: true,
      cmd_vx: 0.2,
      cmd_vy: 0.1,
      cmd_vz: 0,
      cmd_yaw_rate: 0,
      estop_active: false,
      motors_armed: true,
      geofence_clamped: false,
      battery_soc_pct: 94.2,
      battery_voltage_v: 12.3,
      battery_current_a: 12.1,
      aruco_count: 2,
      aruco_ids_json: "[0, 3]",
    };

    const frame = replayRowToTelemetryFrame("demo_run", row);
    expect(frame.run_id).toBe("demo_run");
    expect(frame.pose).toEqual({
      x: 1.0,
      y: -2.0,
      z: 3.0,
      roll: 0.05,
      pitch: -0.04,
      yaw: 0.5,
      qw: 1,
      qx: 0,
      qy: 0,
      qz: 0,
    });
    expect(frame.aruco_markers.map((m) => m.marker_id)).toEqual([0, 3]);
    expect(frame.safety.collision_active).toBe(false);
    expect(frame.performance.sim_rtf).toBe(1.0);
  });

  it("handles malformed aruco_ids_json gracefully without throwing", () => {
    const malformed = {
      seq: 1,
      sim_time_s: 0.1,
      wall_time_ms: 1700000000000,
      budget_remaining_s: 60,
      mode: "IDLE",
      x: 0,
      y: 0,
      z: 0.15,
      roll: 0,
      pitch: 0,
      yaw: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      wx: 0,
      wy: 0,
      wz: 0,
      imu_ax: 0,
      imu_ay: 0,
      imu_az: 9.81,
      imu_gx: 0,
      imu_gy: 0,
      imu_gz: 0,
      rangefinder_m: 0.15,
      rangefinder_valid: true,
      cmd_vx: 0,
      cmd_vy: 0,
      cmd_vz: 0,
      cmd_yaw_rate: 0,
      estop_active: false,
      geofence_clamped: false,
      aruco_count: 0,
      aruco_ids_json: "not-valid-json",
    } satisfies ReplayRow;

    const frame = replayRowToTelemetryFrame("broken_json", malformed);
    expect(frame.aruco_markers).toEqual([]);
  });
});
