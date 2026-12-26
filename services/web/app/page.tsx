"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { CompactFlightDeck } from "@/components/CompactFlightDeck";
import { DroneViewport3D } from "@/components/DroneViewport3D";
import { FighterJetHud } from "@/components/FighterJetHud";
import { PrimaryFlightDisplay } from "@/components/PrimaryFlightDisplay";
import { ReplayPanel } from "@/components/ReplayPanel";
import { SensorsSuiteView } from "@/components/SensorsSuiteView";
import { TelemetryCharts } from "@/components/TelemetryCharts";
import {
  fetchHealth,
  fetchPublicConfig,
  fetchReplayDetail,
  fetchReplayList,
  setMotorsArmed,
} from "@/lib/apiClient";
import {
  DEFAULT_WS_BASE_URL,
  REPLAY_TICK_BASE_HZ,
  TELEMETRY_HISTORY_MAX_POINTS,
  WS_RECONNECT_DELAY_MS,
} from "@/lib/constants";
import {
  replayRowToTelemetryFrame,
  type CameraBundle,
  type EpisodeDetail,
  type EpisodeSummary,
  type HealthResponse,
  type PublicConfig,
  type TelemetryFrame,
} from "@/lib/contracts";
import { useTeleopControl } from "@/lib/useTeleopControl";

type CockpitScreen = "flight" | "arena" | "sensors" | "replay";

