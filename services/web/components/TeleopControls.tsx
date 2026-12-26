"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  resetEpisode,
  sendTeleopCommand,
  setRecordingState,
  triggerEmergencyStop,
} from "@/lib/apiClient";
import { TELEOP_HEARTBEAT_INTERVAL_MS } from "@/lib/constants";
import type { PublicConfig, TelemetryFrame, TeleopCommandPayload } from "@/lib/contracts";

interface TeleopControlsProps {
  config: PublicConfig | null;
  telemetry: TelemetryFrame | null;
  disabled: boolean;
  onEpisodeSaved: () => void;
}

const ZERO_CMD: TeleopCommandPayload = {
  vx_mps: 0,
  vy_mps: 0,
  vz_mps: 0,
  yaw_rate_radps: 0,
};

/** Keyboard + touch/pointer manual teleoperation console with Recording, Reset, and E-Stop. */
export function TeleopControls({
  config,
  telemetry,
  disabled,
  onEpisodeSaved,
}: TeleopControlsProps) {
  const [speedScale, setSpeedScale] = useState<number>(
    config?.teleop.default_speed_scale ?? 0.6
  );
  const [seedInput, setSeedInput] = useState<number>(config?.default_seed ?? 42);
  const [activeKeys, setActiveKeys] = useState<Set<string>>(new Set());
  const [buttonCommand, setButtonCommand] = useState<TeleopCommandPayload>(ZERO_CMD);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const activeKeysRef = useRef<Set<string>>(new Set());
  const buttonCommandRef = useRef<TeleopCommandPayload>(ZERO_CMD);
  const speedScaleRef = useRef<number>(speedScale);

  useEffect(() => {
    if (config) {
      setSpeedScale(config.teleop.default_speed_scale);
      setSeedInput(config.default_seed);
    }
  }, [config]);

  useEffect(() => {
    speedScaleRef.current = speedScale;
  }, [speedScale]);

  useEffect(() => {
    buttonCommandRef.current = buttonCommand;
  }, [buttonCommand]);

  const computeCommand = useCallback((): TeleopCommandPayload => {
    const maxXy = (config?.teleop.max_linear_vel_xy_mps ?? 2.5) * speedScaleRef.current;
    const maxZ = (config?.teleop.max_linear_vel_z_mps ?? 1.5) * speedScaleRef.current;
    const maxYaw = (config?.teleop.max_yaw_rate_radps ?? 1.5) * speedScaleRef.current;

    const keys = activeKeysRef.current;
    const btn = buttonCommandRef.current;

    let vx = btn.vx_mps * maxXy;
    let vy = btn.vy_mps * maxXy;
    let vz = btn.vz_mps * maxZ;
    let yawRate = btn.yaw_rate_radps * maxYaw;

    if (keys.has("KeyW") || keys.has("ArrowUp")) vx += maxXy;
    if (keys.has("KeyS") || keys.has("ArrowDown")) vx -= maxXy;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) vy += maxXy;
    if (keys.has("KeyD") || keys.has("ArrowRight")) vy -= maxXy;
    if (keys.has("Space") || keys.has("KeyR")) vz += maxZ;
    if (keys.has("ShiftLeft") || keys.has("ShiftRight") || keys.has("KeyF")) vz -= maxZ;
    if (keys.has("KeyQ")) yawRate += maxYaw;
    if (keys.has("KeyE")) yawRate -= maxYaw;

    return {
      vx_mps: Math.max(-maxXy, Math.min(maxXy, vx)),
      vy_mps: Math.max(-maxXy, Math.min(maxXy, vy)),
      vz_mps: Math.max(-maxZ, Math.min(maxZ, vz)),
      yaw_rate_radps: Math.max(-maxYaw, Math.min(maxYaw, yawRate)),
    };
  }, [config]);

  const handleEstop = useCallback(async () => {
    if (disabled) return;
    setBusyAction("estop");
    try {
      await triggerEmergencyStop();
      setFeedback("Emergency Stop engaged. Click Reset to re-arm.");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Failed to trigger E-Stop");
    } finally {
      setBusyAction(null);
    }
  }, [disabled]);

  useEffect(() => {
    if (disabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      if (event.code === "Escape") {
        event.preventDefault();
        void handleEstop();
        return;
      }
      const controlled = [
        "KeyW",
        "KeyA",
        "KeyS",
        "KeyD",
        "KeyQ",
        "KeyE",
        "KeyR",
        "KeyF",
        "Space",
        "ShiftLeft",
        "ShiftRight",
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
      ];
      if (!controlled.includes(event.code)) return;
      event.preventDefault();
      if (!activeKeysRef.current.has(event.code)) {
        const next = new Set(activeKeysRef.current);
        next.add(event.code);
        activeKeysRef.current = next;
        setActiveKeys(next);
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (activeKeysRef.current.has(event.code)) {
        const next = new Set(activeKeysRef.current);
        next.delete(event.code);
        activeKeysRef.current = next;
        setActiveKeys(next);
      }
    };

    const onBlur = () => {
      activeKeysRef.current = new Set();
      setActiveKeys(new Set());
      setButtonCommand(ZERO_CMD);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    const timer = window.setInterval(() => {
      const cmd = computeCommand();
      const hasInput =
        cmd.vx_mps !== 0 ||
        cmd.vy_mps !== 0 ||
        cmd.vz_mps !== 0 ||
        cmd.yaw_rate_radps !== 0;
      if (hasInput) {
        void sendTeleopCommand(cmd).catch(() => undefined);
      }
    }, TELEOP_HEARTBEAT_INTERVAL_MS);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      window.clearInterval(timer);
    };
  }, [disabled, computeCommand, handleEstop]);

  const handleReset = async () => {
    if (disabled) return;
    setBusyAction("reset");
    try {
      const res = await resetEpisode(seedInput, false);
      setFeedback(`Reset episode (seed ${seedInput}) -> ${res.run_id}`);
      onEpisodeSaved();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Reset failed");
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleRecording = async () => {
    if (disabled) return;
    const nextState = !(telemetry?.recording ?? false);
    setBusyAction("record");
    try {
      await setRecordingState(nextState);
      setFeedback(nextState ? "Recording telemetry & audit events..." : "Episode saved to artifacts.");
      if (!nextState) {
        window.setTimeout(onEpisodeSaved, 350);
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Recording toggle failed");
    } finally {
      setBusyAction(null);
    }
  };

  const bindHoldButton = (cmd: TeleopCommandPayload) => ({
    onPointerDown: () => {
      if (!disabled) setButtonCommand(cmd);
    },
    onPointerUp: () => setButtonCommand(ZERO_CMD),
    onPointerLeave: () => setButtonCommand(ZERO_CMD),
  });

  const isRecording = telemetry?.recording ?? false;
  const estopActive = telemetry?.safety.estop_active ?? false;

  return (
    <section className="rounded-xl border border-cockpit-border bg-cockpit-panel p-3">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          Manual Teleoperation (Phase 0)
        </h2>
        <span className="font-mono text-[10px] text-slate-400">
          WASD Move • Space/R Up • Shift/F Down • Q/E Yaw • Esc E-Stop
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {/* Horizontal Pad */}
        <div className="flex flex-col items-center justify-center rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
          <span className="mb-1.5 text-[10px] uppercase tracking-wide text-slate-400">
            Planar Translation (FLU)
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              disabled={disabled}
              {...bindHoldButton({ vx_mps: 0, vy_mps: 0, vz_mps: 0, yaw_rate_radps: 1 })}
              className={`rounded px-2.5 py-2 text-xs font-semibold ${
                activeKeys.has("KeyQ") ? "bg-sky-500 text-slate-950" : "bg-slate-800 text-slate-200 hover:bg-slate-700"
              } disabled:opacity-40`}
            >
              Q ↺
            </button>
            <button
              type="button"
              disabled={disabled}
              {...bindHoldButton({ vx_mps: 1, vy_mps: 0, vz_mps: 0, yaw_rate_radps: 0 })}
              className={`rounded px-2.5 py-2 text-xs font-semibold ${
                activeKeys.has("KeyW") || activeKeys.has("ArrowUp")
                  ? "bg-sky-500 text-slate-950"
                  : "bg-slate-800 text-slate-200 hover:bg-slate-700"
              } disabled:opacity-40`}
            >
              W ↑
            </button>
            <button
              type="button"
              disabled={disabled}
              {...bindHoldButton({ vx_mps: 0, vy_mps: 0, vz_mps: 0, yaw_rate_radps: -1 })}
              className={`rounded px-2.5 py-2 text-xs font-semibold ${
                activeKeys.has("KeyE") ? "bg-sky-500 text-slate-950" : "bg-slate-800 text-slate-200 hover:bg-slate-700"
              } disabled:opacity-40`}
            >
              E ↻
            </button>
            <button
              type="button"
              disabled={disabled}
              {...bindHoldButton({ vx_mps: 0, vy_mps: 1, vz_mps: 0, yaw_rate_radps: 0 })}
              className={`rounded px-2.5 py-2 text-xs font-semibold ${
                activeKeys.has("KeyA") || activeKeys.has("ArrowLeft")
                  ? "bg-sky-500 text-slate-950"
                  : "bg-slate-800 text-slate-200 hover:bg-slate-700"
              } disabled:opacity-40`}
            >
              A ←
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => void sendTeleopCommand(ZERO_CMD).catch(() => undefined)}
              className="rounded bg-slate-900 px-2.5 py-2 text-[11px] font-mono text-slate-400 ring-1 ring-slate-700 hover:bg-slate-800 disabled:opacity-40"
            >
              HOVER
            </button>
            <button
              type="button"
              disabled={disabled}
              {...bindHoldButton({ vx_mps: 0, vy_mps: -1, vz_mps: 0, yaw_rate_radps: 0 })}
              className={`rounded px-2.5 py-2 text-xs font-semibold ${
                activeKeys.has("KeyD") || activeKeys.has("ArrowRight")
                  ? "bg-sky-500 text-slate-950"
                  : "bg-slate-800 text-slate-200 hover:bg-slate-700"
              } disabled:opacity-40`}
            >
              D →
            </button>
            <div />
            <button
              type="button"
              disabled={disabled}
              {...bindHoldButton({ vx_mps: -1, vy_mps: 0, vz_mps: 0, yaw_rate_radps: 0 })}
              className={`rounded px-2.5 py-2 text-xs font-semibold ${
                activeKeys.has("KeyS") || activeKeys.has("ArrowDown")
                  ? "bg-sky-500 text-slate-950"
                  : "bg-slate-800 text-slate-200 hover:bg-slate-700"
              } disabled:opacity-40`}
            >
              S ↓
            </button>
            <div />
          </div>
        </div>

        {/* Altitude & Speed Scale */}
        <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
          <div>
            <span className="text-[10px] uppercase tracking-wide text-slate-400">
              Altitude Control
            </span>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={disabled}
                {...bindHoldButton({ vx_mps: 0, vy_mps: 0, vz_mps: 1, yaw_rate_radps: 0 })}
                className={`rounded py-2.5 text-xs font-semibold ${
                  activeKeys.has("Space") || activeKeys.has("KeyR")
                    ? "bg-emerald-400 text-slate-950"
                    : "bg-emerald-600/30 text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-600/50"
                } disabled:opacity-40`}
              >
                ▲ CLIMB (Space)
              </button>
              <button
                type="button"
                disabled={disabled}
                {...bindHoldButton({ vx_mps: 0, vy_mps: 0, vz_mps: -1, yaw_rate_radps: 0 })}
                className={`rounded py-2.5 text-xs font-semibold ${
                  activeKeys.has("ShiftLeft") || activeKeys.has("KeyF")
                    ? "bg-amber-400 text-slate-950"
                    : "bg-amber-600/30 text-amber-200 ring-1 ring-amber-500/40 hover:bg-amber-600/50"
                } disabled:opacity-40`}
              >
                ▼ DESCEND (F)
              </button>
            </div>
          </div>

          <div className="mt-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Speed Scale</span>
              <span className="font-mono text-sky-300">{Math.round(speedScale * 100)}%</span>
            </div>
            <input
              type="range"
              min={config?.teleop.min_speed_scale ?? 0.1}
              max={config?.teleop.max_speed_scale ?? 1.0}
              step={0.05}
              value={speedScale}
              disabled={disabled}
              onChange={(e) => setSpeedScale(Number(e.target.value))}
              className="mt-1 w-full accent-sky-400"
            />
          </div>
        </div>

        {/* Episode & Safety Controls */}
        <div className="flex flex-col justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
          <div className="flex items-center gap-2">
            <label className="text-[11px] text-slate-400" htmlFor="seed-input">
              Seed
            </label>
            <input
              id="seed-input"
              type="number"
              min={0}
              value={seedInput}
              disabled={disabled}
              onChange={(e) => setSeedInput(Math.max(0, Number(e.target.value)))}
              className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-slate-100"
            />
            <button
              type="button"
              disabled={disabled || busyAction === "reset"}
              onClick={() => void handleReset()}
              className="flex-1 rounded bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              Reset
            </button>
          </div>

          <button
            type="button"
            disabled={disabled || busyAction === "record"}
            onClick={() => void handleToggleRecording()}
            className={`rounded px-3 py-2 text-xs font-semibold transition disabled:opacity-40 ${
              isRecording
                ? "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500 hover:bg-rose-500/30"
                : "bg-sky-500/20 text-sky-200 ring-1 ring-sky-500/50 hover:bg-sky-500/30"
            }`}
          >
            {isRecording ? "■ Stop & Save Episode" : "● Record Episode (Parquet)"}
          </button>

          <button
            type="button"
            disabled={disabled || busyAction === "estop"}
            onClick={() => void handleEstop()}
            className={`rounded px-3 py-2.5 text-xs font-bold uppercase tracking-wider transition disabled:opacity-40 ${
              estopActive
                ? "bg-red-700 text-white ring-2 ring-red-400"
                : "bg-red-600 text-white hover:bg-red-500"
            }`}
          >
            {estopActive ? "E-STOP LATCHED (RESET TO RE-ARM)" : "EMERGENCY STOP (ESC)"}
          </button>
        </div>
      </div>

      {feedback && (
        <p className="mt-2 rounded bg-slate-900/90 px-2.5 py-1 font-mono text-[11px] text-slate-300">
          {feedback}
        </p>
      )}
    </section>
  );
}
