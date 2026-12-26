"use client";

import { RAD_TO_DEG } from "@/lib/constants";
import type { TelemetryFrame } from "@/lib/contracts";

interface PrimaryFlightDisplayProps {
  telemetry: TelemetryFrame | null;
}

const PITCH_PX_PER_DEG = 3.5;
const SPEED_PX_PER_UNIT = 38;
const ALT_PX_PER_UNIT = 38;
const BANK_RECT_TICKS_DEG = [-30, -20, -10, 10, 20, 30] as const;

/**
 * Airbus A320-style Primary Flight Display (PFD):
 * - Pure black instrument frame
 * - Clipped circular-top/bottom blue sky & brown earth attitude sphere
 * - White pitch ladder with green Flight Director crossbars & yellow/black L-wings
 * - Top bank-angle arc with hollow rectangular ticks & yellow roll/slip pointer
 * - Left airspeed tape with yellow/magenta caret + bottom-left emerald speed readout
 * - Right altitude tape with cyan/yellow rolling green digital readout + STD/AGL box
 * - Far-right tapered vertical speed (VSI) bar with green deflection needle
 */
export function PrimaryFlightDisplay({ telemetry }: PrimaryFlightDisplayProps) {
  const rollDeg = (telemetry?.pose.roll ?? 0) * RAD_TO_DEG;
  const pitchDeg = (telemetry?.pose.pitch ?? 0) * RAD_TO_DEG;
  const gs = Math.hypot(telemetry?.velocity.vx ?? 0, telemetry?.velocity.vy ?? 0);
  const alt = telemetry?.pose.z ?? 0;
  const agl = telemetry?.rangefinder.distance_m ?? 0;
  const vsi = telemetry?.velocity.vz ?? 0;

  // Flight Director cues driven by commanded vs actual velocity
  const cmdVx = telemetry?.teleop_applied.vx_mps ?? 0;
  const cmdVy = telemetry?.teleop_applied.vy_mps ?? 0;
  const cmdVz = telemetry?.teleop_applied.vz_mps ?? 0;
  const fdX = Math.max(-44, Math.min(44, -cmdVy * 12));
  const fdY = Math.max(-42, Math.min(42, -(cmdVz - vsi) * 14 - cmdVx * 4));
  const slipPx = Math.max(-10, Math.min(10, (telemetry?.imu.ay ?? 0) * 3));

  // Speed tape ticks around current groundspeed (0.5 m/s increments)
  const spdBase = Math.floor(gs * 2) / 2;
  const speedTicks: number[] = [];
  for (let i = -6; i <= 6; i++) {
    const val = Number((spdBase + i * 0.5).toFixed(1));
    if (val >= 0) speedTicks.push(val);
  }

  // Altitude tape ticks around current altitude (0.5 m increments)
  const altBase = Math.floor(alt * 2) / 2;
  const altTicks: number[] = [];
  for (let i = -6; i <= 6; i++) {
    const val = Number((altBase + i * 0.5).toFixed(1));
    if (val >= 0) altTicks.push(val);
  }

  // Digital altitude drum decomposition (whole meters + rolling decimeters/centimeters)
  const altWhole = Math.floor(Math.max(0, alt));
  const altFrac = Math.round((Math.max(0, alt) - altWhole) * 100);
  const altFracAbove = (altFrac + 20) % 100;
  const altFracBelow = (altFrac + 80) % 100;

  // VSI needle endpoint (non-linear Airbus-like scale up to ±3 m/s)
  const clampedVsi = Math.max(-3, Math.min(3, vsi));
  const vsiNeedleY = 128 - (clampedVsi / 3) * 86;

  return (
    <section className="flex flex-col rounded-xl border border-emerald-300/25 bg-black p-2">
      <div className="mb-1 flex items-center justify-between px-1 font-mono text-[10px]">
        <span className="font-bold uppercase tracking-widest text-emerald-300">
          Primary Flight Display
        </span>
        <span className="text-emerald-300/65">
          R {rollDeg.toFixed(1)}° • P {pitchDeg.toFixed(1)}°
        </span>
      </div>

      <svg viewBox="0 0 400 264" className="w-full select-none bg-black">
        <defs>
          {/* Authentic Airbus Attitude Indicator shape: circular top/bottom with vertical sides */}
          <clipPath id="airbus-ai-clip">
            <path d="M 116 62 A 92 92 0 0 1 284 62 L 284 194 A 92 92 0 0 1 116 194 Z" />
          </clipPath>
          <clipPath id="airbus-spd-clip">
            <rect x="8" y="24" width="60" height="204" />
          </clipPath>
          <clipPath id="airbus-alt-clip">
            <rect x="306" y="24" width="46" height="204" />
          </clipPath>
        </defs>

        {/* ===================== LEFT AIRSPEED TAPE ===================== */}
        <rect x="10" y="24" width="52" height="204" fill="#475569" fillOpacity="0.68" />
        <line x1="10" y1="24" x2="72" y2="24" stroke="#e2e8f0" strokeWidth="1.5" />
        <line x1="10" y1="228" x2="72" y2="228" stroke="#e2e8f0" strokeWidth="1.5" />
        <line x1="62" y1="24" x2="62" y2="228" stroke="#e2e8f0" strokeWidth="1.5" />

        <g clipPath="url(#airbus-spd-clip)">
          {speedTicks.map((val) => {
            const y = 128 - (val - gs) * SPEED_PX_PER_UNIT;
            const isWhole = Math.abs(val - Math.round(val)) < 1e-3;
            return (
              <g key={val}>
                <line
                  x1={isWhole ? 52 : 56}
                  y1={y}
                  x2={62}
                  y2={y}
                  stroke="#f8fafc"
                  strokeWidth={isWhole ? 1.6 : 1.1}
                />
                {isWhole && (
                  <text
                    x="47"
                    y={y + 4.5}
                    textAnchor="end"
                    fill="#f8fafc"
                    fontSize="12.5"
                    fontFamily="monospace"
                    fontWeight="600"
                  >
                    {val.toFixed(0)}.0
                  </text>
                )}
              </g>
            );
          })}
        </g>

        {/* Left Airspeed Yellow Index Line & Magenta/Yellow Caret */}
        <line x1="6" y1="128" x2="14" y2="128" stroke="#fde047" strokeWidth="2.2" />
        <line x1="50" y1="128" x2="64" y2="128" stroke="#fde047" strokeWidth="2.2" />
        <polygon
          points="62,128 76,120 76,136"
          fill="#000000"
          stroke="#e879f9"
          strokeWidth="1.8"
        />
        <polygon points="65,128 74,123 74,133" fill="#fde047" />

        {/* Bottom-left green groundspeed readout (like Mach .647) */}
        <text
          x="16"
          y="252"
          fill="#6ee7b7"
          fontSize="13.5"
          fontFamily="monospace"
          fontWeight="700"
        >
          .{String(Math.round(gs * 100)).padStart(3, "0")}
        </text>
        <text x="58" y="252" fill="rgba(110,231,183,0.6)" fontSize="9" fontFamily="monospace">
          m/s
        </text>

        {/* ===================== CENTER ATTITUDE INDICATOR ===================== */}
        <g clipPath="url(#airbus-ai-clip)">
          <g
            transform={`translate(200, 128) rotate(${-rollDeg.toFixed(2)}) translate(0, ${(
              pitchDeg * PITCH_PX_PER_DEG
            ).toFixed(2)})`}
          >
            {/* Sky Blue & Earth Brown Hemispheres */}
            <rect x="-240" y="-260" width="480" height="260" fill="#1689cf" />
            <rect x="-240" y="0" width="480" height="260" fill="#6d3b16" />

            {/* White Horizon Line with Heading Tick Notches */}
            <line x1="-220" y1="0" x2="220" y2="0" stroke="#ffffff" strokeWidth="1.8" />
            {[-60, -30, 0, 30, 60].map((tx) => (
              <line
                key={tx}
                x1={tx}
                y1="0"
                x2={tx}
                y2="5"
                stroke="#ffffff"
                strokeWidth="1.4"
              />
            ))}

            {/* White Pitch Ladder (±2.5°, ±5°, ±10°, ±20°) */}
            {[-20, -10, -5, -2.5, 2.5, 5, 10, 20].map((deg) => {
              const y = -deg * PITCH_PX_PER_DEG;
              const isMajor = Math.abs(deg) === 10 || Math.abs(deg) === 20;
              const isMid = Math.abs(deg) === 5;
              const halfW = isMajor ? 28 : isMid ? 14 : 7;
              return (
                <g key={deg}>
                  <line
                    x1={-halfW}
                    y1={y}
                    x2={halfW}
                    y2={y}
                    stroke="#ffffff"
                    strokeWidth={isMajor ? 1.8 : 1.4}
                  />
                  {isMajor && (
                    <>
                      <text
                        x={-halfW - 10}
                        y={y + 4}
                        textAnchor="end"
                        fill="#ffffff"
                        fontSize="11"
                        fontFamily="monospace"
                        fontWeight="700"
                      >
                        {Math.abs(deg)}
                      </text>
                      <text
                        x={halfW + 10}
                        y={y + 4}
                        textAnchor="start"
                        fill="#ffffff"
                        fontSize="11"
                        fontFamily="monospace"
                        fontWeight="700"
                      >
                        {Math.abs(deg)}
                      </text>
                    </>
                  )}
                </g>
              );
            })}

            {/* Green Pitch Limit Double-Bars (=) at ±15° */}
            {[-15, 15].map((lim) => {
              const y = -lim * PITCH_PX_PER_DEG;
              return (
                <g key={lim} stroke="#4ade80" strokeWidth="1.4">
                  <line x1="-22" y1={y - 2} x2="-12" y2={y - 2} />
                  <line x1="-22" y1={y + 2} x2="-12" y2={y + 2} />
                  <line x1="12" y1={y - 2} x2="22" y2={y - 2} />
                  <line x1="12" y1={y + 2} x2="22" y2={y + 2} />
                </g>
              );
            })}
          </g>

          {/* Green Flight Director (FD) Crossbars */}
          <g>
            <line
              x1={200 + fdX}
              y1={82}
              x2={200 + fdX}
              y2={174}
              stroke="#000000"
              strokeWidth="4.2"
            />
            <line
              x1={200 + fdX}
              y1={82}
              x2={200 + fdX}
              y2={174}
              stroke="#4ade80"
              strokeWidth="2.2"
            />
            <line
              x1={144}
              y1={128 + fdY}
              x2={256}
              y2={128 + fdY}
              stroke="#000000"
              strokeWidth="4.2"
            />
            <line
              x1={144}
              y1={128 + fdY}
              x2={256}
              y2={128 + fdY}
              stroke="#4ade80"
              strokeWidth="2.2"
            />
          </g>

          {/* Airbus Fixed Yellow/Black L-Shaped Aircraft Reference Symbol */}
          <path
            d="M 118 125 L 154 125 L 154 140 L 147 140 L 147 131 L 118 131 Z"
            fill="#000000"
            stroke="#fde047"
            strokeWidth="1.8"
          />
          <path
            d="M 282 125 L 246 125 L 246 140 L 253 140 L 253 131 L 282 131 Z"
            fill="#000000"
            stroke="#fde047"
            strokeWidth="1.8"
          />
          <rect
            x="196"
            y="124"
            width="8"
            height="8"
            fill="#000000"
            stroke="#fde047"
            strokeWidth="1.8"
          />
          <circle cx="200" cy="128" r="1.4" fill="#fde047" />
        </g>

        {/* Top Bank-Angle Arc & Hollow Rectangular Ticks (outside clip) */}
        <path
          d="M 122 83 A 90 90 0 0 1 278 83"
          fill="none"
          stroke="#e2e8f0"
          strokeWidth="1.3"
        />
        {/* Fixed 0° Top Yellow Hollow Inverted Triangle */}
        <polygon
          points="200,37 194,26 206,26"
          fill="none"
          stroke="#fde047"
          strokeWidth="1.6"
        />
        {/* Hollow White Rectangular Bank Ticks at ±10°, ±20°, ±30° */}
        {BANK_RECT_TICKS_DEG.map((ang) => {
          const rad = ((ang - 90) * Math.PI) / 180;
          const x = 200 + Math.cos(rad) * 94;
          const y = 128 + Math.sin(rad) * 94;
          return (
            <rect
              key={ang}
              x={x - 2.2}
              y={y - 5.5}
              width="4.4"
              height="10"
              fill="none"
              stroke="#f8fafc"
              strokeWidth="1.2"
              transform={`rotate(${ang}, ${x.toFixed(1)}, ${y.toFixed(1)})`}
            />
          );
        })}
        {/* Rotating Yellow Hollow Roll Triangle + Slip/Skid Bar */}
        <g transform={`translate(200, 128) rotate(${-rollDeg.toFixed(2)})`}>
          <polygon
            points="0,-88 -7,-76 7,-76"
            fill="none"
            stroke="#fde047"
            strokeWidth="1.7"
          />
          <polygon
            points={`${-8 + slipPx},-73 ${8 + slipPx},-73 ${10 + slipPx},-67 ${-10 + slipPx},-67`}
            fill="none"
            stroke="#fde047"
            strokeWidth="1.6"
          />
        </g>

        {/* ===================== RIGHT ALTITUDE TAPE ===================== */}
        <rect x="306" y="24" width="38" height="204" fill="#475569" fillOpacity="0.68" />
        <line x1="306" y1="24" x2="352" y2="24" stroke="#e2e8f0" strokeWidth="1.5" />
        <line x1="306" y1="228" x2="352" y2="228" stroke="#e2e8f0" strokeWidth="1.5" />
        <line x1="344" y1="24" x2="344" y2="228" stroke="#e2e8f0" strokeWidth="1.5" />

        <g clipPath="url(#airbus-alt-clip)">
          {altTicks.map((val) => {
            const y = 128 - (val - alt) * ALT_PX_PER_UNIT;
            const isWhole = Math.abs(val - Math.round(val)) < 1e-3;
            return (
              <g key={val}>
                <line
                  x1={isWhole ? 336 : 339}
                  y1={y}
                  x2={344}
                  y2={y}
                  stroke="#f8fafc"
                  strokeWidth={isWhole ? 1.6 : 1.1}
                />
                {isWhole && (
                  <text
                    x="333"
                    y={y + 4}
                    textAnchor="end"
                    fill="#f8fafc"
                    fontSize="11.5"
                    fontFamily="monospace"
                    fontWeight="600"
                  >
                    &gt;{val.toFixed(0)}
                  </text>
                )}
              </g>
            );
          })}
        </g>

        {/* Yellow Altitude Index Bar + Airbus Cyan/Yellow Digital Readout Box */}
        <line x1="286" y1="128" x2="306" y2="128" stroke="#fde047" strokeWidth="2.4" />
        {/* Main whole-meter box (cyan border) */}
        <polygon
          points="303,128 308,123 308,108 340,108 340,148 308,148 308,133"
          fill="#000000"
          stroke="#38bdf8"
          strokeWidth="1.5"
        />
        <text
          x="325"
          y="133"
          textAnchor="middle"
          fill="#6ee7b7"
          fontSize="15.5"
          fontFamily="monospace"
          fontWeight="700"
        >
          {String(altWhole).padStart(2, "0")}.
        </text>
        {/* Rolling fractional drum box (yellow border) */}
        <rect
          x="340"
          y="112"
          width="24"
          height="32"
          fill="#000000"
          stroke="#fde047"
          strokeWidth="1.5"
        />
        <text
          x="352"
          y="121"
          textAnchor="middle"
          fill="rgba(110,231,183,0.45)"
          fontSize="8.5"
          fontFamily="monospace"
        >
          {String(altFracAbove).padStart(2, "0")}
        </text>
        <text
          x="352"
          y="131.5"
          textAnchor="middle"
          fill="#6ee7b7"
          fontSize="10.5"
          fontFamily="monospace"
          fontWeight="700"
        >
          {String(altFrac).padStart(2, "0")}
        </text>
        <text
          x="352"
          y="141.5"
          textAnchor="middle"
          fill="rgba(110,231,183,0.45)"
          fontSize="8.5"
          fontFamily="monospace"
        >
          {String(altFracBelow).padStart(2, "0")}
        </text>

        {/* Bottom-Right AGL / STD Boxed Badge */}
        <rect
          x="306"
          y="236"
          width="52"
          height="20"
          fill="#000000"
          stroke="#fde047"
          strokeWidth="1.5"
        />
        <text
          x="332"
          y="250"
          textAnchor="middle"
          fill="#38bdf8"
          fontSize="10.5"
          fontFamily="monospace"
          fontWeight="700"
        >
          AGL {agl.toFixed(1)}
        </text>

        {/* ===================== FAR-RIGHT VSI TAPERED BAR ===================== */}
        <polygon
          points="370,32 384,22 394,22 394,234 384,234 370,224"
          fill="#475569"
          fillOpacity="0.62"
        />
        {[
          { label: "3", y: 42 },
          { label: "2", y: 70 },
          { label: "1", y: 98 },
          { label: "1", y: 158 },
          { label: "2", y: 186 },
          { label: "3", y: 214 },
        ].map((tick) => (
          <g key={`${tick.label}-${tick.y}`}>
            <line x1="383" y1={tick.y} x2="390" y2={tick.y} stroke="#f8fafc" strokeWidth="1.5" />
            <text
              x="380"
              y={tick.y + 3.5}
              textAnchor="end"
              fill="#f8fafc"
              fontSize="9.5"
              fontFamily="monospace"
              fontWeight="700"
            >
              {tick.label}
            </text>
          </g>
        ))}
        {/* VSI Zero Bar & Dynamic Green Deflection Needle */}
        <line x1="368" y1="128" x2="386" y2="128" stroke="#fde047" strokeWidth="2.2" />
        <line
          x1="394"
          y1="128"
          x2="374"
          y2={vsiNeedleY.toFixed(1)}
          stroke="#4ade80"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </svg>
    </section>
  );
}
