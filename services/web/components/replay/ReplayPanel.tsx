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
    <section className="flex h-full flex-col rounded-xl border border-emerald-300/25 bg-cockpit-panel p-3">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-emerald-300">
          Deterministic Replay &amp; Audit Events
        </h2>
        <button
          type="button"
          onClick={onRefresh}
          className="rounded border border-emerald-300/25 bg-black px-2 py-1 font-mono text-[11px] text-emerald-300 hover:bg-emerald-300/15"
        >
          Refresh
        </button>
      </div>

      {episodes.length === 0 ? (
        <p className="rounded-lg border border-dashed border-emerald-300/25 p-4 text-center font-mono text-xs text-emerald-300/60">
          No recorded episodes found in <code>artifacts/episodes/</code>. Record a flight in Live
          mode or run the Phase 0 smoke script.
        </p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
            {episodes.map((ep) => {
              const selected = ep.run_id === selectedRunId;
              return (
                <button
                  key={ep.run_id}
                  type="button"
                  onClick={() => onSelectEpisode(ep.run_id)}
                  className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left transition ${
                    selected
                      ? "border-emerald-300 bg-emerald-300/15 text-emerald-300"
                      : "border-emerald-300/20 bg-black text-emerald-300/75 hover:border-emerald-300/45"
                  }`}
                >
                  <div>
                    <div className="font-mono text-xs font-bold">{ep.run_id}</div>
                    <div className="text-[10px] text-emerald-300/55">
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
            <div className="flex min-h-0 flex-1 flex-col rounded-lg border border-emerald-300/20 bg-black p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={loading || totalFrames === 0}
                  onClick={onTogglePlay}
                  className="rounded bg-emerald-300 px-3 py-1 font-mono text-xs font-bold text-black hover:bg-emerald-200 disabled:opacity-35"
                >
                  {isPlaying ? "❚❚ Pause" : "▶ Play"}
                </button>
                <div className="flex items-center gap-1">
                  {REPLAY_SPEED_OPTIONS.map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => onChangeSpeed(spd)}
                      className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                        speedMultiplier === spd
                          ? "border-emerald-300 bg-emerald-300 font-bold text-black"
                          : "border-emerald-300/25 bg-cockpit-panel text-emerald-300/80"
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
                <span className="font-mono text-[11px] text-emerald-300/70">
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
                className="mt-2 w-full accent-emerald-300"
              />

              <div className="mt-2.5 flex min-h-0 flex-1 flex-col">
                <div className="mb-1 font-mono text-[10px] font-bold uppercase tracking-wide text-emerald-300/65">
                  Audit Events ({events.length})
                </div>
                <div className="min-h-0 flex-1 space-y-1 overflow-y-auto font-mono text-[10px]">
                  {events.map((ev, idx) => (
                    <div
                      key={`${ev.event_type}-${idx}`}
                      className="rounded border border-emerald-300/15 bg-cockpit-panel px-2 py-1 text-emerald-300/85"
                    >
                      <span className="text-emerald-300/55">[{ev.sim_time_s.toFixed(2)}s]</span>{" "}
                      <span className="font-bold text-emerald-300">{ev.event_type}</span> —{" "}
                      {ev.message}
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
