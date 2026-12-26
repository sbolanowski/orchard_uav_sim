"use client";

import { ArUcoCameraView } from "@/components/cameras/ArUcoCameraView";
import { SensorMatrixPanel } from "@/components/sensors/SensorMatrixPanel";
import { TelemetryCharts } from "@/components/sensors/TelemetryCharts";
import type { CameraBundle, TelemetryFrame } from "@/lib/contracts";

interface SensorsSuiteViewProps {
  cameras: CameraBundle | null;
  telemetry: TelemetryFrame | null;
  history: TelemetryFrame[];
  expectedMarkerIds: number[];
  isReplayOnly: boolean;
}

/** Full-viewport zero-scroll Sensors & Dual Webcams screen (100% height object-cover feeds). */
export function SensorsSuiteView({
  cameras,
  telemetry,
  history,
  expectedMarkerIds,
  isReplayOnly,
}: SensorsSuiteViewProps) {
  const markers = cameras?.aruco_markers ?? telemetry?.aruco_markers ?? [];
  const detectedSet = new Set(markers.map((m) => m.marker_id));

  return (
    <div className="grid h-full min-h-0 grid-rows-12 gap-2.5 overflow-hidden">
      <div className="row-span-7 grid min-h-0 grid-cols-12 gap-2.5">
        {/* Front Camera */}
        <div className="col-span-4 flex min-h-0 flex-col overflow-hidden rounded-xl border border-emerald-300/25 bg-black">
          <div className="flex shrink-0 items-center justify-between border-b border-emerald-300/20 bg-cockpit-panel px-3 py-1.5 text-[10.5px]">
            <span className="font-bold tracking-wider text-emerald-300">FRONT OPTICAL CAM</span>
            <span className="text-emerald-300/60">
              {cameras ? `${cameras.front.width_px}x${cameras.front.height_px}` : "--"}
            </span>
          </div>
          <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
            {isReplayOnly ? (
              <div className="flex h-full w-full items-center justify-center text-xs text-emerald-300/50">
                Disabled in Replay-Only mode
              </div>
            ) : cameras ? (
              <img
                src={`data:image/jpeg;base64,${cameras.front.jpeg_b64}`}
                alt="Front camera feed"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-xs text-emerald-300/50">
                Waiting for front_cam...
              </div>
            )}
          </div>
        </div>

        {/* Downward ArUco Camera */}
        <div className="col-span-4 flex min-h-0 flex-col overflow-hidden rounded-xl border border-emerald-300/25 bg-black">
          <div className="flex shrink-0 items-center justify-between border-b border-emerald-300/20 bg-cockpit-panel px-3 py-1.5 text-[10.5px]">
            <span className="font-bold tracking-wider text-emerald-300">DOWNWARD ARUCO CAM</span>
            <span className="font-bold text-emerald-300">
              LOCK {detectedSet.size}/{expectedMarkerIds.length}
            </span>
          </div>
          <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
            {isReplayOnly ? (
              <div className="flex h-full w-full items-center justify-center text-xs text-emerald-300/50">
                Disabled in Replay-Only mode
              </div>
            ) : (
              <ArUcoCameraView
                frame={cameras?.downward ?? null}
                markers={markers}
                expectedMarkerIds={expectedMarkerIds}
              />
            )}
          </div>
        </div>

        {/* Raw Sensor & Battery Matrix */}
        <div className="col-span-4 min-h-0">
          <SensorMatrixPanel
            telemetry={telemetry}
            markers={markers}
            expectedMarkerIds={expectedMarkerIds}
          />
        </div>
      </div>

      {/* Bottom 5/12: Full-Width Live Sensor Charts */}
      <div className="row-span-5 min-h-0 overflow-hidden">
        <TelemetryCharts history={history} />
      </div>
    </div>
  );
}
