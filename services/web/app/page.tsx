"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { DroneViewport3D } from "@/components/DroneViewport3D";
import { DualCameraHud } from "@/components/DualCameraHud";
import { ReplayPanel } from "@/components/ReplayPanel";
import { TelemetryCharts } from "@/components/TelemetryCharts";
import { TeleopControls } from "@/components/TeleopControls";
import {
  fetchHealth,
  fetchPublicConfig,
  fetchReplayDetail,
  fetchReplayList,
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

type ViewMode = "live" | "replay";

export default function CockpitPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("live");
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
          setViewMode("replay");
        }
      } catch {
        // Retry handled on next poll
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
    }, 4000);

    return () => {
      active = false;
      window.clearInterval(healthPoll);
    };
  }, [loadEpisodes]);

  // Live WebSocket subscriptions
  useEffect(() => {
    if (viewMode !== "live" || health?.sim_mode === "replay") {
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
          // Ignore malformed frames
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
          // Ignore malformed frames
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
  }, [viewMode, health?.sim_mode]);

  // Load selected replay detail
  useEffect(() => {
    if (!selectedRunId || viewMode !== "replay") return;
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
  }, [selectedRunId, viewMode]);

  const replayFrames = useMemo<TelemetryFrame[]>(() => {
    if (!replayDetail) return [];
    return replayDetail.telemetry.map((row) =>
      replayRowToTelemetryFrame(replayDetail.summary.run_id, row)
    );
  }, [replayDetail]);

  // Replay playback timer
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

  const isReplay = viewMode === "replay";
  const activeTelemetry = isReplay ? (replayFrames[replayIndex] ?? null) : liveTelemetry;
  const activeHistory = useMemo(() => {
    if (!isReplay) return liveHistory;
    const start = Math.max(0, replayIndex - TELEMETRY_HISTORY_MAX_POINTS + 1);
    return replayFrames.slice(start, replayIndex + 1);
  }, [isReplay, liveHistory, replayFrames, replayIndex]);

  const activeTrail = useMemo(() => {
    if (!isReplay) return liveHistory;
    return replayFrames.slice(0, replayIndex + 1);
  }, [isReplay, liveHistory, replayFrames, replayIndex]);

  const budgetTotal = config?.timing.autonomy_budget_s ?? 60.0;
  const budgetRem = activeTelemetry?.budget_remaining_s ?? budgetTotal;
  const budgetPct = Math.max(0, Math.min(100, (budgetRem / budgetTotal) * 100));

  return (
    <div className="mx-auto flex min-h-screen max-w-[1600px] flex-col gap-3 p-3">
      {/* Top Status & Navigation Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cockpit-border bg-cockpit-panel px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/40 font-bold">
            CG
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-white">
              CitrusGuard-Sim <span className="font-normal text-slate-400">Cockpit</span>
            </h1>
            <p className="font-mono text-[10px] text-slate-400">
              {config ? `${config.mission_name} • Phase ${config.phase}` : "Connecting to API..."}
            </p>
          </div>
        </div>

        {/* Autonomy Budget Gauge */}
        <div className="flex min-w-[210px] flex-col gap-1">
          <div className="flex items-center justify-between font-mono text-[11px]">
            <span className="text-slate-400">AUTONOMY BUDGET</span>
            <span className={budgetRem < 10 ? "font-bold text-red-400" : "text-amber-300"}>
              {budgetRem.toFixed(1)}s / {budgetTotal.toFixed(0)}s
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all ${budgetRem < 10 ? "bg-red-500" : "bg-amber-400"}`}
              style={{ width: `${budgetPct}%` }}
            />
          </div>
        </div>

        {/* Mode Switches & Health Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
              activeTelemetry?.safety.estop_active
                ? "bg-red-500/20 text-red-300 ring-1 ring-red-500"
                : "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
            }`}
          >
            MODE: {activeTelemetry?.mode ?? "WAITING"}
          </span>

          {activeTelemetry?.safety.geofence_clamped && (
            <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300 ring-1 ring-amber-500">
              GEOFENCE CLAMP
            </span>
          )}

          <span
            className={`rounded px-2 py-0.5 font-mono text-[10px] ${
              telemWsConnected ? "bg-sky-500/20 text-sky-300" : "bg-slate-800 text-slate-500"
            }`}
          >
            TELEM {telemWsConnected ? "ON" : "OFF"}
          </span>
          <span
            className={`rounded px-2 py-0.5 font-mono text-[10px] ${
              camWsConnected ? "bg-sky-500/20 text-sky-300" : "bg-slate-800 text-slate-500"
            }`}
          >
            CAMS {camWsConnected ? "ON" : "OFF"}
          </span>

          <div className="ml-1 flex rounded-lg border border-slate-700 bg-slate-900 p-0.5">
            <button
              type="button"
              disabled={health?.sim_mode === "replay"}
              onClick={() => setViewMode("live")}
              className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
                viewMode === "live"
                  ? "bg-sky-500 text-slate-950"
                  : "text-slate-400 hover:text-slate-200 disabled:opacity-40"
              }`}
            >
              Live
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode("replay");
                void loadEpisodes();
              }}
              className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
                viewMode === "replay"
                  ? "bg-sky-500 text-slate-950"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Replay
            </button>
          </div>

          <Link
            href="/training"
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:border-sky-500 hover:text-sky-200"
          >
            Training Studio →
          </Link>
        </div>
      </header>

      {/* Main Split Cockpit */}
      <main className="grid flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="flex flex-col gap-3 lg:col-span-7">
          <DroneViewport3D telemetry={activeTelemetry} config={config} trail={activeTrail} />
          <TeleopControls
            config={config}
            telemetry={activeTelemetry}
            disabled={isReplay || health?.sim_mode === "replay"}
            onEpisodeSaved={() => void loadEpisodes()}
          />
        </div>

        <div className="flex flex-col gap-3 lg:col-span-5">
          <DualCameraHud
            cameras={cameras}
            expectedMarkerIds={config?.landing_pad.aruco_marker_ids ?? [0, 1, 2, 3]}
            isReplayMode={isReplay}
            replayMarkers={activeTelemetry?.aruco_markers ?? []}
          />
          <TelemetryCharts history={activeHistory} />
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
            onSelectEpisode={(id) => {
              setSelectedRunId(id);
              setViewMode("replay");
            }}
            onTogglePlay={() => setReplayPlaying((p) => !p)}
            onSeek={(idx) => {
              setReplayPlaying(false);
              setReplayIndex(idx);
            }}
            onChangeSpeed={(spd) => setReplaySpeed(spd)}
          />
        </div>
      </main>
    </div>
  );
}
