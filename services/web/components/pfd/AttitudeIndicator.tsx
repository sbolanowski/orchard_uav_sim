"use client";

export interface AttitudeIndicatorProps {
  cx: number;
  cy: number;
  rollDeg: number;
  pitchDeg: number;
  fdX: number;
  fdY: number;
  slipPx: number;
}

const BOX_X = 90;
const BOX_Y = 24;
const BOX_WIDTH = 192;
const BOX_HEIGHT = 204;
const BOX_RADIUS = 22;
const PITCH_PX_PER_DEG = 2.6;
const BANK_ARC_RADIUS = 84;
const BANK_RECT_TICKS_DEG = [-30, -20, -10, 10, 20, 30] as const;
const PITCH_RUNGS_DEG = [
  -45, -40, -35, -30, -25, -20, -15, -10, -5, -2.5, 2.5, 5, 10, 15, 20, 25, 30, 35, 40, 45,
] as const;
const LABELED_PITCH_DEG = new Set([10, 20, 30, 40, 45]);

/**
 * Centered rounded-rectangle Attitude Indicator featuring custom sky/ground gradients,
 * pitch ladder, Flight Director crossbars, Airbus L-wings, and bank-angle arc.
 */
export function AttitudeIndicator({
  cx,
  cy,
  rollDeg,
  pitchDeg,
  fdX,
  fdY,
  slipPx,
}: AttitudeIndicatorProps) {
  const halfSpan = 260;

  return (
    <g>
      <defs>
        <clipPath id="pfd-rect-ai-clip">
          <rect
            x={BOX_X}
            y={BOX_Y}
            width={BOX_WIDTH}
            height={BOX_HEIGHT}
            rx={BOX_RADIUS}
            ry={BOX_RADIUS}
          />
        </clipPath>

        {/* Vertical sky gradient: dark at top -> bright cyan at horizon (bottom) */}
        <linearGradient id="pfd-sky-grad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="rgba(35, 44, 51, 1)" />
          <stop offset="42%" stopColor="rgba(34, 126, 209, 1)" />
          <stop offset="100%" stopColor="rgba(6, 238, 243, 1)" />
        </linearGradient>

        {/* Vertical ground gradient: bright at horizon (top) -> dark at bottom */}
        <linearGradient id="pfd-ground-grad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="rgba(223, 75, 75, 1)" />
          <stop offset="85%" stopColor="rgba(20, 12, 12, 1)" />
        </linearGradient>
      </defs>

      {/* Clipped Attitude Sphere */}
      <g clipPath="url(#pfd-rect-ai-clip)">
        <g
          transform={`translate(${cx}, ${cy}) rotate(${-rollDeg.toFixed(2)}) translate(0, ${(
            pitchDeg * PITCH_PX_PER_DEG
          ).toFixed(2)})`}
        >
          {/* Sky & Ground Gradient Hemispheres */}
          <rect
            x={-halfSpan}
            y={-halfSpan}
            width={halfSpan * 2}
            height={halfSpan}
            fill="url(#pfd-sky-grad)"
          />
          <rect
            x={-halfSpan}
            y={0}
            width={halfSpan * 2}
            height={halfSpan}
            fill="url(#pfd-ground-grad)"
          />

          {/* Crisp White Horizon Line with Heading Notches */}
          <line x1={-halfSpan} y1="0" x2={halfSpan} y2="0" stroke="#ffffff" strokeWidth="1.9" />
          {[-64, -32, 0, 32, 64].map((tx) => (
            <line key={tx} x1={tx} y1="0" x2={tx} y2="5" stroke="#ffffff" strokeWidth="1.4" />
          ))}

          {/* Pitch Ladder extending to ±45° (labeled at ±10°, ±20°, ±30°, ±40°, ±45°) */}
          {PITCH_RUNGS_DEG.map((deg) => {
            const y = -deg * PITCH_PX_PER_DEG;
            const absDeg = Math.abs(deg);
            const isLabeled = LABELED_PITCH_DEG.has(absDeg);
            const isMid = absDeg % 5 === 0 && !isLabeled;
            const halfW = isLabeled ? 28 : isMid ? 14 : 7;
            return (
              <g key={deg}>
                <line
                  x1={-halfW}
                  y1={y}
                  x2={halfW}
                  y2={y}
                  stroke="#ffffff"
                  strokeWidth={isLabeled ? 1.7 : 1.3}
                />
                {isLabeled && (
                  <>
                    <text
                      x={-halfW - 7}
                      y={y + 3.2}
                      textAnchor="end"
                      fill="#ffffff"
                      fontSize="8.8"
                      fontWeight="700"
                    >
                      {absDeg}
                    </text>
                    <text
                      x={halfW + 7}
                      y={y + 3.2}
                      textAnchor="start"
                      fill="#ffffff"
                      fontSize="8.8"
                      fontWeight="700"
                    >
                      {absDeg}
                    </text>
                  </>
                )}
              </g>
            );
          })}

          {/* Emerald Pitch Limit Double-Bars (=) at ±15° */}
          {[-15, 15].map((lim) => {
            const y = -lim * PITCH_PX_PER_DEG;
            return (
              <g key={lim} stroke="#6ee7b7" strokeWidth="1.4">
                <line x1="-22" y1={y - 2} x2="-12" y2={y - 2} />
                <line x1="-22" y1={y + 2} x2="-12" y2={y + 2} />
                <line x1="12" y1={y - 2} x2="22" y2={y - 2} />
                <line x1="12" y1={y + 2} x2="22" y2={y + 2} />
              </g>
            );
          })}
        </g>

        {/* Top Bank-Angle Arc centered on (cx, cy) */}
        <path
          d={`M ${cx - 66} ${cy - 52} A ${BANK_ARC_RADIUS} ${BANK_ARC_RADIUS} 0 0 1 ${cx + 66} ${cy - 52}`}
          fill="none"
          stroke="#f8fafc"
          strokeWidth="1.2"
        />
        {/* Fixed 0° Top Yellow Hollow Inverted Triangle */}
        <polygon
          points={`${cx},${cy - BANK_ARC_RADIUS + 1} ${cx - 5.5},${cy - BANK_ARC_RADIUS - 9} ${cx + 5.5},${cy - BANK_ARC_RADIUS - 9}`}
          fill="none"
          stroke="#fde047"
          strokeWidth="1.6"
        />
        {/* Hollow White Rectangular Bank Ticks at ±10°, ±20°, ±30° */}
        {BANK_RECT_TICKS_DEG.map((ang) => {
          const rad = ((ang - 90) * Math.PI) / 180;
          const tx = cx + Math.cos(rad) * (BANK_ARC_RADIUS + 4);
          const ty = cy + Math.sin(rad) * (BANK_ARC_RADIUS + 4);
          return (
            <rect
              key={ang}
              x={tx - 2}
              y={ty - 4.5}
              width="4"
              height="8.5"
              fill="none"
              stroke="#f8fafc"
              strokeWidth="1.1"
              transform={`rotate(${ang}, ${tx.toFixed(1)}, ${ty.toFixed(1)})`}
            />
          );
        })}
        {/* Rotating Yellow Hollow Roll Triangle + Slip/Skid Bar */}
        <g transform={`translate(${cx}, ${cy}) rotate(${-rollDeg.toFixed(2)})`}>
          <polygon
            points={`0,${-BANK_ARC_RADIUS + 2} -6,${-BANK_ARC_RADIUS + 12} 6,${-BANK_ARC_RADIUS + 12}`}
            fill="none"
            stroke="#fde047"
            strokeWidth="1.6"
          />
          <polygon
            points={`${-7 + slipPx},${-BANK_ARC_RADIUS + 15} ${7 + slipPx},${-BANK_ARC_RADIUS + 15} ${9 + slipPx},${-BANK_ARC_RADIUS + 20} ${-9 + slipPx},${-BANK_ARC_RADIUS + 20}`}
            fill="none"
            stroke="#fde047"
            strokeWidth="1.5"
          />
        </g>

        {/* Emerald Flight Director (FD) Crossbars */}
        <g>
          <line
            x1={cx + fdX}
            y1={cy - 44}
            x2={cx + fdX}
            y2={cy + 44}
            stroke="#000000"
            strokeWidth="4"
          />
          <line
            x1={cx + fdX}
            y1={cy - 44}
            x2={cx + fdX}
            y2={cy + 44}
            stroke="#6ee7b7"
            strokeWidth="2.1"
          />
          <line
            x1={cx - 54}
            y1={cy + fdY}
            x2={cx + 54}
            y2={cy + fdY}
            stroke="#000000"
            strokeWidth="4"
          />
          <line
            x1={cx - 54}
            y1={cy + fdY}
            x2={cx + 54}
            y2={cy + fdY}
            stroke="#6ee7b7"
            strokeWidth="2.1"
          />
        </g>

        {/* Symmetrical Airbus Yellow/Black L-Shaped Aircraft Reference Wings */}
        <path
          d={`M ${cx - 78} ${cy - 3} L ${cx - 42} ${cy - 3} L ${cx - 42} ${cy + 12} L ${cx - 49} ${cy + 12} L ${cx - 49} ${cy + 3} L ${cx - 78} ${cy + 3} Z`}
          fill="#000000"
          stroke="#fde047"
          strokeWidth="1.7"
        />
        <path
          d={`M ${cx + 78} ${cy - 3} L ${cx + 42} ${cy - 3} L ${cx + 42} ${cy + 12} L ${cx + 49} ${cy + 12} L ${cx + 49} ${cy + 3} L ${cx + 78} ${cy + 3} Z`}
          fill="#000000"
          stroke="#fde047"
          strokeWidth="1.7"
        />
        <rect
          x={cx - 4}
          y={cy - 4}
          width="8"
          height="8"
          fill="#000000"
          stroke="#fde047"
          strokeWidth="1.7"
        />
        <circle cx={cx} cy={cy} r="1.4" fill="#fde047" />
      </g>

      {/* Rounded-Rectangle Instrument Bezel */}
      <rect
        x={BOX_X}
        y={BOX_Y}
        width={BOX_WIDTH}
        height={BOX_HEIGHT}
        rx={BOX_RADIUS}
        ry={BOX_RADIUS}
        fill="none"
        stroke="rgba(110, 231, 183, 0.35)"
        strokeWidth="1.6"
      />
    </g>
  );
}
