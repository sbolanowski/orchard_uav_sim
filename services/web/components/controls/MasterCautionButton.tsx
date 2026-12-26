"use client";

import { useEffect, useState } from "react";

interface MasterCautionButtonProps {
  active: boolean;
  socPct: number;
  compact?: boolean;
}

/**
 * Aviation split-legend RED MASTER CAUTION / BATT annunciator pushbutton.
 * Illuminates and flashes red when battery SOC drops to <= 20%; pressing
 * acknowledges the flash while remaining steadily lit red until recharged.
 */
export function MasterCautionButton({
  active,
  socPct,
  compact = false,
}: MasterCautionButtonProps) {
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    if (!active) {
      setAcknowledged(false);
    }
  }, [active]);

  const flashing = active && !acknowledged;

  if (compact) {
    return (
      <button
        type="button"
        onClick={() => {
          if (active) setAcknowledged(true);
        }}
        title={
          active
            ? `MASTER CAUTION: Low Battery (${socPct.toFixed(0)}%) — Click to acknowledge`
            : "MASTER CAUTION: BATT (activates at <= 20%)"
        }
        className={`flex w-[86px] shrink-0 flex-col items-center justify-center rounded border px-1.5 py-0.5 leading-none transition ${
          active
            ? `border-red-400 bg-red-600/90 text-white shadow-[0_0_11px_rgba(239,68,68,0.5)] ${
                flashing ? "animate-pulse" : ""
              }`
            : "border-red-500/25 bg-[#0a0505] text-red-400/35"
        }`}
      >
        <span className="text-[7px] font-extrabold tracking-wider">MASTER CAUT</span>
        <span
          className={`mt-0.5 w-full border-t pt-0.5 text-center text-[7px] font-bold tracking-widest ${
            active ? "border-white/35 text-white" : "border-red-500/20 text-red-400/30"
          }`}
        >
          BATT
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        if (active) setAcknowledged(true);
      }}
      title={
        active
          ? `MASTER CAUTION: Battery at ${socPct.toFixed(0)}% (<= 20%) — Click to acknowledge`
          : "MASTER CAUTION annunciator: illuminates red when BATT <= 20%"
      }
      className={`flex h-full min-w-[98px] flex-col items-center justify-center rounded-lg border-2 px-2 py-1 leading-tight transition ${
        active
          ? `border-red-300 bg-red-600/90 text-white shadow-[0_0_15px_rgba(239,68,68,0.55)] ${
              flashing ? "animate-pulse" : ""
            }`
          : "border-red-500/30 bg-[#0a0505] text-red-400/35 hover:border-red-500/45"
      }`}
    >
      <span className="text-[8.5px] font-extrabold uppercase tracking-wider">MASTER</span>
      <span className="text-[8.5px] font-extrabold uppercase tracking-wider">CAUTION</span>
      <span
        className={`mt-0.5 w-full border-t pt-0.5 text-center text-[8px] font-extrabold tracking-widest ${
          active ? "border-white/40 text-white" : "border-red-500/25 text-red-400/30"
        }`}
      >
        BATT {active ? `${socPct.toFixed(0)}%` : "≤20%"}
      </span>
    </button>
  );
}
