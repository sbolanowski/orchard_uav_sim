/** Named UI, avionics, and transport constants preventing magic numbers in the cockpit. */

export const DEFAULT_API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8100";

export const DEFAULT_WS_BASE_URL =
  process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:8100";

export const WS_RECONNECT_DELAY_MS = 1000;
export const TELEOP_HEARTBEAT_INTERVAL_MS = 40;
export const TELEMETRY_HISTORY_MAX_POINTS = 220;
export const TRAIL_MAX_POINTS = 500;
export const RAD_TO_DEG = 180 / Math.PI;
export const FULL_CIRCLE_DEG = 360;
export const REPLAY_TICK_BASE_HZ = 25;
export const REPLAY_SPEED_OPTIONS = [0.5, 1, 2] as const;

export const TAKEOFF_ASSIST_DURATION_MS = 1100;
export const TAKEOFF_ASSIST_VZ_MPS = 1.4;

export const HUD_CONSTANTS = {
  pitchPxPerDeg: 4.5,
  compassPxPerDeg: 3.4,
  speedPxPerMps: 28,
  altitudePxPerM: 32,
  pitchRungsDeg: [-45, -30, -20, -10, 10, 20, 30, 45] as const,
} as const;

export const VIEWPORT_DEFAULTS = {
  fovDeg: 52,
  nearPlaneM: 0.05,
  farPlaneM: 140,
  initialCameraPos: [4.2, 3.4, 4.8] as const,
  followOffset: [-2.8, 1.9, 2.5] as const,
  snapPadCameraPos: [2.4, 2.2, 2.4] as const,
  topDownCameraPos: [0.01, 11.5, 0.01] as const,
  groundSizeM: 40,
  groundDivisions: 40,
  padTexturePx: 512,
  rotorSpinRadPerFrame: 0.55,
} as const;
