"use client";

interface VerticalSpeedTapeProps {
  cy: number;
  vsiMps: number;
}

const MAX_VSI_MPS = 3.0;
const MAX_DEFLECTION_PX = 86;

/** Far-right Airbus-style tapered Vertical Speed Indicator (VSI) bar with emerald needle. */
export function VerticalSpeedTape({ cy, vsiMps }: VerticalSpeedTapeProps) {
  const clamped = Math.max(-MAX_VSI_MPS, Math.min(MAX_VSI_MPS, vsiMps));
  const needleY = cy - (clamped / MAX_VSI_MPS) * MAX_DEFLECTION_PX;

  const ticks = [
    { label: "3", y: cy - 84 },
    { label: "2", y: cy - 56 },
    { label: "1", y: cy - 28 },
    { label: "1", y: cy + 28 },
    { label: "2", y: cy + 56 },
    { label: "3", y: cy + 84 },
  ];

  return (
    <g>
      <polygon
        points="369,32 383,22 394,22 394,230 383,230 369,220"
        fill="#334155"
        fillOpacity="0.62"
      />
      {ticks.map((tick) => (
        <g key={`${tick.label}-${tick.y}`}>
          <line x1="383" y1={tick.y} x2="390" y2={tick.y} stroke="#f8fafc" strokeWidth="1.5" />
          <text
            x="380"
            y={tick.y + 3.5}
            textAnchor="end"
            fill="#f8fafc"
            fontSize="8.5"
            fontWeight="700"
          >
            {tick.label}
          </text>
        </g>
      ))}
      <line x1="367" y1={cy} x2="385" y2={cy} stroke="#fde047" strokeWidth="2.2" />
      <line
        x1="394"
        y1={cy}
        x2="373"
        y2={needleY.toFixed(1)}
        stroke="#6ee7b7"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </g>
  );
}