export default function CockpitPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [screen, setScreen] = useState<CockpitScreen>("flight");
  const [showDownwardPip, setShowDownwardPip] = useState(true);
  const [telemWsConnected, setTelemWsConnected] = useState(false);
  const [camWsConnected, setCamWsConnected] = useState(false);

  const [liveTelemetry, setLiveTelemetry] = useState<TelemetryFrame | null>(null);
  const [liveHistory, setLiveHistory] = useState<TelemetryFrame[]>([]);
  const [cameras, setCameras] = useState<CameraBundle | null>(null);

  const [episodes, setEpisodes] = useState<EpisodeSummary[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [replayDetail, setReplayDetail] = useState<EpisodeDetail | null>(null);
  const [replayIndex, setReplayIndex] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(1);
  const [replayLoading, setReplayLoading] = useState(false);

  const isReplayOnly = health?.sim_mode === "replay";
  const isReplayScreen = screen === "replay";
  const motorsArmed = liveTelemetry?.safety.motors_armed ?? false;
  const teleopEnabled = !isReplayOnly && !isReplayScreen && motorsArmed;

  // Global low-latency WebSocket teleoperation active only when live AND motors are armed
  const teleop = useTeleopControl(config, teleopEnabled);

  const loadEpisodes = useCallback(async () => {
    try {
      const list = await fetchReplayList();
      setEpisodes(list);
      if (list.length > 0 && selectedRunId === null) {
        setSelectedRunId(list[0].run_id);
      }
    } catch {
      // Gateway may still be booting
    }
  }, [selectedRunId]);

  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      try {
        const [h, cfg] = await Promise.all([fetchHealth(), fetchPublicConfig()]);
        if (!active) return;
        setHealth(h);
        setConfig(cfg);
        if (h.sim_mode === "replay") {
          setScreen("replay");
        }
      } catch {
        // Retry handled by poll
      }
    };
    void bootstrap();
    void loadEpisodes();

    const healthPoll = window.setInterval(() => {
      void fetchHealth()
        .then((h) => {
          if (active) setHealth(h);
        })
        .catch(() => undefined);
    }, 5000);

    return () => {
      active = false;
      window.clearInterval(healthPoll);
    };
  }, [loadEpisodes]);

  // Quick numeric screen switching (keys 1-4 when not typing in an input)
  useEffect(() => {
    const onSwitchKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (event.key === "1" && !isReplayOnly) setScreen("flight");
      else if (event.key === "2" && !isReplayOnly) setScreen("arena");
      else if (event.key === "3" && !isReplayOnly) setScreen("sensors");
      else if (event.key === "4") {
        setScreen("replay");
        void loadEpisodes();
      }
    };
    window.addEventListener("keydown", onSwitchKey);
    return () => window.removeEventListener("keydown", onSwitchKey);
  }, [isReplayOnly, loadEpisodes]);

  // Live Telemetry & Camera WebSocket subscriptions
  useEffect(() => {
    if (isReplayOnly) {
      setTelemWsConnected(false);
      setCamWsConnected(false);
      return;
    }

    let closed = false;
    let telemWs: WebSocket | null = null;
    let camWs: WebSocket | null = null;
    let telemRetry: number | null = null;
    let camRetry: number | null = null;

    const connectTelemetry = () => {
      if (closed) return;
      telemWs = new WebSocket(`${DEFAULT_WS_BASE_URL}/ws/telemetry`);
      telemWs.onopen = () => setTelemWsConnected(true);
      telemWs.onclose = () => {
        setTelemWsConnected(false);
        if (!closed) {
          telemRetry = window.setTimeout(connectTelemetry, WS_RECONNECT_DELAY_MS);
        }
      };
      telemWs.onmessage = (event) => {
        try {
          const frame = JSON.parse(String(event.data)) as TelemetryFrame;
          setLiveTelemetry(frame);
          setLiveHistory((prev) => {
            if (prev.length > 0 && prev[prev.length - 1].run_id !== frame.run_id) {
              return [frame];
            }
            const next = [...prev, frame];
            return next.length > TELEMETRY_HISTORY_MAX_POINTS
              ? next.slice(next.length - TELEMETRY_HISTORY_MAX_POINTS)
              : next;
          });
        } catch {
          // Ignore malformed payloads
        }
      };
    };

    const connectCameras = () => {
      if (closed) return;
      camWs = new WebSocket(`${DEFAULT_WS_BASE_URL}/ws/cameras`);
      camWs.onopen = () => setCamWsConnected(true);
      camWs.onclose = () => {
        setCamWsConnected(false);
        if (!closed) {
          camRetry = window.setTimeout(connectCameras, WS_RECONNECT_DELAY_MS);
        }
      };
      camWs.onmessage = (event) => {
        try {
          const bundle = JSON.parse(String(event.data)) as CameraBundle;
          setCameras(bundle);
        } catch {
          // Ignore malformed payloads
        }
      };
    };

    connectTelemetry();
    connectCameras();

    return () => {
      closed = true;
      if (telemRetry !== null) window.clearTimeout(telemRetry);
      if (camRetry !== null) window.clearTimeout(camRetry);
      telemWs?.close();
      camWs?.close();
    };
  }, [isReplayOnly]);

  // Load selected replay episode
  useEffect(() => {
    if (!selectedRunId || !isReplayScreen) return;
    let active = true;
    setReplayLoading(true);
    setReplayPlaying(false);
    void fetchReplayDetail(selectedRunId)
      .then((detail) => {
        if (!active) return;
        setReplayDetail(detail);
        setReplayIndex(0);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setReplayLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedRunId, isReplayScreen]);

  const replayFrames = useMemo<TelemetryFrame[]>(() => {
    if (!replayDetail) return [];
    return replayDetail.telemetry.map((row) =>
      replayRowToTelemetryFrame(replayDetail.summary.run_id, row)
    );
  }, [replayDetail]);

  useEffect(() => {
    if (!replayPlaying || replayFrames.length === 0) return;
    const intervalMs = Math.max(16, Math.round(1000 / (REPLAY_TICK_BASE_HZ * replaySpeed)));
    const timer = window.setInterval(() => {
      setReplayIndex((idx) => {
        if (idx + 1 >= replayFrames.length) {
          setReplayPlaying(false);
          return idx;
        }
        return idx + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [replayPlaying, replaySpeed, replayFrames.length]);

  const activeTelemetry = isReplayScreen ? (replayFrames[replayIndex] ?? null) : liveTelemetry;
  const activeHistory = useMemo(() => {
    if (!isReplayScreen) return liveHistory;
    const start = Math.max(0, replayIndex - TELEMETRY_HISTORY_MAX_POINTS + 1);
    return replayFrames.slice(start, replayIndex + 1);
  }, [isReplayScreen, liveHistory, replayFrames, replayIndex]);

  const activeTrail = useMemo(() => {
    if (!isReplayScreen) return liveHistory;
    return replayFrames.slice(0, replayIndex + 1);
  }, [isReplayScreen, liveHistory, replayFrames, replayIndex]);

  const battery = activeTelemetry?.battery;
  const batPct = battery?.soc_pct ?? 100.0;
  const batVolt = battery?.voltage_v ?? (config?.battery?.full_voltage_v ?? 12.6);
  const batCurr = battery?.current_a ?? 0.0;
  const batRem = battery?.remaining_s ?? (config?.timing.autonomy_budget_s ?? 60.0);
  const expectedMarkers = config?.landing_pad.aruco_marker_ids ?? [0, 1, 2, 3];

  const navTabs: ReadonlyArray<{ id: CockpitScreen; label: string; keyHint: string; disabled?: boolean }> = [
    { id: "flight", label: "Flight HUD", keyHint: "1", disabled: isReplayOnly },
    { id: "arena", label: "3D Arena", keyHint: "2", disabled: isReplayOnly },
    { id: "sensors", label: "Sensors & Cams", keyHint: "3", disabled: isReplayOnly },
    { id: "replay", label: "Replay & Audit", keyHint: "4" },
  ];

  return (
    <div className="flex h-screen w-screen flex-col gap-2.5 overflow-hidden bg-black p-2.5 text-emerald-300">
      {/* Compact Zero-Scroll Top Avionics Navigation Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 rounded-xl border border-emerald-300/25 bg-cockpit-panel px-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-300/50 bg-black font-mono text-xs font-extrabold text-emerald-300 shadow-[0_0_10px_rgba(110,231,183,0.2)]">
            CG
          </div>
          <div className="leading-tight">
            <h1 className="text-xs font-bold tracking-wider text-emerald-300">CITRUSGUARD-SIM</h1>
            <p className="font-mono text-[9px] text-emerald-300/55">
              {config ? `${config.mission_name} • P${config.phase}` : "Connecting..."}
            </p>
          </div>

          {/* Dedicated Multi-Screen Switcher */}
          <nav className="ml-2 flex items-center gap-1 rounded-lg border border-emerald-300/20 bg-black p-0.5">
            {navTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                disabled={tab.disabled}
                onClick={() => {
                  setScreen(tab.id);
                  if (tab.id === "replay") void loadEpisodes();
                }}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                  screen === tab.id
                    ? "bg-emerald-300 text-black shadow-[0_0_12px_rgba(110,231,183,0.3)]"
                    : "text-emerald-300/75 hover:bg-emerald-300/15 hover:text-emerald-300 disabled:opacity-30"
                }`}
              >
                <span
                  className={`rounded px-1 font-mono text-[9px] ${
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

        {/* Center Simulated Battery Sensor Bar + Quick Arm Toggle */}
        <div className="hidden items-center gap-2.5 xl:flex">
          <div className="flex min-w-[235px] flex-col gap-0.5">
            <div className="flex items-center justify-between font-mono text-[10px]">
              <span className="text-emerald-300/80">
                BAT {batPct.toFixed(0)}% • {batVolt.toFixed(1)}V • {batCurr.toFixed(1)}A
              </span>
              <span
                className={
                  battery?.critical
                    ? "font-bold text-red-400"
                    : battery?.low_warning
                      ? "font-bold text-amber-300"
                      : "font-bold text-emerald-300"
                }
              >
                {batRem.toFixed(1)}s
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full border border-emerald-300/20 bg-black">
              <div
                className={`h-full transition-all ${
                  battery?.critical
                    ? "bg-red-500"
                    : battery?.low_warning
                      ? "bg-amber-400"
                      : "bg-emerald-300"
                }`}
                style={{ width: `${Math.max(0, Math.min(100, batPct))}%` }}
              />
            </div>
          </div>

          {!isReplayOnly && !isReplayScreen && (
            <button
              type="button"
              onClick={() => void setMotorsArmed(!motorsArmed).catch(() => undefined)}
              disabled={
                !motorsArmed &&
                ((liveTelemetry?.safety.estop_active ?? false) || batRem <= 0)
              }
              className={`rounded-md px-2.5 py-1 font-mono text-[10px] font-extrabold uppercase tracking-wide transition disabled:opacity-35 ${
                motorsArmed
                  ? "border border-amber-400/70 bg-black text-amber-300 hover:bg-amber-400/15"
                  : "bg-emerald-300 text-black hover:bg-emerald-200"
              }`}
            >
              {motorsArmed ? "DISARM" : "ARM MOTORS"}
            </button>
          )}
        </div>

        {/* Right Telemetry Status & Quick Links */}
        <div className="flex items-center gap-1.5 font-mono text-[10px]">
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
                  teleop.wsConnected
                    ? "border-emerald-300/40 bg-emerald-300/10 text-emerald-300"
                    : "border-emerald-300/15 bg-black text-emerald-300/35"
                }`}
                title="Low-latency WebSocket teleop RTT"
              >
                CMD {teleop.wsConnected ? (teleop.latencyMs ? `${teleop.latencyMs}ms` : "WS") : "OFF"}
              </span>
              <span
                className={`rounded border px-1.5 py-0.5 ${
                  telemWsConnected
                    ? "border-emerald-300/40 bg-emerald-300/10 text-emerald-300"
                    : "border-emerald-300/15 bg-black text-emerald-300/35"
                }`}
              >
                TEL
              </span>
              <span
                className={`rounded border px-1.5 py-0.5 ${
                  camWsConnected
                    ? "border-emerald-300/40 bg-emerald-300/10 text-emerald-300"
                    : "border-emerald-300/15 bg-black text-emerald-300/35"
                }`}
              >
                CAM
              </span>
            </>
          )}

          <Link
            href="/training"
            className="rounded border border-emerald-300/25 bg-black px-2 py-1 text-[10px] text-emerald-300/80 hover:border-emerald-300 hover:text-emerald-300"
          >
            Training →
          </Link>
        </div>
      </header>

      {/* Main Zero-Scroll Screen Stage */}
      <main className="min-h-0 flex-1 overflow-hidden">
        {screen === "flight" && (
          <div className="grid h-full min-h-0 grid-cols-12 gap-2.5">
            {/* Left/Center 8 cols: Full Fighter-Jet FPV HUD */}
            <div className="col-span-12 min-h-0 lg:col-span-8">
              <FighterJetHud
                cameras={cameras}
                telemetry={activeTelemetry}
                expectedMarkerIds={expectedMarkers}
                latencyMs={teleop.latencyMs}
                wsTeleopConnected={teleop.wsConnected}
                showDownwardPip={showDownwardPip}
                onTogglePip={() => setShowDownwardPip((v) => !v)}
              />
            </div>

            {/* Right 4 cols: Primary Flight Display + Compact Flight Controls */}
            <div className="col-span-12 flex min-h-0 flex-col gap-2.5 overflow-hidden lg:col-span-4">
              <PrimaryFlightDisplay telemetry={activeTelemetry} />
              <CompactFlightDeck
                config={config}
                telemetry={activeTelemetry}
                teleop={teleop}
                disabled={isReplayOnly || isReplayScreen}
                onEpisodeSaved={() => void loadEpisodes()}
              />
            </div>
          </div>
        )}

        {screen === "arena" && (
          <div className="grid h-full min-h-0 grid-cols-12 gap-2.5">
            {/* Left 9 cols: Full-Height 3D Orchard Viewport */}
            <div className="col-span-12 min-h-0 lg:col-span-9">
              <DroneViewport3D telemetry={activeTelemetry} config={config} trail={activeTrail} />
            </div>

            {/* Right 3 cols: PFD + Flight Deck */}
            <div className="col-span-12 flex min-h-0 flex-col gap-2.5 overflow-hidden lg:col-span-3">
              <PrimaryFlightDisplay telemetry={activeTelemetry} />
              <CompactFlightDeck
                config={config}
                telemetry={activeTelemetry}
                teleop={teleop}
                disabled={isReplayOnly || isReplayScreen}
                onEpisodeSaved={() => void loadEpisodes()}
              />
            </div>
          </div>
        )}

        {screen === "sensors" && (
          <SensorsSuiteView
            cameras={cameras}
            telemetry={activeTelemetry}
            history={activeHistory}
            expectedMarkerIds={expectedMarkers}
            isReplayOnly={isReplayOnly}
          />
        )}

        {screen === "replay" && (
          <div className="grid h-full min-h-0 grid-cols-12 gap-2.5">
            <div className="col-span-12 min-h-0 overflow-y-auto lg:col-span-4">
              <ReplayPanel
                episodes={episodes}
                selectedRunId={selectedRunId}
                totalFrames={replayFrames.length}
                currentIndex={replayIndex}
                isPlaying={replayPlaying}
                speedMultiplier={replaySpeed}
                events={replayDetail?.events ?? []}
                loading={replayLoading}
                onRefresh={() => void loadEpisodes()}
                onSelectEpisode={(id) => setSelectedRunId(id)}
                onTogglePlay={() => setReplayPlaying((p) => !p)}
                onSeek={(idx) => {
                  setReplayPlaying(false);
                  setReplayIndex(idx);
                }}
                onChangeSpeed={(spd) => setReplaySpeed(spd)}
              />
            </div>
            <div className="col-span-12 grid min-h-0 grid-rows-12 gap-2.5 lg:col-span-8">
              <div className="row-span-7 min-h-0">
                <DroneViewport3D telemetry={activeTelemetry} config={config} trail={activeTrail} />
              </div>
              <div className="row-span-5 min-h-0 overflow-hidden">
                <TelemetryCharts history={activeHistory} />
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
