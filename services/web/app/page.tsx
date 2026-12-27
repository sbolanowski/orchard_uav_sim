"use client";

import { useEffect, useState } from "react";

import { DroneViewport3D } from "@/components/arena/DroneViewport3D";
import { CompactFlightDeck } from "@/components/controls/CompactFlightDeck";
import { FighterJetHud } from "@/components/hud/FighterJetHud";
import { TopAvionicsBar, type CockpitScreen } from "@/components/layout/TopAvionicsBar";
import { PrimaryFlightDisplay } from "@/components/pfd/PrimaryFlightDisplay";
import { ReplayView } from "@/components/replay/ReplayView";
import { SensorsSuiteView } from "@/components/sensors/SensorsSuiteView";
import { useLiveStreams } from "@/lib/hooks/useLiveStreams";
import { useReplayPlayer } from "@/lib/hooks/useReplayPlayer";
import { useTeleopControl } from "@/lib/hooks/useTeleopControl";

/**
 * Thin zero-scroll cockpit orchestrator composing live streams, replay player,
 * global WebSocket teleoperation, and the four dedicated avionics screens.
 */
export default function CockpitPage() {
  const [screen, setScreen] = useState<CockpitScreen>("flight");
  const [showDownwardPip, setShowDownwardPip] = useState(true);

  const live = useLiveStreams();
  const isReplayScreen = screen === "replay";
  const replay = useReplayPlayer(isReplayScreen);

  const motorsArmed = live.liveTelemetry?.safety.motors_armed ?? false;
  const teleopEnabled = !live.isReplayOnly && !isReplayScreen && motorsArmed;
  const teleop = useTeleopControl(live.config, teleopEnabled);

  useEffect(() => {
    if (live.isReplayOnly) {
      setScreen("replay");
    }
  }, [live.isReplayOnly]);

  // Quick numeric screen switching (keys 1-4 when not typing inside an input)
  useEffect(() => {
    const onSwitchKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (event.key === "1" && !live.isReplayOnly) setScreen("flight");
      else if (event.key === "2" && !live.isReplayOnly) setScreen("arena");
      else if (event.key === "3" && !live.isReplayOnly) setScreen("sensors");
      else if (event.key === "4") {
        setScreen("replay");
        void replay.refreshEpisodes();
      }
    };
    window.addEventListener("keydown", onSwitchKey);
    return () => window.removeEventListener("keydown", onSwitchKey);
  }, [live.isReplayOnly, replay]);

  const activeTelemetry = isReplayScreen ? replay.currentFrame : live.liveTelemetry;
  const expectedMarkers = live.config?.landing_pad.aruco_marker_ids ?? [0, 1, 2, 3];

  const handleSelectScreen = (next: CockpitScreen) => {
    setScreen(next);
    if (next === "replay") {
      void replay.refreshEpisodes();
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col gap-2.5 overflow-hidden bg-black p-2.5 text-emerald-300">
      <TopAvionicsBar
        config={live.config}
        screen={screen}
        onSelectScreen={handleSelectScreen}
        isReplayOnly={live.isReplayOnly}
        activeTelemetry={activeTelemetry}
        liveTelemetry={live.liveTelemetry}
        teleopWsConnected={teleop.wsConnected}
        teleopLatencyMs={teleop.latencyMs}
        telemWsConnected={live.telemWsConnected}
        camWsConnected={live.camWsConnected}
      />

      <main className="min-h-0 flex-1 overflow-hidden">
        {screen === "flight" && (
          <div className="grid h-full min-h-0 grid-cols-12 gap-2.5">
            <div className="col-span-12 min-h-0 lg:col-span-8">
              <FighterJetHud
                cameras={live.cameras}
                telemetry={activeTelemetry}
                expectedMarkerIds={expectedMarkers}
                padCenter={live.config?.landing_pad.center_m}
                padToleranceM={live.config?.landing_pad.landing_tolerance_radius_m}
                latencyMs={teleop.latencyMs}
                wsTeleopConnected={teleop.wsConnected}
                showDownwardPip={showDownwardPip}
                onTogglePip={() => setShowDownwardPip((v) => !v)}
              />
            </div>

            <div className="col-span-12 flex min-h-0 flex-col gap-2.5 overflow-hidden lg:col-span-4">
              <PrimaryFlightDisplay
                telemetry={activeTelemetry}
                padCenter={live.config?.landing_pad.center_m}
                padToleranceM={live.config?.landing_pad.landing_tolerance_radius_m}
              />
              <CompactFlightDeck
                config={live.config}
                telemetry={activeTelemetry}
                teleop={teleop}
                disabled={live.isReplayOnly || isReplayScreen}
                onEpisodeSaved={() => void replay.refreshEpisodes()}
              />
            </div>
          </div>
        )}

        {screen === "arena" && (
          <div className="grid h-full min-h-0 grid-cols-12 gap-2.5">
            <div className="col-span-12 min-h-0 lg:col-span-9">
              <DroneViewport3D
                telemetry={activeTelemetry}
                config={live.config}
                trail={live.liveHistory}
                cameras={live.cameras}
                expectedMarkerIds={expectedMarkers}
                showCameraPipControls={!live.isReplayOnly}
              />
            </div>

            <div className="col-span-12 flex min-h-0 flex-col gap-2.5 overflow-hidden lg:col-span-3">
              <PrimaryFlightDisplay
                telemetry={activeTelemetry}
                padCenter={live.config?.landing_pad.center_m}
                padToleranceM={live.config?.landing_pad.landing_tolerance_radius_m}
              />
              <CompactFlightDeck
                config={live.config}
                telemetry={activeTelemetry}
                teleop={teleop}
                disabled={live.isReplayOnly || isReplayScreen}
                onEpisodeSaved={() => void replay.refreshEpisodes()}
              />
            </div>
          </div>
        )}

        {screen === "sensors" && (
          <SensorsSuiteView
            cameras={live.cameras}
            telemetry={activeTelemetry}
            history={live.liveHistory}
            expectedMarkerIds={expectedMarkers}
            isReplayOnly={live.isReplayOnly}
          />
        )}

        {screen === "replay" && <ReplayView config={live.config} replay={replay} />}
      </main>
    </div>
  );
}
