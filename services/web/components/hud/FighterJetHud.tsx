"use client";

import { ArUcoCameraView } from "@/components/cameras/ArUcoCameraView";
import { computeHomeNavigation, normalizeHeadingDeg } from "@/lib/avionics";
import { FULL_CIRCLE_DEG, HUD_CONSTANTS, RAD_TO_DEG } from "@/lib/constants";
import type { CameraBundle, TelemetryFrame } from "@/lib/contracts";

interface FighterJetHudProps {
  cameras: CameraBundle | null;
  telemetry: TelemetryFrame | null;
  expectedMarkerIds: number[];
  padCenter?: [number, number, number];
  padToleranceM?: number;
  latencyMs: number | null;
  wsTeleopConnected: boolean;
  showDownwardPip: boolean;
  onTogglePip: () => void;
}

const CARDINAL_LABELS: Record<number, string> = {
  0: "N",
  90: "E",
  180: "S",
  270: "W",
};

const COMPASS_HALF_SPAN_DEG = 56;

/**
 * Full-stage Fighter-Jet FPV Head-Up Display overlaid over the live Front Camera stream.
 * Renders pitch ladder, roll bank, heading compass tape, airspeed/altitude ladders,
 * velocity vector, tactical alerts, and a toggleable Downward ArUco PiP inset.
 */
