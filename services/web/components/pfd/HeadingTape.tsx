"use client";

import { FULL_CIRCLE_DEG } from "@/lib/constants";

interface HeadingTapeProps {
  cx: number;
  headingDeg: number;
  padBearingDeg: number;
  padRelativeDeg: number;
  isOverPad: boolean;
}

const TAPE_X = 90;
const TAPE_Y = 246;
const TAPE_W = 192;
const TAPE_H = 28;
const HDG_PX_PER_DEG = 3.4;
const HDG_HALF_SPAN_DEG = 26.5;
const TICK_STEP_DEG = 5;
const MAJOR_TICK_STEP_DEG = 10;
const TICK_SCAN_HALF_DEG = 35;

const CARDINAL_LABELS: Record<number, string> = {
  0: "N",
  90: "E",
  180: "S",
  270: "W",
};

/**
 * Airbus-style horizontal heading compass tape rendered below the Artificial Horizon,
 * featuring a split yellow lubber line and a circular landing-pad bearing marker.
 */
export function HeadingTape({
  cx,
  headingDeg,
  padBearingDeg,
  padRelativeDeg,
  isOverPad,
}: HeadingTapeProps) {
  const baseTickDeg = Math.floor(headingDeg / TICK_STEP_DEG) * TICK_STEP_DEG;
  const ticks: number[] = [];
  for (let offset = -TICK_SCAN_HALF_DEG; offset <= TICK_SCAN_HALF_DEG; offset += TICK_STEP_DEG) {
    ticks.push(baseTickDeg + offset);
  }

  const clampedRelDeg = Math.max(-HDG_HALF_SPAN_DEG, Math.min(HDG_HALF_SPAN_DEG, padRelativeDeg));
  const bugX = cx + clampedRelDeg * HDG_PX_PER_DEG;
  const offScale = Math.abs(padRelativeDeg) > HDG_HALF_SPAN_DEG;
  const formattedBearingDeg = `${String(Math.round(padBearingDeg) % FULL_CIRCLE_DEG).padStart(3, "0")}°`;

  return (
    <g>
      <defs>
        <clipPath id="pfd-hdg-clip">
          <rect x={TAPE_X} y={TAPE_Y} width={TAPE_W} height={TAPE_H} />
        </clipPath>
      </defs>

      {/* Dark Slate Compass Tape Backdrop & Top/Side Borders */}
      <rect x={TAPE_X} y={TAPE_Y} width={TAPE_W} height={TAPE_H} fill="#334155" fillOpacity="0.68" />
      <path
        d={`M ${TAPE_X} ${TAPE_Y + TAPE_H} L ${TAPE_X} ${TAPE_Y} L ${TAPE_X + TAPE_W} ${TAPE_Y} L ${TAPE_X + TAPE_W} ${TAPE_Y + TAPE_H}`}
        fill="none"
        stroke="#e2e8f0"
        strokeWidth="1.5"
      />

      {/* Sliding Heading Ticks & Labels */}
      <g clipPath="url(#pfd-hdg-clip)">
        {ticks.map((rawDeg) => {
          const wrapped = ((rawDeg % FULL_CIRCLE_DEG) + FULL_CIRCLE_DEG) % FULL_CIRCLE_DEG;
          const x = cx + (rawDeg - headingDeg) * HDG_PX_PER_DEG;
          const isMajor = wrapped % MAJOR_TICK_STEP_DEG === 0;
          const cardinal = CARDINAL_LABELS[wrapped];
          const label = cardinal ?? String(wrapped / MAJOR_TICK_STEP_DEG).padStart(2, "0");

          return (
            <g key={rawDeg}>
              <line
                x1={x}
                y1={TAPE_Y}
                x2={x}
                y2={isMajor ? TAPE_Y + 8 : TAPE_Y + 5}
                stroke="#f8fafc"
                strokeWidth={isMajor ? 1.5 : 1.0}
              />
              {isMajor && (
                <text
                  x={x}
                  y={TAPE_Y + 22}
                  textAnchor="middle"
                  fill={cardinal ? "#6ee7b7" : "#f8fafc"}
                  fontSize="10"
                  fontWeight="700"
                >
                  {label}
                </text>
              )}
            </g>
          );
        })}
      </g>

      {/* Split Airbus Yellow Vertical Lubber Bar */}
      <line x1={cx} y1="232" x2={cx} y2="241" stroke="#fde047" strokeWidth="2.4" />
      <line x1={cx} y1="244" x2={cx} y2="254" stroke="#fde047" strokeWidth="2.4" />

      {/* Circular Landing-Pad Direction Marker on Top Edge */}
      {isOverPad ? (
        <g>
          <circle cx={cx} cy={TAPE_Y} r="4.5" fill="#064e3b" stroke="#6ee7b7" strokeWidth="1.8" />
          <text x={TAPE_X + 2} y={TAPE_Y - 5} fill="#6ee7b7" fontSize="8" fontWeight="700">
            PAD
          </text>
        </g>
      ) : (
        <g>
          <circle cx={bugX} cy={TAPE_Y} r="4.8" fill="#000000" stroke="#6ee7b7" strokeWidth="2" />
          <circle cx={bugX} cy={TAPE_Y} r="1.6" fill="#fde047" />
          {offScale && (
            <text
              x={padRelativeDeg < 0 ? TAPE_X + 2 : TAPE_X + TAPE_W - 2}
              y={TAPE_Y - 5}
              textAnchor={padRelativeDeg < 0 ? "start" : "end"}
              fill="#06eef3"
              fontSize="9"
              fontWeight="700"
            >
              {formattedBearingDeg}
            </text>
          )}
        </g>
      )}
    </g>
  );
}
