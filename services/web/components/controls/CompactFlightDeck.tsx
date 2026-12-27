"use client";

import { useState } from "react";

import { MasterCautionButton } from "@/components/controls/MasterCautionButton";
import { resetEpisode, setMotorsArmed, setRecordingState } from "@/lib/apiClient";
import type { PublicConfig, TelemetryFrame, TeleopCommandPayload } from "@/lib/contracts";
import type { TeleopControlState } from "@/lib/hooks/useTeleopControl";

interface CompactFlightDeckProps {
  config: PublicConfig | null;
  telemetry: TelemetryFrame | null;
  teleop: TeleopControlState;
  disabled: boolean;
  onEpisodeSaved: () => void;
}

const ZERO_VEC: TeleopCommandPayload = {
  vx_mps: 0,
  vy_mps: 0,
  vz_mps: 0,
  yaw_rate_radps: 0,
};

/** Compact tactical flight control deck styled in pure black & emerald-300. */
export function CompactFlightDeck({
  config,
  telemetry,
  teleop,
  disabled,
  onEpisodeSaved,
}: CompactFlightDeckProps) {
  const [busy, setBusy] = useState<string | null>(null);

  const defaultSeed = config?.default_seed ?? 42;
  const motorsArmed = telemetry?.safety.motors_armed ?? false;
  const estopActive = telemetry?.safety.estop_active ?? false;
  const batterySoc = telemetry?.battery.soc_pct ?? 100;
  const batteryLowCaution = telemetry?.battery.low_warning ?? false;
  const batteryDepleted = (telemetry?.battery.remaining_s ?? 60) <= 0;
  const isRecording = telemetry?.recording ?? false;
  const activeTrick = telemetry?.active_trick ?? null;
  const altitudeM = telemetry?.pose.z ?? 0;
  const flightLocked = disabled || !motorsArmed || estopActive || batteryDepleted;
  const acroLocked = flightLocked || altitudeM < 1.0 || activeTrick !== null;

  const bindHold = (vec: TeleopCommandPayload) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      if (!flightLocked) teleop.setButtonVector(vec);
    },
    onPointerUp: () => teleop.setButtonVector(ZERO_VEC),
    onPointerCancel: () => teleop.setButtonVector(ZERO_VEC),
  });

  const handleToggleArm = async () => {
    if (disabled) return;
    setBusy("arm");
    try {
      if (motorsArmed) {
        teleop.sendZeroHover();
      }
      await setMotorsArmed(!motorsArmed);
    } finally {
      setBusy(null);
    }
  };

  const handleReset = async () => {
    if (disabled) return;
    setBusy("reset");
    try {
      teleop.sendZeroHover();
      await resetEpisode(defaultSeed, false);
      onEpisodeSaved();
    } finally {
      setBusy(null);
    }
  };

  const handleToggleRec = async () => {
    if (disabled) return;
    const next = !isRecording;
    setBusy("rec");
    try {
      await setRecordingState(next);
      if (!next) window.setTimeout(onEpisodeSaved, 350);
    } finally {
      setBusy(null);
    }
  };

  const keys = teleop.activeKeys;

  return (
    <section className="flex flex-1 flex-col justify-between gap-2 rounded-xl border border-emerald-300/25 bg-cockpit-panel p-2.5">
      {/* Clean Illuminated Green ARM Switch + Red Master Caution BATT Annunciator */}
      <div className="flex items-stretch gap-2">
        <button
          type="button"
          disabled={
            disabled || busy === "arm" || (!motorsArmed && (estopActive || batteryDepleted))
          }
          onClick={() => void handleToggleArm()}
          className={`flex flex-1 flex-col items-center justify-center rounded-lg border-2 px-2 py-1.5 text-center transition disabled:opacity-35 ${
            motorsArmed
              ? "border-emerald-300 bg-emerald-400/90 text-black shadow-[0_0_12px_rgba(110,231,183,0.4)] hover:bg-emerald-300"
              : "border-emerald-300/45 bg-[#050807] text-emerald-300 hover:bg-emerald-300/15"
          }`}
        >
          <span className="text-[11px] font-extrabold uppercase tracking-widest">
            {motorsArmed ? "● MOTORS ARMED" : "○ ARM MOTORS"}
          </span>
          <span
            className={`text-[8px] font-bold tracking-wider ${
              motorsArmed ? "text-black/75" : "text-emerald-300/55"
            }`}
          >
            {motorsArmed ? "CLICK TO DISARM" : "SAFE / DISARMED"}
          </span>
        </button>

        <MasterCautionButton active={batteryLowCaution} socPct={batterySoc} />
      </div>

      {/* Speed Scale Strip */}
      <div className="flex items-center justify-between gap-2 rounded border border-emerald-300/15 bg-black px-2 py-1">
        <span className="text-[9.5px] font-bold tracking-wider text-emerald-300/75">
          THROTTLE SCALE
        </span>
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={config?.teleop.min_speed_scale ?? 0.15}
            max={config?.teleop.max_speed_scale ?? 1.0}
            step={0.05}
            value={teleop.speedScale}
            disabled={flightLocked}
            onChange={(e) => teleop.setSpeedScale(Number(e.target.value))}
            className="w-28 accent-emerald-300"
          />
          <span className="w-9 text-right text-[10px] font-bold text-emerald-300">
            {Math.round(teleop.speedScale * 100)}%
          </span>
        </div>
      </div>

      {/* Tactile D-Pad + Altitude Cluster */}
      <div className="grid grid-cols-5 gap-1.5">
        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: 0, vy_mps: 0, vz_mps: 0, yaw_rate_radps: 1 })}
          className={`rounded border py-1.5 text-[11px] font-bold ${
            keys.has("KeyQ") && !flightLocked
              ? "border-emerald-300 bg-emerald-300 text-black"
              : "border-emerald-300/25 bg-black text-emerald-300 hover:bg-emerald-300/15"
          } disabled:opacity-30`}
        >
          Q ↺
        </button>
        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: 1, vy_mps: 0, vz_mps: 0, yaw_rate_radps: 0 })}
          className={`rounded border py-1.5 text-[11px] font-bold ${
            (keys.has("KeyW") || keys.has("ArrowUp")) && !flightLocked
              ? "border-emerald-300 bg-emerald-300 text-black"
              : "border-emerald-300/25 bg-black text-emerald-300 hover:bg-emerald-300/15"
          } disabled:opacity-30`}
        >
          W ↑
        </button>
        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: 0, vy_mps: 0, vz_mps: 0, yaw_rate_radps: -1 })}
          className={`rounded border py-1.5 text-[11px] font-bold ${
            keys.has("KeyE") && !flightLocked
              ? "border-emerald-300 bg-emerald-300 text-black"
              : "border-emerald-300/25 bg-black text-emerald-300 hover:bg-emerald-300/15"
          } disabled:opacity-30`}
        >
          E ↻
        </button>
        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: 0, vy_mps: 0, vz_mps: 1, yaw_rate_radps: 0 })}
          className={`col-span-2 rounded border py-1.5 text-[11px] font-bold ${
            (keys.has("Space") || keys.has("KeyR")) && !flightLocked
              ? "border-emerald-300 bg-emerald-300 text-black"
              : "border-emerald-300/45 bg-emerald-300/10 text-emerald-300 hover:bg-emerald-300/20"
          } disabled:opacity-30`}
        >
          ▲ CLIMB (Space)
        </button>

        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: 0, vy_mps: 1, vz_mps: 0, yaw_rate_radps: 0 })}
          className={`rounded border py-1.5 text-[11px] font-bold ${
            (keys.has("KeyA") || keys.has("ArrowLeft")) && !flightLocked
              ? "border-emerald-300 bg-emerald-300 text-black"
              : "border-emerald-300/25 bg-black text-emerald-300 hover:bg-emerald-300/15"
          } disabled:opacity-30`}
        >
          A ←
        </button>
        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: -1, vy_mps: 0, vz_mps: 0, yaw_rate_radps: 0 })}
          className={`rounded border py-1.5 text-[11px] font-bold ${
            (keys.has("KeyS") || keys.has("ArrowDown")) && !flightLocked
              ? "border-emerald-300 bg-emerald-300 text-black"
              : "border-emerald-300/25 bg-black text-emerald-300 hover:bg-emerald-300/15"
          } disabled:opacity-30`}
        >
          S ↓
        </button>
        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: 0, vy_mps: -1, vz_mps: 0, yaw_rate_radps: 0 })}
          className={`rounded border py-1.5 text-[11px] font-bold ${
            (keys.has("KeyD") || keys.has("ArrowRight")) && !flightLocked
              ? "border-emerald-300 bg-emerald-300 text-black"
              : "border-emerald-300/25 bg-black text-emerald-300 hover:bg-emerald-300/15"
          } disabled:opacity-30`}
        >
          D →
        </button>
        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: 0, vy_mps: 0, vz_mps: -1, yaw_rate_radps: 0 })}
          className={`col-span-2 rounded border py-1.5 text-[11px] font-bold ${
            (keys.has("ShiftLeft") || keys.has("KeyF")) && !flightLocked
              ? "border-amber-300 bg-amber-300 text-black"
              : "border-amber-400/40 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20"
          } disabled:opacity-30`}
        >
          ▼ DESCEND (F)
        </button>
      </div>

      {/* Acrobatic 360-Degree Maneuvers: Z (Roll CCW), X (Backflip), C (Roll CW) */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          disabled={acroLocked}
          onClick={() => void teleop.triggerTrick("ROLL_CCW")}
          title="360° Counter-Clockwise Roll (Key Z — requires ≥ 1.0m AGL)"
          className={`rounded border py-1 text-[9.5px] font-bold tracking-wider transition disabled:opacity-30 ${
            activeTrick === "ROLL_CCW"
              ? "border-sky-300 bg-sky-300 text-black shadow-[0_0_8px_rgba(125,211,252,0.5)]"
              : "border-sky-400/40 bg-sky-400/10 text-sky-300 hover:bg-sky-400/20"
          }`}
        >
          ↺ ROLL CCW (Z)
        </button>
        <button
          type="button"
          disabled={acroLocked}
          onClick={() => void teleop.triggerTrick("BACKFLIP")}
          title="360° Backflip (Key X — requires ≥ 1.0m AGL)"
          className={`rounded border py-1 text-[9.5px] font-bold tracking-wider transition disabled:opacity-30 ${
            activeTrick === "BACKFLIP"
              ? "border-sky-300 bg-sky-300 text-black shadow-[0_0_8px_rgba(125,211,252,0.5)]"
              : "border-sky-400/40 bg-sky-400/10 text-sky-300 hover:bg-sky-400/20"
          }`}
        >
          ⟳ FLIP (X)
        </button>
        <button
          type="button"
          disabled={acroLocked}
          onClick={() => void teleop.triggerTrick("ROLL_CW")}
          title="360° Clockwise Roll (Key C — requires ≥ 1.0m AGL)"
          className={`rounded border py-1 text-[9.5px] font-bold tracking-wider transition disabled:opacity-30 ${
            activeTrick === "ROLL_CW"
              ? "border-sky-300 bg-sky-300 text-black shadow-[0_0_8px_rgba(125,211,252,0.5)]"
              : "border-sky-400/40 bg-sky-400/10 text-sky-300 hover:bg-sky-400/20"
          }`}
        >
          ↻ ROLL CW (C)
        </button>
      </div>

      {/* Quick Actions: Takeoff Assist, Hover, Record, Full-Size RESET */}
      <div className="grid grid-cols-4 gap-1.5">
        <button
          type="button"
          disabled={flightLocked}
          onClick={() => teleop.triggerTakeoffAssist()}
          className={`rounded border py-1.5 text-[10px] font-bold transition disabled:opacity-30 ${
            teleop.takeoffActive
              ? "border-emerald-300 bg-emerald-300 text-black"
              : "border-emerald-300/45 bg-emerald-300/10 text-emerald-300 hover:bg-emerald-300/20"
          }`}
        >
          {teleop.takeoffActive ? "CLIMB..." : "TAKEOFF"}
        </button>
        <button
          type="button"
          disabled={flightLocked}
          onClick={() => teleop.sendZeroHover()}
          className="rounded border border-emerald-300/25 bg-black py-1.5 text-[10px] font-bold text-emerald-300 hover:bg-emerald-300/15 disabled:opacity-30"
        >
          HOVER
        </button>
        <button
          type="button"
          disabled={disabled || busy === "rec"}
          onClick={() => void handleToggleRec()}
          className={`rounded border py-1.5 text-[10px] font-bold disabled:opacity-35 ${
            isRecording
              ? "border-rose-500 bg-rose-500/20 text-rose-300"
              : "border-emerald-300/25 bg-black text-emerald-300 hover:bg-emerald-300/15"
          }`}
        >
          {isRecording ? "■ SAVE" : "● REC"}
        </button>
        <button
          type="button"
          disabled={disabled || busy === "reset"}
          onClick={() => void handleReset()}
          title="Reset Episode & Recharge Battery to 100%"
          className="rounded border border-emerald-300/35 bg-black py-1.5 text-[10px] font-extrabold tracking-wider text-emerald-300 hover:bg-emerald-300/15 disabled:opacity-35"
        >
          RESET
        </button>
      </div>

      {/* Prominent E-Stop */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => void teleop.triggerEstop()}
        className={`w-full rounded-lg border py-1.5 text-xs font-extrabold uppercase tracking-widest transition disabled:opacity-35 ${
          estopActive
            ? "border-red-400 bg-red-700 text-white"
            : "border-red-500/70 bg-red-600/90 text-white hover:bg-red-500"
        }`}
      >
        {estopActive ? "E-STOP LATCHED — CLICK RESET" : "EMERGENCY STOP (ESC)"}
      </button>
    </section>
  );
}
