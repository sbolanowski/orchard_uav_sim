"use client";

import { REPLAY_SPEED_OPTIONS } from "@/lib/constants";
import type { AuditEvent, EpisodeSummary } from "@/lib/contracts";

interface ReplayPanelProps {
  episodes: EpisodeSummary[];
  selectedRunId: string | null;
  totalFrames: number;
  currentIndex: number;
  isPlaying: boolean;
  speedMultiplier: number;
  events: AuditEvent[];
  loading: boolean;
  onRefresh: () => void;
  onSelectEpisode: (runId: string) => void;
  onTogglePlay: () => void;
  onSeek: (index: number) => void;
  onChangeSpeed: (speed: number) => void;
}

/** Episode replay selector, transport scrubber, and JSONL audit event inspector. */
export function ReplayPanel({
  episodes,
  selectedRunId,
  totalFrames,
  currentIndex,
  isPlaying,
  speedMultiplier,
  events,
  loading,
  onRefresh,
  onSelectEpisode,
  onTogglePlay,
  onSeek,
  onChangeSpeed,
}: ReplayPanelProps) {
  return (
    <section className="rounded-xl border border-cockpit-border bg-cockpit-panel p-3">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          Deterministic Replay &amp; Audit Events
        </h2>
        <button
          type="button"
          onClick={onRefresh}
          className="rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
        >
          Refresh List
        </button>
      </div>

      {episodes.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-400">
          No recorded episodes found in <code>artifacts/episodes/</code>. Record a flight in Live
          mode or run the Phase 0 smoke script.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
            {episodes.map((ep) => {
              const selected = ep.run_id === selectedRunId;
              return (
                <button
                  key={ep.run_id}
                  type="button"
                  onClick={() => onSelectEpisode(ep.run_id)}
                  className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left transition ${
                    selected
                      ? "border-sky-500 bg-sky-500/15 text-sky-100"
                      : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <div>
                    <div className="font-mono text-xs font-semibold">{ep.run_id}</div>
                    <div className="text-[10px] text-slate-400">
                      seed={ep.seed} • {ep.duration_s.toFixed(1)}s • {ep.sample_count} samples •
                      maxZ={ep.max_altitude_m.toFixed(2)}m
                    </div>
                  </div>
                  <div className="text-right font-mono text-[10px]">
                    <div className="text-emerald-300">ArUco: {ep.aruco_frames_with_lock}f</div>
                    {ep.estop_triggered && <div className="text-red-400">ESTOP</div>}
                  </div>
                </button>
              );
            })}
          </div>

          {selectedRunId && (
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={loading || totalFrames === 0}
                  onClick={onTogglePlay}
                  className="rounded bg-sky-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
                >
                  {isPlaying ? "❚❚ Pause" : "▶ Play"}
                </button>
                <div className="flex items-center gap-1">
                  {REPLAY_SPEED_OPTIONS.map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => onChangeSpeed(spd)}
                      className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                        speedMultiplier === spd
                          ? "bg-amber-400 text-slate-950 font-semibold"
                          : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
                <span className="font-mono text-[11px] text-slate-400">
                  Frame {totalFrames > 0 ? currentIndex + 1 : 0} / {totalFrames}
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={Math.max(0, totalFrames - 1)}
                value={currentIndex}
                disabled={totalFrames === 0}
                onChange={(e) => onSeek(Number(e.target.value))}
                className="mt-2 w-full accent-sky-400"
              />

              <div className="mt-2.5">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Audit Events ({events.length})
                </div>
                <div className="max-h-28 space-y-1 overflow-y-auto font-mono text-[10px]">
                  {events.map((ev, idx) => (
                    <div
                      key={`${ev.event_type}-${idx}`}
                      className="flex items-center justify-between rounded bg-slate-900/90 px-2 py-1 text-slate-300"
                    >
                      <span>
                        <span className="text-sky-400">[{ev.sim_time_s.toFixed(2)}s]</span>{" "}
                        <span className="font-semibold text-amber-300">{ev.event_type}</span> —{" "}
                        {ev.message}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
