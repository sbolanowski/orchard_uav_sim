/**
 * Pure avionics and coordinate-frame transformation utilities shared across HUD, PFD,
 * Digital Twin 3D rendering, and Vitest unit tests.
 */

import { FULL_CIRCLE_DEG, RAD_TO_DEG } from "@/lib/constants";

const HALF_CIRCLE_DEG = 180;
const NORTH_ENU_OFFSET_DEG = 90;
const DEFAULT_PAD_TOLERANCE_M = 0.55;
const DEFAULT_MAX_PFD_PITCH_DEG = 45;

export interface HomeNavigationMetrics {
  /** Horizontal Euclidean distance from UAV to landing pad center in meters. */
  distanceM: number;
  /** True aviation compass bearing from UAV to pad in `[0, 360)` (0°=North, 90°=East). */
  bearingDeg: number;
  /** Signed relative bearing from current UAV nose heading in `[-180, +180]`. */
  relativeDeg: number;
  /** True when horizontal distance is within the configured pad tolerance radius. */
  isOverPad: boolean;
}

/**
 * Convert World ENU yaw in radians (`0 = East (+X)`, CCW positive) into standard
 * aviation compass heading in `[0, 360)` degrees (`0° = North (+Y)`, CW positive).
 */
export function normalizeHeadingDeg(yawRad: number): number {
  const raw = NORTH_ENU_OFFSET_DEG - yawRad * RAD_TO_DEG;
  return ((raw % FULL_CIRCLE_DEG) + FULL_CIRCLE_DEG) % FULL_CIRCLE_DEG;
}

/**
 * Wrap any signed angular difference in degrees into the shortest-turn range `[-180, +180]`.
 */
export function wrapSignedAngleDeg(angleDeg: number): number {
  const wrapped = ((angleDeg + HALF_CIRCLE_DEG) % FULL_CIRCLE_DEG + FULL_CIRCLE_DEG) % FULL_CIRCLE_DEG;
  return wrapped - HALF_CIRCLE_DEG;
}

/**
 * Compute horizontal distance, true compass bearing, and nose-relative bearing
 * from the UAV's current World ENU `(x, y)` position to the landing pad `(padX, padY)`.
 */
export function computeHomeNavigation(
  xM: number,
  yM: number,
  yawRad: number,
  padXM = 0,
  padYM = 0,
  padToleranceM = DEFAULT_PAD_TOLERANCE_M
): HomeNavigationMetrics {
  const dx = padXM - xM;
  const dy = padYM - yM;
  const distanceM = Math.hypot(dx, dy);
  const headingDeg = normalizeHeadingDeg(yawRad);

  if (distanceM < 1e-4) {
    return {
      distanceM: 0,
      bearingDeg: headingDeg,
      relativeDeg: 0,
      isOverPad: true,
    };
  }

  // World ENU vector (dx=East, dy=North) -> aviation bearing (0°=North, clockwise)
  const bearingRaw = Math.atan2(dx, dy) * RAD_TO_DEG;
  const bearingDeg = ((bearingRaw % FULL_CIRCLE_DEG) + FULL_CIRCLE_DEG) % FULL_CIRCLE_DEG;
  const relativeDeg = wrapSignedAngleDeg(bearingDeg - headingDeg);

  return {
    distanceM,
    bearingDeg,
    relativeDeg,
    isOverPad: distanceM <= padToleranceM,
  };
}

/**
 * Map World ENU coordinates `(x=East, y=North, z=Up)` into Three.js right-handed
 * Y-up scene coordinates `(X=East, Y=Up, Z=South)`.
 */
export function enuToThreeCoords(x: number, y: number, z: number): [number, number, number] {
  return [x, z, y === 0 ? 0 : -y];
}

/**
 * Map a unit orientation quaternion `(qw, qx, qy, qz)` from World ENU into Three.js
 * Y-up quaternion format `(x, y, z, w)` for singularity-free 360-degree flips & rolls.
 */
export function enuQuaternionToThree(
  qw: number,
  qx: number,
  qy: number,
  qz: number
): [number, number, number, number] {
  return [qx, qz, qy === 0 ? 0 : -qy, qw];
}

/** Clamp PFD pitch display angle symmetrically to `[-maxDeg, +maxDeg]`. */
export function clampPitchDeg(pitchDeg: number, maxDeg = DEFAULT_MAX_PFD_PITCH_DEG): number {
  return Math.max(-maxDeg, Math.min(maxDeg, pitchDeg));
}
