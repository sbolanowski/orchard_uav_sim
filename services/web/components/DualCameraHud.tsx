"use client";

import type { ArUcoMarkerSummary, CameraBundle } from "@/lib/contracts";

interface DualCameraHudProps {
  cameras: CameraBundle | null;
  expectedMarkerIds: number[];
  isReplayMode: boolean;
  replayMarkers: ArUcoMarkerSummary[];
}

/** Displays live Front and Downward (ArUco-annotated) onboard camera feeds. */
export function DualCameraHud({
  cameras,
  expectedMarkerIds,
  isReplayMode,
  replayMarkers,
}: DualCameraHudProps) {
  const activeMarkers = isReplayMode ? replayMarkers : (cameras?.aruco_markers ?? []);
  const detectedSet = new Set(activeMarkers.map((m) => m.marker_id));

  return (
    <section className="rounded-xl border border-cockpit-border bg-cockpit-panel p-3">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          Dual Onboard Cameras
        </h2>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-slate-400">4-ArUco Lock:</span>
          {expectedMarkerIds.map((id) => {
            const locked = detectedSet.has(id);
            return (
              <span
                key={id}
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                  locked
                    ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50"
                    : "bg-slate-800 text-slate-500 ring-1 ring-slate-700"
                }`}
              >
                ID {id}
              </span>
            );
          })}
        </div>
      </div>

      {isReplayMode ? (
        <div className="flex h-44 flex-col items-center justify-center rounded-lg border border-dashed border-slate-700 bg-slate-950/60 p-4 text-center">
          <p className="text-xs font-medium text-sky-300">Zero-Compute Replay Mode Active</p>
          <p className="mt-1 text-[11px] text-slate-400">
            Replaying Parquet telemetry &amp; JSONL events without MuJoCo camera rendering. ArUco
            lock badges above reflect recorded detections.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="overflow-hidden rounded-lg border border-slate-800 bg-black">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-2.5 py-1 text-[11px]">
              <span className="font-semibold text-sky-300">FRONT CAM</span>
              <span className="font-mono text-slate-400">
                {cameras ? `${cameras.front.width_px}x${cameras.front.height_px}` : "--"}
              </span>
            </div>
            {cameras ? (
              <img
                src={`data:image/jpeg;base64,${cameras.front.jpeg_b64}`}
                alt="Front onboard camera stream"
                className="aspect-[4/3] w-full object-cover"
              />
            ) : (
              <div className="flex aspect-[4/3] items-center justify-center text-xs text-slate-500">
                Waiting for front_cam stream...
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-800 bg-black">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-2.5 py-1 text-[11px]">
              <span className="font-semibold text-amber-300">DOWNWARD CAM (ArUco)</span>
              <span className="font-mono text-slate-400">
                {cameras ? `${cameras.downward.width_px}x${cameras.downward.height_px}` : "--"}
              </span>
            </div>
            {cameras ? (
              <img
                src={`data:image/jpeg;base64,${cameras.downward.jpeg_b64}`}
                alt="Downward ArUco camera stream"
                className="aspect-[4/3] w-full object-cover"
              />
            ) : (
              <div className="flex aspect-[4/3] items-center justify-center text-xs text-slate-500">
                Waiting for downward_cam stream...
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
