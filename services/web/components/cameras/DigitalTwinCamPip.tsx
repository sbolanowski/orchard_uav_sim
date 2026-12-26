"use client";

import { useState } from "react";

import { ArUcoCameraView } from "@/components/cameras/ArUcoCameraView";
import type { CameraBundle } from "@/lib/contracts";

interface DigitalTwinCamPipProps {
  cameras: CameraBundle | null;
  expectedMarkerIds: number[];
}

/**
 * Bottom-right picture-in-picture camera selector for the Digital Twin viewport.
 * Lets the pilot independently toggle live Front Optical and Downward ArUco camera insets.
 */
export function DigitalTwinCamPip({ cameras, expectedMarkerIds }: DigitalTwinCamPipProps) {
  const [showFront, setShowFront] = useState(false);
  const [showDownward, setShowDownward] = useState(false);

  const detectedIds = new Set((cameras?.aruco_markers ?? []).map((m) => m.marker_id));

  return (
    <div className="pointer-events-auto absolute bottom-3 right-3 z-10 flex flex-col items-end gap-1.5 select-none">
      {/* Independent Front & Downward Camera Toggle Buttons */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setShowFront((v) => !v)}
          className={`rounded border px-2 py-0.5 text-[10px] font-bold tracking-wider transition ${
            showFront
              ? "border-emerald-300 bg-emerald-300 text-black"
              : "border-emerald-300/45 bg-black/85 text-emerald-300 hover:bg-emerald-300/15"
          }`}
        >
          {showFront ? "Hide Front Cam" : "Front Cam"}
        </button>

        <button
          type="button"
          onClick={() => setShowDownward((v) => !v)}
          className={`rounded border px-2 py-0.5 text-[10px] font-bold tracking-wider transition ${
            showDownward
              ? "border-emerald-300 bg-emerald-300 text-black"
              : "border-emerald-300/45 bg-black/85 text-emerald-300 hover:bg-emerald-300/15"
          }`}
        >
          {showDownward ? "Hide Down Cam" : "Down Cam"} ({detectedIds.size}/
          {expectedMarkerIds.length})
        </button>
      </div>

      {/* Active PiP Video Insets */}
      {(showFront || showDownward) && (
        <div className="flex items-end gap-2">
          {showFront && (
            <div className="flex h-40 w-56 flex-col overflow-hidden rounded-lg border border-emerald-300/40 bg-black shadow-2xl">
              <div className="flex shrink-0 items-center justify-between border-b border-emerald-300/20 bg-cockpit-panel px-2 py-0.5 text-[9px] font-bold text-emerald-300">
                <span>FRONT OPTICAL</span>
                <span className="text-emerald-300/60">
                  {cameras ? `${cameras.front.width_px}x${cameras.front.height_px}` : "--"}
                </span>
              </div>
              <div className="min-h-0 flex-1 bg-black">
                {cameras ? (
                  <img
                    src={`data:image/jpeg;base64,${cameras.front.jpeg_b64}`}
                    alt="Front optical feed"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[10px] text-emerald-300/50">
                    Waiting for front_cam...
                  </div>
                )}
              </div>
            </div>
          )}

          {showDownward && (
            <div className="flex h-40 w-52 flex-col overflow-hidden rounded-lg border border-emerald-300/40 bg-black shadow-2xl">
              <div className="flex shrink-0 items-center justify-between border-b border-emerald-300/20 bg-cockpit-panel px-2 py-0.5 text-[9px] font-bold text-emerald-300">
                <span>DOWNWARD ARUCO</span>
                <div className="flex gap-1">
                  {expectedMarkerIds.map((id) => (
                    <span
                      key={id}
                      className={`rounded px-1 ${
                        detectedIds.has(id)
                          ? "bg-emerald-300/25 text-emerald-300"
                          : "bg-black text-emerald-300/30"
                      }`}
                    >
                      {id}
                    </span>
                  ))}
                </div>
              </div>
              <div className="min-h-0 flex-1">
                <ArUcoCameraView
                  frame={cameras?.downward ?? null}
                  markers={cameras?.aruco_markers ?? []}
                  expectedMarkerIds={expectedMarkerIds}
                  compact
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
