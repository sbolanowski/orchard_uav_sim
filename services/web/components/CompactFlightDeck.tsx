"use client";

import { useState } from "react";

import { resetEpisode, setMotorsArmed, setRecordingState } from "@/lib/apiClient";
import type { PublicConfig, TelemetryFrame, TeleopCommandPayload } from "@/lib/contracts";
import type { TeleopControlState } from "@/lib/useTeleopControl";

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

/** Compact ergonomic flight control deck with explicit ARM/DISARM motors switch. */
export function CompactFlightDeck({
  config,
  telemetry,
  teleop,
  disabled,
  onEpisodeSaved,
}: CompactFlightDeckProps) {
  const [seedInput, setSeedInput] = useState<number>(config?.default_seed ?? 42);
  const [busy, setBusy] = useState<string | null>(null);

  const motorsArmed = telemetry?.safety.motors_armed ?? false;
  const estopActive = telemetry?.safety.estop_active ?? false;
  const batteryDepleted = (telemetry?.battery.remaining_s ?? 60) <= 0;
  const isRecording = telemetry?.recording ?? false;
  const flightLocked = disabled || !motorsArmed || estopActive || batteryDepleted;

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
      await resetEpisode(seedInput, false);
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
    <section className="flex flex-1 flex-col justify-between gap-2 rounded-xl border border-cockpit-border bg-cockpit-panel p-2.5">
      {/* Primary Motor Arm/Disarm Bar */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={disabled || busy === "arm" || (!motorsArmed && (estopActive || batteryDepleted))}
          onClick={() => void handleToggleArm()}
          className={`flex-1 rounded-lg py-2 font-mono text-xs font-extrabold uppercase tracking-wider transition disabled:opacity-40 ${
            motorsArmed
              ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400 hover:bg-amber-500/30"
              : "bg-emerald-500 text-slate-950 shadow hover:bg-emerald-400"
          }`}
        >
          {motorsArmed ? "■ DISARM MOTORS" : "▶ ARM MOTORS (START)"}
        </button>

        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] text-slate-400">
            SPD {Math.round(teleop.speedScale * 100)}%
          </span>
          <input
            type="range"
            min={config?.teleop.min_speed_scale ?? 0.15}
            max={config?.teleop.max_speed_scale ?? 1.0}
            step={0.05}
            value={teleop.speedScale}
            disabled={flightLocked}
            onChange={(e) => teleop.setSpeedScale(Number(e.target.value))}
            className="w-16 accent-sky-400"
          />
        </div>
      </div>

      {/* Tactile D-Pad + Altitude Cluster (locked while disarmed) */}
      <div className="grid grid-cols-5 gap-1.5">
        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: 0, vy_mps: 0, vz_mps: 0, yaw_rate_radps: 1 })}
          className={`rounded py-1.5 font-mono text-[11px] font-bold ${
            keys.has("KeyQ") && !flightLocked
              ? "bg-sky-400 text-slate-950"
              : "bg-slate-800 text-slate-200 hover:bg-slate-700"
          } disabled:opacity-35`}
        >
          Q ↺
        </button>
        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: 1, vy_mps: 0, vz_mps: 0, yaw_rate_radps: 0 })}
          className={`rounded py-1.5 font-mono text-[11px] font-bold ${
            (keys.has("KeyW") || keys.has("ArrowUp")) && !flightLocked
              ? "bg-sky-400 text-slate-950"
              : "bg-slate-800 text-slate-200 hover:bg-slate-700"
          } disabled:opacity-35`}
        >
          W ↑
        </button>
        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: 0, vy_mps: 0, vz_mps: 0, yaw_rate_radps: -1 })}
          className={`rounded py-1.5 font-mono text-[11px] font-bold ${
            keys.has("KeyE") && !flightLocked
              ? "bg-sky-400 text-slate-950"
              : "bg-slate-800 text-slate-200 hover:bg-slate-700"
          } disabled:opacity-35`}
        >
          E ↻
        </button>
        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: 0, vy_mps: 0, vz_mps: 1, yaw_rate_radps: 0 })}
          className={`col-span-2 rounded py-1.5 font-mono text-[11px] font-bold ${
            (keys.has("Space") || keys.has("KeyR")) && !flightLocked
              ? "bg-emerald-400 text-slate-950"
              : "bg-emerald-600/30 text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-600/50"
          } disabled:opacity-35`}
        >
          ▲ CLIMB (Space)
        </button>

        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: 0, vy_mps: 1, vz_mps: 0, yaw_rate_radps: 0 })}
          className={`rounded py-1.5 font-mono text-[11px] font-bold ${
            (keys.has("KeyA") || keys.has("ArrowLeft")) && !flightLocked
              ? "bg-sky-400 text-slate-950"
              : "bg-slate-800 text-slate-200 hover:bg-slate-700"
          } disabled:opacity-35`}
        >
          A ←
        </button>
        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: -1, vy_mps: 0, vz_mps: 0, yaw_rate_radps: 0 })}
          className={`rounded py-1.5 font-mono text-[11px] font-bold ${
            (keys.has("KeyS") || keys.has("ArrowDown")) && !flightLocked
              ? "bg-sky-400 text-slate-950"
              : "bg-slate-800 text-slate-200 hover:bg-slate-700"
          } disabled:opacity-35`}
        >
          S ↓
        </button>
        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: 0, vy_mps: -1, vz_mps: 0, yaw_rate_radps: 0 })}
          className={`rounded py-1.5 font-mono text-[11px] font-bold ${
            (keys.has("KeyD") || keys.has("ArrowRight")) && !flightLocked
              ? "bg-sky-400 text-slate-950"
              : "bg-slate-800 text-slate-200 hover:bg-slate-700"
          } disabled:opacity-35`}
        >
          D →
        </button>
        <button
          type="button"
          disabled={flightLocked}
          {...bindHold({ vx_mps: 0, vy_mps: 0, vz_mps: -1, yaw_rate_radps: 0 })}
          className={`col-span-2 rounded py-1.5 font-mono text-[11px] font-bold ${
            (keys.has("ShiftLeft") || keys.has("KeyF")) && !flightLocked
              ? "bg-amber-400 text-slate-950"
              : "bg-amber-600/30 text-amber-200 ring-1 ring-amber-500/40 hover:bg-amber-600/50"
          } disabled:opacity-35`}
        >
          ▼ DESCEND (F)
        </button>
      </div>

      {/* Quick Actions: Takeoff Assist, Hover, Record, Reset/Recharge */}
      <div className="grid grid-cols-4 gap-1.5">
        <button
          type="button"
          disabled={flightLocked}
          onClick={() => teleop.triggerTakeoffAssist()}
          className={`rounded py-1.5 font-mono text-[10px] font-bold transition disabled:opacity-35 ${
            teleop.takeoffActive
              ? "bg-emerald-400 text-slate-950"
              : "bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/50 hover:bg-sky-500/40"
          }`}
        >
          {teleop.takeoffActive ? "CLIMBING..." : "TAKEOFF"}
        </button>
        <button
          type="button"
          disabled={flightLocked}
          onClick={() => teleop.sendZeroHover()}
          className="rounded bg-slate-800 py-1.5 font-mono text-[10px] font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-35"
        >
          HOVER
        </button>
        <button
          type="button"
          disabled={disabled || busy === "rec"}
          onClick={() => void handleToggleRec()}
          className={`rounded py-1.5 font-mono text-[10px] font-bold disabled:opacity-40 ${
            isRecording
              ? "bg-rose-500/25 text-rose-300 ring-1 ring-rose-500"
              : "bg-slate-800 text-slate-200 hover:bg-slate-700"
          }`}
        >
          {isRecording ? "■ SAVE" : "● REC"}
        </button>
        <div className="flex items-center gap-1">
          <input
            type="number"
            min={0}
            value={seedInput}
            disabled={disabled}
            onChange={(e) => setSeedInput(Math.max(0, Number(e.target.value)))}
            className="w-11 rounded border border-slate-700 bg-slate-900 px-1 py-1 font-mono text-[10px] text-slate-200"
            title="Episode RNG Seed"
          />
          <button
            type="button"
            disabled={disabled || busy === "reset"}
            onClick={() => void handleReset()}
            title="Reset Episode & Recharge Battery to 100%"
            className="flex-1 rounded bg-slate-800 py-1.5 font-mono text-[10px] font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            RST
          </button>
        </div>
      </div>

      {/* Prominent E-Stop */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => void teleop.triggerEstop()}
        className={`w-full rounded-lg py-1.5 font-mono text-xs font-extrabold uppercase tracking-widest transition disabled:opacity-40 ${
          estopActive
            ? "bg-red-700 text-white ring-2 ring-red-400"
            : "bg-red-600 text-white hover:bg-red-500"
        }`}
      >
        {estopActive ? "E-STOP LATCHED — CLICK RST" : "EMERGENCY STOP (ESC)"}
      </button>
    </section>
  );
}
