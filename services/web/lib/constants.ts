/** Named UI and transport constants preventing magic numbers in the cockpit. */

export const DEFAULT_API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8100";

export const DEFAULT_WS_BASE_URL =
  process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:8100";

export const WS_RECONNECT_DELAY_MS = 1500;
export const TELEOP_HEARTBEAT_INTERVAL_MS = 100;
export const TELEMETRY_HISTORY_MAX_POINTS = 180;
export const TRAIL_MAX_POINTS = 400;
export const RAD_TO_DEG = 180 / Math.PI;
export const REPLAY_TICK_BASE_HZ = 20;
export const REPLAY_SPEED_OPTIONS = [0.5, 1, 2] as const;

export const VIEWPORT_DEFAULTS = {
  fovDeg: 52,
  nearPlaneM: 0.05,
  farPlaneM: 120,
  initialCameraPos: [3.2, 2.8, 3.6] as const,
  followOffset: [-2.6, 1.8, 2.4] as const,
  snapPadCameraPos: [2.2, 2.1, 2.2] as const,
  groundSizeM: 36,
  groundDivisions: 36,
  padTexturePx: 512,
  rotorSpinRadPerFrame: 0.45,
} as const;
