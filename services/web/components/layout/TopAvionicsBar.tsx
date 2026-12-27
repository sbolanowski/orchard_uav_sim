"use client";

import Link from "next/link";

import { MasterCautionButton } from "@/components/controls/MasterCautionButton";
import { setMotorsArmed } from "@/lib/apiClient";
import type { PublicConfig, TelemetryFrame } from "@/lib/contracts";

export type CockpitScreen = "flight" | "arena" | "sensors" | "replay";

interface TopAvionicsBarProps {
  config: PublicConfig | null;
  screen: CockpitScreen;
  onSelectScreen: (screen: CockpitScreen) => void;
  isReplayOnly: boolean;
  activeTelemetry: TelemetryFrame | null;
  liveTelemetry: TelemetryFrame | null;
  teleopWsConnected: boolean;
  teleopLatencyMs: number | null;
  telemWsConnected: boolean;
  camWsConnected: boolean;
}

/** Compact top avionics bar with screen tabs, 3S LiPo battery gauge, fixed-width ARM button, and red Master Caution. */
export function TopAvionicsBar({
  config,
  screen,
  onSelectScreen,
  isReplayOnly,
  activeTelemetry,
  liveTelemetry,
  teleopWsConnected,
  teleopLatencyMs,
  telemWsConnected,
  camWsConnected,
}: TopAvionicsBarProps) {
  const isReplayScreen = screen === "replay";
  const motorsArmed = liveTelemetry?.safety.motors_armed ?? false;
  const battery = activeTelemetry?.battery;
  const batPct = battery?.soc_pct ?? 100.0;
  const batVolt = battery?.voltage_v ?? (config?.battery?.full_voltage_v ?? 12.6);
  const batCurr = battery?.current_a ?? 0.0;
  const batRem = battery?.remaining_s ?? (config?.timing.autonomy_budget_s ?? 60.0);

  const navTabs: ReadonlyArray<{
    id: CockpitScreen;
    label: string;
    keyHint: string;
    disabled?: boolean;
  }> = [
    { id: "flight", label: "Flight HUD", keyHint: "1", disabled: isReplayOnly },
    { id: "arena", label: "Digital Twin", keyHint: "2", disabled: isReplayOnly },
    { id: "sensors", label: "Sensors & Cams", keyHint: "3", disabled: isReplayOnly },
    { id: "replay", label: "Replay & Audit", keyHint: "4" },
  ];

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 rounded-xl border border-emerald-300/25 bg-cockpit-panel px-3">
      <div className="flex items-center gap-2.5">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-300/45 bg-black text-[10px] font-extrabold text-emerald-300">
          OU
        </div>
        <div className="leading-tight">
          <h1 className="text-[11px] font-bold tracking-wider text-emerald-300">orchard_uav_sim</h1>
          <p className="text-[9px] text-emerald-300/55">
            {config ? `${config.mission_name} • P${config.phase}` : "Connecting..."}
          </p>
        </div>

        <nav className="ml-2 flex items-center gap-1 rounded-lg border border-emerald-300/20 bg-black p-0.5">
          {navTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              disabled={tab.disabled}
              onClick={() => onSelectScreen(tab.id)}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[10px] font-semibold tracking-wide transition ${
                screen === tab.id
                  ? "bg-emerald-300 text-black shadow-[0_0_8px_rgba(110,231,183,0.22)]"
                  : "text-emerald-300/75 hover:bg-emerald-300/15 hover:text-emerald-300 disabled:opacity-30"
              }`}
            >
              <span
                className={`rounded px-1 text-[9px] ${
                  screen === tab.id
                    ? "bg-black/20 text-black"
                    : "border border-emerald-300/20 bg-black text-emerald-300/60"
                }`}
              >
                {tab.keyHint}
              </span>
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Simulated 3S LiPo Battery Gauge + Fixed-Width ARM Button + Red Master Caution */}
      <div className="hidden items-center gap-2.5 xl:flex">
        <div className="flex min-w-[230px] flex-col gap-0.5">
          <div className="flex items-center justify-between text-[9.5px]">
            <span className="text-emerald-300/80">
              BAT {batPct.toFixed(0)}% • {batVolt.toFixed(1)}V • {batCurr.toFixed(1)}A
            </span>
            <span
              className={
                battery?.low_warning
                  ? "font-bold text-red-400"
                  : "font-bold text-emerald-300"
              }
            >
              {batRem.toFixed(1)}s
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full border border-emerald-300/20 bg-black">
            <div
              className={`h-full transition-all ${
                battery?.low_warning ? "bg-red-500" : "bg-emerald-300"
              }`}
              style={{ width: `${Math.max(0, Math.min(100, batPct))}%` }}
            />
          </div>
        </div>

        {!isReplayOnly && !isReplayScreen && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void setMotorsArmed(!motorsArmed).catch(() => undefined)}
              disabled={
                !motorsArmed && ((liveTelemetry?.safety.estop_active ?? false) || batRem <= 0)
              }
              className={`w-[116px] shrink-0 rounded-md border py-1 text-center text-[9.5px] font-extrabold uppercase tracking-wider transition disabled:opacity-35 ${
                motorsArmed
                  ? "border-emerald-300 bg-emerald-400/90 text-black shadow-[0_0_9px_rgba(110,231,183,0.36)] hover:bg-emerald-300"
                  : "border-emerald-300/45 bg-black text-emerald-300 hover:bg-emerald-300/15"
              }`}
            >
              {motorsArmed ? "ARMED" : "ARM MOTORS"}
            </button>
            <MasterCautionButton
              active={battery?.low_warning ?? false}
              socPct={batPct}
              compact
            />
          </div>
        )}
      </div>

      {/* Status Pills & Studio Route */}
      <div className="flex items-center gap-1.5 text-[9.5px]">
        <span
          className={`rounded px-2 py-0.5 font-bold ${
            activeTelemetry?.safety.estop_active
              ? "border border-red-500 bg-red-500/20 text-red-300"
              : "border border-emerald-300/40 bg-emerald-300/10 text-emerald-300"
          }`}
        >
          {activeTelemetry?.mode ?? "DISARMED"}
        </span>

        {!isReplayOnly && (
          <>
            <span
              className={`rounded border px-1.5 py-0.5 ${
                teleopWsConnected
                  ? "border-emerald-300/40 bg-emerald-300/10 text-emerald-300"
                  : "border-emerald-300/15 bg-black text-emerald-300/35"
              }`}
              title="Low-latency WebSocket teleop RTT"
            >
              CMD {teleopWsConnected ? (teleopLatencyMs ? `${teleopLatencyMs}ms` : "WS") : "OFF"}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 ${
                telemWsConnected
                  ? "border-emerald-300/40 bg-emerald-300/10 text-emerald-300"
                  : "border-emerald-300/15 bg-black text-emerald-300/35"
              }`}
              title={
                activeTelemetry?.performance
                  ? `Sim RTF: ${activeTelemetry.performance.sim_rtf.toFixed(2)}x | Physics: ${activeTelemetry.performance.physics_hz.toFixed(0)} Hz`
                  : "Telemetry WebSocket stream"
              }
            >
              TEL
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 ${
                camWsConnected
                  ? "border-emerald-300/40 bg-emerald-300/10 text-emerald-300"
                  : "border-emerald-300/15 bg-black text-emerald-300/35"
              }`}
              title={
                activeTelemetry?.performance
                  ? `OSMesa Camera: ${activeTelemetry.performance.camera_fps.toFixed(1)} fps`
                  : "Dual-camera WebSocket stream"
              }
            >
              CAM
            </span>
          </>
        )}

        <Link
          href="/training"
          className="rounded border border-emerald-300/25 bg-black px-2 py-1 text-[9.5px] text-emerald-300/80 hover:border-emerald-300 hover:text-emerald-300"
        >
          Training →
        </Link>
      </div>
    </header>
  );
}
