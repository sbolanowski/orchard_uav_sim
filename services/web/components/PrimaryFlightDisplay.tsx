"use client";

import { FULL_CIRCLE_DEG, RAD_TO_DEG } from "@/lib/constants";
import type { TelemetryFrame } from "@/lib/contracts";

interface PrimaryFlightDisplayProps {
  telemetry: TelemetryFrame | null;
}

const BANK_TICKS_DEG = [-45, -30, -20, -10, 0, 10, 20, 30, 45] as const;
const PFD_PITCH_PX_PER_DEG = 3.2;

/**
 * Aviation-grade Primary Flight Display (PFD):
 * Sky/Ground Artificial Horizon, Bank-Angle Arc, Speed/Altitude/VSI Digital Ribbons,
 * and a rotating Horizontal Situation Indicator (HSI) Compass Rose below.
 */
export function PrimaryFlightDisplay({ telemetry }: PrimaryFlightDisplayProps) {
  const rollDeg = (telemetry?.pose.roll ?? 0) * RAD_TO_DEG;
  const pitchDeg = (telemetry?.pose.pitch ?? 0) * RAD_TO_DEG;
  const headingDeg =
    (((90 - (telemetry?.pose.yaw ?? 0) * RAD_TO_DEG) % FULL_CIRCLE_DEG) + FULL_CIRCLE_DEG) %
    FULL_CIRCLE_DEG;

  const gs = Math.hypot(telemetry?.velocity.vx ?? 0, telemetry?.velocity.vy ?? 0);
  const alt = telemetry?.pose.z ?? 0;
  const vsi = telemetry?.velocity.vz ?? 0;
  const slipOffset = Math.max(-14, Math.min(14, (telemetry?.imu.ay ?? 0) * 3.5));

  return (
    <section className="flex flex-col rounded-xl border border-cockpit-border bg-slate-950 p-2.5">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-sky-300">
          Primary Flight Display (PFD)
        </span>
        <span className="font-mono text-[10px] text-slate-400">
          R {rollDeg.toFixed(1)}° • P {pitchDeg.toFixed(1)}°
        </span>
      </div>

      <svg viewBox="0 0 340 285" className="w-full select-none">
        <defs>
          <clipPath id="pfd-horizon-clip">
            <rect x="64" y="18" width="212" height="162" rx="14" />
          </clipPath>
          <linearGradient id="pfd-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0369a1" />
            <stop offset="100%" stopColor="#38bdf8" />
          </linearGradient>
          <linearGradient id="pfd-ground" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#92400e" />
            <stop offset="100%" stopColor="#451a03" />
          </linearGradient>
        </defs>

        {/* Attitude Indicator Sky / Ground Ball */}
        <g clipPath="url(#pfd-horizon-clip)">
          <g
            transform={`translate(170, 99) rotate(${-rollDeg.toFixed(2)}) translate(0, ${(
              pitchDeg * PFD_PITCH_PX_PER_DEG
            ).toFixed(2)})`}
          >
            <rect x="-240" y="-240" width="480" height="240" fill="url(#pfd-sky)" />
            <rect x="-240" y="0" width="480" height="240" fill="url(#pfd-ground)" />
            <line x1="-240" y1="0" x2="240" y2="0" stroke="#f8fafc" strokeWidth="2" />

            {[-20, -10, -5, 5, 10, 20].map((deg) => {
              const y = -deg * PFD_PITCH_PX_PER_DEG;
              const halfW = deg % 10 === 0 ? 30 : 14;
              return (
                <g key={deg}>
                  <line x1={-halfW} y1={y} x2={halfW} y2={y} stroke="#f8fafc" strokeWidth="1.4" />
                  {deg % 10 === 0 && (
                    <>
                      <text
                        x={-halfW - 4}
                        y={y + 3}
                        textAnchor="end"
                        fill="#f8fafc"
                        fontSize="8.5"
                        fontFamily="monospace"
                      >
                        {Math.abs(deg)}
                      </text>
                      <text
                        x={halfW + 4}
                        y={y + 3}
                        textAnchor="start"
                        fill="#f8fafc"
                        fontSize="8.5"
                        fontFamily="monospace"
                      >
                        {Math.abs(deg)}
                      </text>
                    </>
                  )}
                </g>
              );
            })}
          </g>

          {/* Top Roll Bank Scale Arc */}
          <path
            d="M 114 48 A 74 74 0 0 1 226 48"
            fill="none"
            stroke="#e2e8f0"
            strokeWidth="1.2"
          />
          {BANK_TICKS_DEG.map((ang) => {
            const rad = ((ang - 90) * Math.PI) / 180;
            const r1 = 74;
            const r2 = ang === 0 || Math.abs(ang) === 30 ? 82 : 79;
            return (
              <line
                key={ang}
                x1={170 + Math.cos(rad) * r1}
                y1={99 + Math.sin(rad) * r1}
                x2={170 + Math.cos(rad) * r2}
                y2={99 + Math.sin(rad) * r2}
                stroke="#f8fafc"
                strokeWidth="1.4"
              />
            );
          })}
          {/* Rotating Roll Pointer + Slip Indicator */}
          <g transform={`translate(170, 99) rotate(${-rollDeg.toFixed(2)})`}>
            <polygon points="0,-73 -5,-64 5,-64" fill="#facc15" />
            <rect
              x={-6 + slipOffset}
              y="-62"
              width="12"
              height="3.5"
              fill="#facc15"
              rx="1"
            />
          </g>

          {/* Fixed Aircraft Attitude Chevron */}
          <path
            d="M 122 99 L 154 99 L 154 106 M 218 99 L 186 99 L 186 106"
            fill="none"
            stroke="#facc15"
            strokeWidth="2.8"
          />
          <rect x="167" y="96" width="6" height="6" fill="#facc15" />
        </g>

        {/* Attitude Bezel Border */}
        <rect
          x="64"
          y="18"
          width="212"
          height="162"
          rx="14"
          fill="none"
          stroke="#334155"
          strokeWidth="2"
        />

        {/* Left Airspeed Ribbon */}
        <rect x="6" y="18" width="52" height="162" rx="6" fill="#0f172a" stroke="#1e293b" />
        <text x="32" y="33" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
          GS
        </text>
        <rect x="10" y="86" width="44" height="24" rx="3" fill="#020617" stroke="#38bdf8" />
        <text
          x="32"
          y="102"
          textAnchor="middle"
          fill="#38bdf8"
          fontSize="11.5"
          fontFamily="monospace"
          fontWeight="700"
        >
          {gs.toFixed(1)}
        </text>
        <text x="32" y="170" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="monospace">
          m/s
        </text>

        {/* Right Altitude & VSI Ribbon */}
        <rect x="282" y="18" width="52" height="162" rx="6" fill="#0f172a" stroke="#1e293b" />
        <text x="308" y="33" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="monospace">
          ALT
        </text>
        <rect x="286" y="86" width="44" height="24" rx="3" fill="#020617" stroke="#34d399" />
        <text
          x="308"
          y="102"
          textAnchor="middle"
          fill="#34d399"
          fontSize="11.5"
          fontFamily="monospace"
          fontWeight="700"
        >
          {alt.toFixed(1)}
        </text>
        {/* Vertical Speed Bar */}
        <line x1="292" y1="128" x2="324" y2="128" stroke="#334155" strokeWidth="1" />
        <rect
          x="304"
          y={vsi >= 0 ? Math.max(114, 128 - vsi * 12) : 128}
          width="8"
          height={Math.min(26, Math.abs(vsi) * 12)}
          fill={vsi >= 0 ? "#34d399" : "#f59e0b"}
          rx="1"
        />
        <text x="308" y="170" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">
          {vsi >= 0 ? "+" : ""}
          {vsi.toFixed(1)}
        </text>

        {/* Bottom Horizontal Situation Indicator (HSI) Compass Rose */}
        <g transform="translate(170, 236)">
          <circle cx="0" cy="0" r="44" fill="#0f172a" stroke="#334155" strokeWidth="1.8" />
          <g transform={`rotate(${-headingDeg.toFixed(1)})`}>
            {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => {
              const rad = ((deg - 90) * Math.PI) / 180;
              const isCard = deg % 90 === 0;
              const r1 = isCard ? 33 : 37;
              const r2 = 43;
              const label =
                deg === 0 ? "N" : deg === 90 ? "E" : deg === 180 ? "S" : deg === 270 ? "W" : null;
              return (
                <g key={deg}>
                  <line
                    x1={Math.cos(rad) * r1}
                    y1={Math.sin(rad) * r1}
                    x2={Math.cos(rad) * r2}
                    y2={Math.sin(rad) * r2}
                    stroke={deg === 0 ? "#facc15" : "#94a3b8"}
                    strokeWidth={isCard ? 1.8 : 1}
                  />
                  {label && (
                    <text
                      x={Math.cos(rad) * 25}
                      y={Math.sin(rad) * 25 + 3}
                      textAnchor="middle"
                      fill={deg === 0 ? "#facc15" : "#e2e8f0"}
                      fontSize="9"
                      fontFamily="monospace"
                      fontWeight="700"
                    >
                      {label}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
          {/* Fixed Lubber Line & Aircraft Icon */}
          <polygon points="0,-46 -4,-39 4,-39" fill="#38bdf8" />
          <path d="M 0 -10 L 0 10 M -8 0 L 8 0 M -4 7 L 4 7" stroke="#facc15" strokeWidth="1.8" />
        </g>

        {/* HSI Digital Heading Box */}
        <rect x="234" y="218" width="84" height="36" rx="5" fill="#0f172a" stroke="#1e293b" />
        <text x="276" y="232" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">
          HDG MAG
        </text>
        <text
          x="276"
          y="248"
          textAnchor="middle"
          fill="#facc15"
          fontSize="12"
          fontFamily="monospace"
          fontWeight="700"
        >
          {String(Math.round(headingDeg)).padStart(3, "0")}°
        </text>

        {/* Left HSI Rangefinder Box */}
        <rect x="22" y="218" width="84" height="36" rx="5" fill="#0f172a" stroke="#1e293b" />
        <text x="64" y="232" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="monospace">
          RF AGL
        </text>
        <text
          x="64"
          y="248"
          textAnchor="middle"
          fill="#38bdf8"
          fontSize="12"
          fontFamily="monospace"
          fontWeight="700"
        >
          {(telemetry?.rangefinder.distance_m ?? 0).toFixed(2)}m
        </text>
      </svg>
    </section>
  );
}
