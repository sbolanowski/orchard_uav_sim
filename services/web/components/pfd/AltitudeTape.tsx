"use client";

interface AltitudeTapeProps {
  cy: number;
  altitudeM: number;
  aglM: number;
}

const ALT_PX_PER_UNIT = 38;

/** Right Airbus-style altitude tape with cyan/yellow rolling green drum and AGL badge. */
export function AltitudeTape({ cy, altitudeM, aglM }: AltitudeTapeProps) {
  const altBase = Math.floor(altitudeM * 2) / 2;
  const altTicks: number[] = [];
  for (let i = -6; i <= 6; i++) {
    const val = Number((altBase + i * 0.5).toFixed(1));
    if (val >= 0) altTicks.push(val);
  }

  const altWhole = Math.floor(Math.max(0, altitudeM));
  const altFrac = Math.round((Math.max(0, altitudeM) - altWhole) * 100);
  const altFracAbove = (altFrac + 20) % 100;
  const altFracBelow = (altFrac + 80) % 100;

  return (
    <g>
      <defs>
        <clipPath id="pfd-alt-clip">
          <rect x="298" y="24" width="44" height="204" />
        </clipPath>
      </defs>

      <rect x="298" y="24" width="40" height="204" fill="#334155" fillOpacity="0.62" />
      <line x1="298" y1="24" x2="346" y2="24" stroke="#e2e8f0" strokeWidth="1.5" />
      <line x1="298" y1="228" x2="346" y2="228" stroke="#e2e8f0" strokeWidth="1.5" />
      <line x1="338" y1="24" x2="338" y2="228" stroke="#e2e8f0" strokeWidth="1.5" />

      <g clipPath="url(#pfd-alt-clip)">
        {altTicks.map((val) => {
          const y = cy - (val - altitudeM) * ALT_PX_PER_UNIT;
          const isWhole = Math.abs(val - Math.round(val)) < 1e-3;
          return (
            <g key={val}>
              <line
                x1={isWhole ? 330 : 333}
                y1={y}
                x2={338}
                y2={y}
                stroke="#f8fafc"
                strokeWidth={isWhole ? 1.6 : 1.1}
              />
              {isWhole && (
                <text
                  x="327"
                  y={y + 4}
                  textAnchor="end"
                  fill="#f8fafc"
                  fontSize="10.5"
                  fontWeight="600"
                >
                  &gt;{val.toFixed(0)}
                </text>
              )}
            </g>
          );
        })}
      </g>

      {/* Yellow Pointer + Cyan/Yellow Rolling Digital Readout Box */}
      <line x1="286" y1={cy} x2="298" y2={cy} stroke="#fde047" strokeWidth="2.2" />
      <polygon
        points={`296,${cy} 301,${cy - 5} 301,${cy - 20} 336,${cy - 20} 336,${cy + 20} 301,${cy + 20} 301,${cy + 5}`}
        fill="#000000"
        stroke="#06eef3"
        strokeWidth="1.5"
      />
      <text
        x="319"
        y={cy + 5}
        textAnchor="middle"
        fill="#6ee7b7"
        fontSize="13.5"
        fontWeight="700"
      >
        {String(altWhole).padStart(2, "0")}.
      </text>

      <rect
        x="336"
        y={cy - 16}
        width="25"
        height="32"
        fill="#000000"
        stroke="#fde047"
        strokeWidth="1.5"
      />
      <text
        x="348.5"
        y={cy - 7}
        textAnchor="middle"
        fill="rgba(110,231,183,0.42)"
        fontSize="8"
      >
        {String(altFracAbove).padStart(2, "0")}
      </text>
      <text
        x="348.5"
        y={cy + 3.5}
        textAnchor="middle"
        fill="#6ee7b7"
        fontSize="9.5"
        fontWeight="700"
      >
        {String(altFrac).padStart(2, "0")}
      </text>
      <text
        x="348.5"
        y={cy + 13.5}
        textAnchor="middle"
        fill="rgba(110,231,183,0.42)"
        fontSize="8"
      >
        {String(altFracBelow).padStart(2, "0")}
      </text>

      {/* Bottom-Right AGL Boxed Badge */}
      <rect
        x="298"
        y="236"
        width="62"
        height="20"
        fill="#000000"
        stroke="#fde047"
        strokeWidth="1.5"
      />
      <text
        x="329"
        y="249.5"
        textAnchor="middle"
        fill="#06eef3"
        fontSize="9.5"
        fontWeight="700"
      >
        AGL {aglM.toFixed(1)}
      </text>
    </g>
  );
}
