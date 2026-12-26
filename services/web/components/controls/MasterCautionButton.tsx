"use client";

import { useEffect, useState } from "react";

interface MasterCautionButtonProps {
  active: boolean;
  socPct: number;
  compact?: boolean;
}

/**
 * Aviation split-legend MASTER CAUTION / BATT annunciator pushbutton.
 * Illuminates and flashes amber when battery SOC drops to <= 20%; pressing
 * acknowledges the flash while keeping the caution legend steadily lit until recharged.
 */
export function MasterCautionButton({
  active,
  socPct,
  compact = false,
}: MasterCautionButtonProps) {
  const [acknowledged, setAcknowledged] = useState(false);

  // Automatically clear acknowledgment once battery is recharged above threshold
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
        className={`flex flex-col items-center justify-center rounded border px-2 py-0.5 leading-none transition ${
          active
            ? `border-amber-300 bg-amber-400 text-black shadow-[0_0_14px_rgba(251,191,36,0.75)] ${
                flashing ? "animate-pulse" : ""
              }`
            : "border-amber-500/25 bg-[#090806] text-amber-500/35"
        }`}
      >
        <span className="text-[7.5px] font-extrabold tracking-wider">MASTER CAUT</span>
        <span
          className={`mt-0.5 border-t pt-0.5 text-[7px] font-bold tracking-widest ${
            active ? "border-black/40 text-black" : "border-amber-500/20 text-amber-500/30"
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
          : "MASTER CAUTION annunciator: illuminates when BATT <= 20%"
      }
      className={`flex h-full min-w-[96px] flex-col items-center justify-center rounded-lg border-2 px-2 py-1 leading-tight transition ${
        active
          ? `border-amber-200 bg-amber-400 text-black shadow-[0_0_20px_rgba(251,191,36,0.8)] ${
              flashing ? "animate-pulse" : ""
            }`
          : "border-amber-500/30 bg-[#080705] text-amber-500/35 hover:border-amber-500/45"
      }`}
    >
      <span className="text-[8.5px] font-extrabold uppercase tracking-wider">MASTER</span>
      <span className="text-[8.5px] font-extrabold uppercase tracking-wider">CAUTION</span>
      <span
        className={`mt-0.5 w-full border-t pt-0.5 text-center text-[8px] font-extrabold tracking-widest ${
          active ? "border-black/45 text-black" : "border-amber-500/25 text-amber-500/30"
        }`}
      >
        BATT {active ? `${socPct.toFixed(0)}%` : "≤20%"}
      </span>
    </button>
  );
}
