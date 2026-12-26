"use client";

interface AirspeedTapeProps {
  cy: number;
  groundSpeedMps: number;
}

const SPEED_PX_PER_UNIT = 38;

/** Left Airbus-style sliding airspeed ribbon aligned symmetrically to `cy`. */
export function AirspeedTape({ cy, groundSpeedMps }: AirspeedTapeProps) {
  const spdBase = Math.floor(groundSpeedMps * 2) / 2;
  const speedTicks: number[] = [];
  for (let i = -6; i <= 6; i++) {
    const val = Number((spdBase + i * 0.5).toFixed(1));
    if (val >= 0) speedTicks.push(val);
  }

  return (
    <g>
      <defs>
        <clipPath id="pfd-spd-clip">
          <rect x="8" y="24" width="54" height="204" />
        </clipPath>
      </defs>

      <rect x="8" y="24" width="52" height="204" fill="#334155" fillOpacity="0.62" />
      <line x1="8" y1="24" x2="70" y2="24" stroke="#e2e8f0" strokeWidth="1.5" />
      <line x1="8" y1="228" x2="70" y2="228" stroke="#e2e8f0" strokeWidth="1.5" />
      <line x1="60" y1="24" x2="60" y2="228" stroke="#e2e8f0" strokeWidth="1.5" />

      <g clipPath="url(#pfd-spd-clip)">
        {speedTicks.map((val) => {
          const y = cy - (val - groundSpeedMps) * SPEED_PX_PER_UNIT;
          const isWhole = Math.abs(val - Math.round(val)) < 1e-3;
          return (
            <g key={val}>
              <line
                x1={isWhole ? 50 : 54}
                y1={y}
                x2={60}
                y2={y}
                stroke="#f8fafc"
                strokeWidth={isWhole ? 1.6 : 1.1}
              />
              {isWhole && (
                <text
                  x="46"
                  y={y + 4}
                  textAnchor="end"
                  fill="#f8fafc"
                  fontSize="11"
                  fontWeight="600"
                >
                  {val.toFixed(0)}.0
                </text>
              )}
            </g>
          );
        })}
      </g>

      {/* Yellow Index Line & Magenta/Yellow Caret */}
      <line x1="4" y1={cy} x2="12" y2={cy} stroke="#fde047" strokeWidth="2.2" />
      <line x1="48" y1={cy} x2="62" y2={cy} stroke="#fde047" strokeWidth="2.2" />
      <polygon
        points={`60,${cy} 74,${cy - 8} 74,${cy + 8}`}
        fill="#000000"
        stroke="#e879f9"
        strokeWidth="1.7"
      />
      <polygon points={`63,${cy} 72,${cy - 5} 72,${cy + 5}`} fill="#fde047" />

      {/* Bottom-Left Emerald Digital Speed Readout */}
      <text x="10" y="252" fill="#6ee7b7" fontSize="12" fontWeight="700">
        .{String(Math.round(groundSpeedMps * 100)).padStart(3, "0")}
      </text>
      <text x="52" y="252" fill="rgba(110,231,183,0.6)" fontSize="8.5">
        m/s
      </text>
    </g>
  );
}
