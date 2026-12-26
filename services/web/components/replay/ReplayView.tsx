"use client";

import { DroneViewport3D } from "@/components/arena/DroneViewport3D";
import { ReplayPanel } from "@/components/replay/ReplayPanel";
import { TelemetryCharts } from "@/components/sensors/TelemetryCharts";
import type { PublicConfig } from "@/lib/contracts";
import type { ReplayPlayerState } from "@/lib/hooks/useReplayPlayer";

interface ReplayViewProps {
  config: PublicConfig | null;
  replay: ReplayPlayerState;
}

/** Full-screen Replay & Audit layout pairing episode controls with synced 3D & charts. */
export function ReplayView({ config, replay }: ReplayViewProps) {
  return (
    <div className="grid h-full min-h-0 grid-cols-12 gap-2.5">
      <div className="col-span-12 min-h-0 overflow-y-auto lg:col-span-4">
        <ReplayPanel
          episodes={replay.episodes}
          selectedRunId={replay.selectedRunId}
          totalFrames={replay.frames.length}
          currentIndex={replay.currentIndex}
          isPlaying={replay.isPlaying}
          speedMultiplier={replay.speedMultiplier}
          events={replay.events}
          loading={replay.loading}
          onRefresh={() => void replay.refreshEpisodes()}
          onSelectEpisode={replay.selectEpisode}
          onTogglePlay={replay.togglePlay}
          onSeek={replay.seek}
          onChangeSpeed={replay.setSpeedMultiplier}
        />
      </div>
      <div className="col-span-12 grid min-h-0 grid-rows-12 gap-2.5 lg:col-span-8">
        <div className="row-span-7 min-h-0">
          <DroneViewport3D
            telemetry={replay.currentFrame}
            config={config}
            trail={replay.trailSlice}
          />
        </div>
        <div className="row-span-5 min-h-0 overflow-hidden">
          <TelemetryCharts history={replay.historyWindow} />
        </div>
      </div>
    </div>
  );
}