export function FighterJetHud({
  cameras,
  telemetry,
  expectedMarkerIds,
  padCenter = [0, 0, 0],
  padToleranceM = 0.55,
  latencyMs,
  wsTeleopConnected,
  showDownwardPip,
  onTogglePip,
}: FighterJetHudProps) {
  const rollDeg = (telemetry?.pose.roll ?? 0) * RAD_TO_DEG;
  const pitchDeg = (telemetry?.pose.pitch ?? 0) * RAD_TO_DEG;
  const yawRad = telemetry?.pose.yaw ?? 0;
  const headingDeg = normalizeHeadingDeg(yawRad);
  const homeNav = computeHomeNavigation(
    telemetry?.pose.x ?? 0,
    telemetry?.pose.y ?? 0,
    yawRad,
    padCenter[0],
    padCenter[1],
    padToleranceM
  );
  const homeClampedRelDeg = Math.max(
    -COMPASS_HALF_SPAN_DEG,
    Math.min(COMPASS_HALF_SPAN_DEG, homeNav.relativeDeg)
  );
  const homeMarkerX = 400 + homeClampedRelDeg * HUD_CONSTANTS.compassPxPerDeg;
  const homeOffScale = Math.abs(homeNav.relativeDeg) > COMPASS_HALF_SPAN_DEG;
  const vx = telemetry?.velocity.vx ?? 0;
  const vy = telemetry?.velocity.vy ?? 0;
  const vz = telemetry?.velocity.vz ?? 0;
  const groundSpeed = Math.hypot(vx, vy);
  const altitudeM = telemetry?.pose.z ?? 0;
  const aglM = telemetry?.rangefinder.distance_m ?? 0;

  const detectedIds = new Set((cameras?.aruco_markers ?? []).map((m) => m.marker_id));
  const estopActive = telemetry?.safety.estop_active ?? false;
  const motorsArmed = telemetry?.safety.motors_armed ?? false;
  const geofenceClamped = telemetry?.safety.geofence_clamped ?? false;
  const collisionActive = telemetry?.safety.collision_active ?? false;
  const collidedObstacle = telemetry?.safety.collided_obstacle ?? null;
  const activeTrick = telemetry?.active_trick ?? null;
  const budgetExhausted = telemetry?.safety.budget_exhausted ?? false;
  const battery = telemetry?.battery;
  const batPct = battery?.soc_pct ?? 100;
  const batV = battery?.voltage_v ?? 12.6;
  const batA = battery?.current_a ?? 0.0;
  const batRem = battery?.remaining_s ?? 60.0;

  const hudColor = estopActive ? "#f87171" : "#6ee7b7";
  const hudDim = estopActive ? "rgba(248,113,113,0.45)" : "rgba(110,231,183,0.42)";

  // Compass ticks every 15 degrees around current heading
  const baseHeadingTick = Math.floor(headingDeg / 15) * 15;
  const compassTicks: number[] = [];
  for (let offset = -60; offset <= 60; offset += 15) {
    compassTicks.push(baseHeadingTick + offset);
  }

  // Speed & Altitude ladder ticks
  const baseSpeed = Math.floor(groundSpeed);
  const speedTicks = [baseSpeed - 2, baseSpeed - 1, baseSpeed, baseSpeed + 1, baseSpeed + 2, baseSpeed + 3].filter(
    (v) => v >= 0
  );
  const baseAlt = Math.floor(altitudeM);
  const altTicks = [baseAlt - 2, baseAlt - 1, baseAlt, baseAlt + 1, baseAlt + 2, baseAlt + 3].filter(
    (v) => v >= 0
  );

  // Flight-path velocity vector offset (pixels)
  const fpmDx = Math.max(-65, Math.min(65, -(telemetry?.teleop_applied.vy_mps ?? 0) * 14));
  const fpmDy = Math.max(-55, Math.min(55, -vz * 18));

  return (
    <div
      className={`relative h-full w-full overflow-hidden rounded-xl border bg-black select-none transition-colors ${
        collisionActive
          ? "border-red-500 shadow-[inset_0_0_24px_rgba(239,68,68,0.4)]"
          : geofenceClamped
            ? "border-amber-400"
            : "border-emerald-300/30"
      }`}
    >
      {/* Live Front FPV Camera Backdrop */}
      {cameras ? (
        <img
          src={`data:image/jpeg;base64,${cameras.front.jpeg_b64}`}
          alt="Front FPV Camera"
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center bg-slate-950 text-slate-400">
          <div className="font-mono text-xs uppercase tracking-widest text-emerald-400">
            Acquiring Optical Feed...
          </div>
          <div className="mt-1 text-[11px] text-slate-500">front_cam @ MuJoCo OSMesa</div>
        </div>
      )}

      {/* Subtle vignette for crisp HUD contrast */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at center, transparent 54%, rgba(2, 6, 23, 0.58) 100%)",
        }}
      />

      {/* Fighter-Jet Vector HUD SVG */}
      <svg
        viewBox="0 0 800 500"
        className="pointer-events-none absolute inset-0 h-full w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <clipPath id="pitch-ladder-clip">
            <rect x="210" y="92" width="380" height="316" />
          </clipPath>
          <clipPath id="compass-clip">
            <rect x="230" y="14" width="340" height="46" />
          </clipPath>
          <clipPath id="speed-tape-clip">
            <rect x="44" y="110" width="90" height="280" />
          </clipPath>
          <clipPath id="alt-tape-clip">
            <rect x="666" y="110" width="92" height="280" />
          </clipPath>
        </defs>

        {/* Top Heading Compass Tape */}
        <g clipPath="url(#compass-clip)">
          <line x1="230" y1="48" x2="570" y2="48" stroke={hudColor} strokeWidth="1.5" />
          {compassTicks.map((rawDeg) => {
            const wrapped = ((rawDeg % FULL_CIRCLE_DEG) + FULL_CIRCLE_DEG) % FULL_CIRCLE_DEG;
            const delta = rawDeg - headingDeg;
            const x = 400 + delta * HUD_CONSTANTS.compassPxPerDeg;
            const label = CARDINAL_LABELS[wrapped] ?? String(wrapped).padStart(3, "0");
            const isMajor = wrapped % 30 === 0;
            return (
              <g key={rawDeg}>
                <line
                  x1={x}
                  y1={48}
                  x2={x}
                  y2={isMajor ? 38 : 42}
                  stroke={hudColor}
                  strokeWidth={isMajor ? 1.8 : 1.1}
                />
                {isMajor && (
                  <text
                    x={x}
                    y={32}
                    textAnchor="middle"
                    fill={hudColor}
                    fontSize="11"
                    fontFamily="monospace"
                    fontWeight="700"
                  >
                    {label}
                  </text>
                )}
              </g>
            );
          })}

          {/* HOME Pad Bearing Diamond on Compass Tape */}
          {!homeNav.isOverPad && (
            <g transform={`translate(${homeMarkerX.toFixed(1)}, 48)`}>
              <polygon
                points="0,-9 5,-3 0,3 -5,-3"
                fill={homeOffScale ? "rgba(250,204,21,0.35)" : "#facc15"}
                stroke="#facc15"
                strokeWidth="1.4"
              />
              <text
                x="0"
                y="-13"
                textAnchor="middle"
                fill="#facc15"
                fontSize="8.5"
                fontFamily="monospace"
                fontWeight="700"
              >
                H
              </text>
            </g>
          )}
        </g>
        {/* Heading Caret & Box */}
        <polygon points="400,50 395,58 405,58" fill={hudColor} />
        <rect
          x="374"
          y="60"
          width="52"
          height="19"
          rx="2"
          fill="rgba(2,6,23,0.65)"
          stroke={hudColor}
          strokeWidth="1.4"
        />
        <text
          x="400"
          y="73"
          textAnchor="middle"
          fill={hudColor}
          fontSize="11.5"
          fontFamily="monospace"
          fontWeight="700"
        >
          {String(Math.round(headingDeg)).padStart(3, "0")}°
        </text>

        {/* Central Pitch Ladder & Artificial Horizon */}
        <g clipPath="url(#pitch-ladder-clip)">
          <g
            transform={`translate(400, 250) rotate(${-rollDeg.toFixed(2)}) translate(0, ${(
              pitchDeg * HUD_CONSTANTS.pitchPxPerDeg
            ).toFixed(2)})`}
          >
            {/* Artificial Horizon Line */}
            <line x1="-155" y1="0" x2="-38" y2="0" stroke={hudColor} strokeWidth="1.8" />
            <line x1="38" y1="0" x2="155" y2="0" stroke={hudColor} strokeWidth="1.8" />

            {/* Pitch Rungs */}
            {HUD_CONSTANTS.pitchRungsDeg.map((deg) => {
              const y = -deg * HUD_CONSTANTS.pitchPxPerDeg;
              const isNeg = deg < 0;
              const dash = isNeg ? "6 4" : undefined;
              const tickDir = isNeg ? -8 : 8;
              return (
                <g key={deg}>
                  <line
                    x1="-92"
                    y1={y}
                    x2="-32"
                    y2={y}
                    stroke={hudColor}
                    strokeWidth="1.4"
                    strokeDasharray={dash}
                  />
                  <line x1="-92" y1={y} x2="-92" y2={y + tickDir} stroke={hudColor} strokeWidth="1.4" />
                  <line
                    x1="32"
                    y1={y}
                    x2="92"
                    y2={y}
                    stroke={hudColor}
                    strokeWidth="1.4"
                    strokeDasharray={dash}
                  />
                  <line x1="92" y1={y} x2="92" y2={y + tickDir} stroke={hudColor} strokeWidth="1.4" />
                  <text
                    x="-102"
                    y={y + 4}
                    textAnchor="end"
                    fill={hudColor}
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    {deg > 0 ? `+${deg}` : deg}
                  </text>
                  <text
                    x="102"
                    y={y + 4}
                    textAnchor="start"
                    fill={hudColor}
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    {deg > 0 ? `+${deg}` : deg}
                  </text>
                </g>
              );
            })}
          </g>
        </g>

        {/* Fixed Boresight Waterline Symbol */}
        <path
          d="M 372 250 L 390 250 L 396 257 L 400 250 L 404 257 L 410 250 L 428 250"
          fill="none"
          stroke={hudColor}
          strokeWidth="2"
        />

        {/* Dynamic Flight Path Velocity Vector */}
        <g transform={`translate(${(400 + fpmDx).toFixed(1)}, ${(250 + fpmDy).toFixed(1)})`}>
          <circle cx="0" cy="0" r="6" fill="none" stroke="#facc15" strokeWidth="1.6" />
          <line x1="-16" y1="0" x2="-6" y2="0" stroke="#facc15" strokeWidth="1.6" />
          <line x1="6" y1="0" x2="16" y2="0" stroke="#facc15" strokeWidth="1.6" />
          <line x1="0" y1="-12" x2="0" y2="-6" stroke="#facc15" strokeWidth="1.6" />
        </g>

        {/* Left Airspeed Tape (m/s) */}
        <g clipPath="url(#speed-tape-clip)">
          <line x1="126" y1="110" x2="126" y2="390" stroke={hudColor} strokeWidth="1.5" />
          {speedTicks.map((spd) => {
            const y = 250 - (spd - groundSpeed) * HUD_CONSTANTS.speedPxPerMps;
            return (
              <g key={spd}>
                <line x1="116" y1={y} x2="126" y2={y} stroke={hudColor} strokeWidth="1.5" />
                <text
                  x="110"
                  y={y + 4}
                  textAnchor="end"
                  fill={hudColor}
                  fontSize="11"
                  fontFamily="monospace"
                >
                  {spd.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* HOME Pad Bearing Diamond on Compass Tape */}
          {!homeNav.isOverPad && (
            <g transform={`translate(${homeMarkerX.toFixed(1)}, 48)`}>
              <polygon
                points="0,-9 5,-3 0,3 -5,-3"
                fill={homeOffScale ? "rgba(250,204,21,0.35)" : "#facc15"}
                stroke="#facc15"
                strokeWidth="1.4"
              />
              <text
                x="0"
                y="-13"
                textAnchor="middle"
                fill="#facc15"
                fontSize="8.5"
                fontFamily="monospace"
                fontWeight="700"
              >
                H
              </text>
            </g>
          )}
        </g>
        <text x="86" y="102" textAnchor="middle" fill={hudColor} fontSize="10" fontFamily="monospace">
          GS m/s
        </text>
        <rect
          x="52"
          y="238"
          width="66"
          height="24"
          rx="2"
          fill="rgba(2,6,23,0.72)"
          stroke={hudColor}
          strokeWidth="1.6"
        />
        <text
          x="85"
          y="254"
          textAnchor="middle"
          fill={hudColor}
          fontSize="12.5"
          fontFamily="monospace"
          fontWeight="700"
        >
          {groundSpeed.toFixed(2)}
        </text>

        {/* Right Altitude Tape (m) */}
        <g clipPath="url(#alt-tape-clip)">
          <line x1="674" y1="110" x2="674" y2="390" stroke={hudColor} strokeWidth="1.5" />
          {altTicks.map((alt) => {
            const y = 250 - (alt - altitudeM) * HUD_CONSTANTS.altitudePxPerM;
            return (
              <g key={alt}>
                <line x1="674" y1={y} x2="684" y2={y} stroke={hudColor} strokeWidth="1.5" />
                <text
                  x="690"
                  y={y + 4}
                  textAnchor="start"
                  fill={hudColor}
                  fontSize="11"
                  fontFamily="monospace"
                >
                  {alt.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* HOME Pad Bearing Diamond on Compass Tape */}
          {!homeNav.isOverPad && (
            <g transform={`translate(${homeMarkerX.toFixed(1)}, 48)`}>
              <polygon
                points="0,-9 5,-3 0,3 -5,-3"
                fill={homeOffScale ? "rgba(250,204,21,0.35)" : "#facc15"}
                stroke="#facc15"
                strokeWidth="1.4"
              />
              <text
                x="0"
                y="-13"
                textAnchor="middle"
                fill="#facc15"
                fontSize="8.5"
                fontFamily="monospace"
                fontWeight="700"
              >
                H
              </text>
            </g>
          )}
        </g>
        <text x="716" y="102" textAnchor="middle" fill={hudColor} fontSize="10" fontFamily="monospace">
          ALT m
        </text>
        <rect
          x="682"
          y="238"
          width="68"
          height="24"
          rx="2"
          fill="rgba(2,6,23,0.72)"
          stroke={hudColor}
          strokeWidth="1.6"
        />
        <text
          x="716"
          y="254"
          textAnchor="middle"
          fill={hudColor}
          fontSize="12.5"
          fontFamily="monospace"
          fontWeight="700"
        >
          {altitudeM.toFixed(2)}
        </text>
        {/* AGL & VSI Opaque Digital Readout Bar (bottom-center, completely clear of PiP & tapes) */}
        <rect
          x="312"
          y="424"
          width="176"
          height="22"
          rx="3"
          fill="rgba(2,6,23,0.84)"
          stroke={hudDim}
          strokeWidth="1.2"
        />
        <text
          x="356"
          y="438.5"
          textAnchor="middle"
          fill="#facc15"
          fontSize="10"
          fontFamily="monospace"
          fontWeight="700"
        >
          AGL {aglM.toFixed(2)}m
        </text>
        <line x1="402" y1="428" x2="402" y2="442" stroke={hudDim} strokeWidth="1" />
        <text
          x="445"
          y="438.5"
          textAnchor="middle"
          fill={hudColor}
          fontSize="10"
          fontFamily="monospace"
          fontWeight="600"
        >
          VSI {vz >= 0 ? "+" : ""}
          {vz.toFixed(2)}
        </text>

        {/* Corner Tactical Brackets */}
        <path d="M 18 42 L 18 18 L 42 18" fill="none" stroke={hudDim} strokeWidth="1.6" />
        <path d="M 758 18 L 782 18 L 782 42" fill="none" stroke={hudDim} strokeWidth="1.6" />
        <path d="M 18 458 L 18 482 L 42 482" fill="none" stroke={hudDim} strokeWidth="1.6" />
        <path d="M 758 482 L 782 482 L 782 458" fill="none" stroke={hudDim} strokeWidth="1.6" />
      </svg>

      {/* Top-Left Flight Telemetry Pill Stack (Mode, Latency, Resolution, Battery) */}
      <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1 text-[10.5px]">
        <div className="flex items-center gap-1.5 rounded bg-black/80 px-2 py-0.5 text-emerald-300 ring-1 ring-emerald-300/35">
          <span className="font-bold">{telemetry?.mode ?? "DISARMED"}</span>
          <span className="text-emerald-300/40">|</span>
          <span>
            WS-CMD: {wsTeleopConnected ? (latencyMs !== null ? `${latencyMs}ms` : "LIVE") : "REST"}
          </span>
          {cameras && (
            <>
              <span className="text-emerald-300/40">|</span>
              <span className="text-sky-300">
                {cameras.front.width_px}x{cameras.front.height_px}
              </span>
            </>
          )}
        </div>
        <div
          className={`rounded px-2 py-0.5 text-[10px] font-bold ring-1 ${
            battery?.low_warning
              ? "bg-red-950/85 text-red-300 ring-red-500/70"
              : "bg-black/80 text-emerald-300 ring-emerald-300/35"
          }`}
        >
          BAT {batPct.toFixed(0)}% • {batV.toFixed(1)}V • {batA.toFixed(1)}A • {batRem.toFixed(1)}s
        </div>
      </div>

      {/* Top-Right RGB ENU Position & HOME Pad Distance Readout */}
      {telemetry && (
        <div className="pointer-events-none absolute right-3 top-3 flex flex-col items-end gap-1">
          <div className="flex items-center gap-2 rounded bg-black/80 px-2.5 py-1 text-[10.5px] font-bold ring-1 ring-emerald-300/30">
            <span className="text-emerald-300/60">POS</span>
            <span className="text-red-400">X {telemetry.pose.x.toFixed(2)}</span>
            <span className="text-emerald-400">Y {telemetry.pose.y.toFixed(2)}</span>
            <span className="text-sky-400">Z {telemetry.pose.z.toFixed(2)}</span>
            <span className="text-emerald-300/50">m</span>
          </div>
          <div
            className={`flex items-center gap-1.5 rounded px-2.5 py-0.5 text-[10px] font-bold ring-1 ${
              homeNav.isOverPad
                ? "bg-emerald-950/85 text-emerald-300 ring-emerald-300/50"
                : "bg-black/80 text-amber-300 ring-amber-400/40"
            }`}
          >
            <span>◆ HOME</span>
            <span>{homeNav.isOverPad ? "ON PAD" : `${homeNav.distanceM.toFixed(1)}m`}</span>
            {!homeNav.isOverPad && (
              <span className="text-amber-300/70">
                {String(Math.round(homeNav.bearingDeg)).padStart(3, "0")}°
              </span>
            )}
          </div>
        </div>
      )}

      {/* Center Alert Banners (Disarmed / E-Stop / Acro / Collision / Geofence / Battery) */}
      {(estopActive ||
        !motorsArmed ||
        activeTrick !== null ||
        collisionActive ||
        geofenceClamped ||
        budgetExhausted) && (
        <div className="pointer-events-none absolute left-1/2 top-20 -translate-x-1/2 space-y-1 text-center font-mono">
          {estopActive && (
            <div className="rounded bg-red-600/90 px-3 py-1 text-xs font-bold tracking-wider text-white shadow">
              EMERGENCY STOP ENGAGED — CLICK RESET TO RE-ARM
            </div>
          )}
          {!estopActive && budgetExhausted && (
            <div className="rounded bg-red-600/90 px-3 py-1 text-xs font-bold tracking-wider text-white shadow">
              BATTERY DEPLETED (0%) — CLICK RESET TO RECHARGE
            </div>
          )}
          {!estopActive && !budgetExhausted && !motorsArmed && (
            <div className="rounded bg-slate-950/85 px-3 py-1 text-xs font-bold tracking-wider text-amber-300 ring-1 ring-amber-400/60 shadow">
              MOTORS DISARMED — PRESS &quot;ARM MOTORS&quot; TO START FLIGHT
            </div>
          )}
          {activeTrick !== null && (
            <div className="rounded bg-sky-500/90 px-3 py-0.5 text-[11px] font-extrabold tracking-widest text-black shadow">
              ACRO: {activeTrick.replace("_", " ")}
            </div>
          )}
          {collisionActive && (
            <div className="rounded bg-red-600/90 px-3 py-0.5 text-[11px] font-bold tracking-wider text-white shadow">
              OBSTACLE COLLISION{collidedObstacle ? ` — ${collidedObstacle.toUpperCase()}` : ""}
            </div>
          )}
          {geofenceClamped && (
            <div className="rounded bg-amber-500/85 px-2.5 py-0.5 text-[11px] font-bold text-slate-950">
              GEOFENCE BOUNDARY CLAMP
            </div>
          )}
        </div>
      )}

      {/* Bottom-Left Controls Hint */}
      <div className="pointer-events-none absolute bottom-3 left-3 rounded bg-slate-950/75 px-2.5 py-1 font-mono text-[10px] text-emerald-300/90 ring-1 ring-emerald-500/30">
        [WASD] Move • [SPACE/R] Climb • [F] Descend • [Q/E] Yaw • [Z/X/C] Acro • [ESC] E-STOP
      </div>

      {/* Bottom-Right Downward ArUco Camera Picture-in-Picture (Vector Overlay) */}
      <div className="absolute bottom-3 right-3 flex flex-col items-end gap-1.5">
        <button
          type="button"
          onClick={onTogglePip}
          className="rounded border border-emerald-300/40 bg-black/85 px-2 py-0.5 font-mono text-[10px] text-emerald-300 hover:bg-emerald-300/15"
        >
          {showDownwardPip ? "Hide Down Cam" : "Show ArUco Cam"} ({detectedIds.size}/
          {expectedMarkerIds.length})
        </button>

        {showDownwardPip && (
          <div className="flex h-40 w-52 flex-col overflow-hidden rounded-lg border border-emerald-300/40 bg-black shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-emerald-300/20 bg-cockpit-panel px-2 py-0.5 font-mono text-[9px] text-emerald-300">
              <span>DOWNWARD ARUCO</span>
              <div className="flex gap-1">
                {expectedMarkerIds.map((id) => (
                  <span
                    key={id}
                    className={`rounded px-1 ${
                      detectedIds.has(id)
                        ? "bg-emerald-300/25 text-emerald-300"
                        : "bg-black text-emerald-300/30"
                    }`}
                  >
                    {id}
                  </span>
                ))}
              </div>
            </div>
            <div className="min-h-0 flex-1">
              <ArUcoCameraView
                frame={cameras?.downward ?? null}
                markers={cameras?.aruco_markers ?? []}
                expectedMarkerIds={expectedMarkerIds}
                compact
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
