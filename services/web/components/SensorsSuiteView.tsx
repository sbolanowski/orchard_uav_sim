"use client";

import { TelemetryCharts } from "@/components/TelemetryCharts";
import { RAD_TO_DEG } from "@/lib/constants";
import type { CameraBundle, TelemetryFrame } from "@/lib/contracts";

interface SensorsSuiteViewProps {
  cameras: CameraBundle | null;
  telemetry: TelemetryFrame | null;
  history: TelemetryFrame[];
  expectedMarkerIds: number[];
  isReplayOnly: boolean;
}

/** Full-viewport zero-scroll Sensors & Dual Webcams engineering view. */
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
      {/* Top 7/12: Dual Large Webcams + Live Sensor/ArUco Matrix */}
      <div className="row-span-7 grid min-h-0 grid-cols-12 gap-2.5">
        {/* Front Camera */}
        <div className="col-span-4 flex min-h-0 flex-col overflow-hidden rounded-xl border border-cockpit-border bg-black">
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-3 py-1.5 font-mono text-[11px]">
            <span className="font-bold text-sky-300">FRONT OPTICAL CAM</span>
            <span className="text-slate-400">
              {cameras ? `${cameras.front.width_px}x${cameras.front.height_px}` : "--"}
            </span>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center bg-black">
            {isReplayOnly ? (
              <span className="font-mono text-xs text-slate-500">Disabled in Replay-Only mode</span>
            ) : cameras ? (
              <img
                src={`data:image/jpeg;base64,${cameras.front.jpeg_b64}`}
                alt="Front camera feed"
                className="h-full w-full object-contain"
              />
            ) : (
              <span className="font-mono text-xs text-slate-500">Waiting for front_cam...</span>
            )}
          </div>
        </div>

        {/* Downward ArUco Camera */}
        <div className="col-span-4 flex min-h-0 flex-col overflow-hidden rounded-xl border border-cockpit-border bg-black">
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-3 py-1.5 font-mono text-[11px]">
            <span className="font-bold text-amber-300">DOWNWARD ARUCO CAM</span>
            <span className="text-emerald-300">
              LOCK {detectedSet.size}/{expectedMarkerIds.length}
            </span>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center bg-black">
            {isReplayOnly ? (
              <span className="font-mono text-xs text-slate-500">Disabled in Replay-Only mode</span>
            ) : cameras ? (
              <img
                src={`data:image/jpeg;base64,${cameras.downward.jpeg_b64}`}
                alt="Downward ArUco camera feed"
                className="h-full w-full object-contain"
              />
            ) : (
              <span className="font-mono text-xs text-slate-500">Waiting for downward_cam...</span>
            )}
          </div>
        </div>

        {/* Numeric Sensor Matrix & ArUco Detections */}
        <div className="col-span-4 flex min-h-0 flex-col justify-between gap-2 overflow-hidden rounded-xl border border-cockpit-border bg-cockpit-panel p-3 font-mono text-[11px]">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-bold uppercase tracking-wider text-slate-200">
                4-ArUco Pad Vision
              </span>
              <div className="flex gap-1">
                {expectedMarkerIds.map((id) => (
                  <span
                    key={id}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      detectedSet.has(id)
                        ? "bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-500/50"
                        : "bg-slate-800 text-slate-500"
                    }`}
                  >
                    ID {id}
                  </span>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[10px]">
              {expectedMarkerIds.map((id) => {
                const found = markers.find((m) => m.marker_id === id);
                return (
                  <div
                    key={id}
                    className="flex items-center justify-between rounded bg-slate-950/70 px-2 py-1"
                  >
                    <span className="text-slate-400">Marker #{id}</span>
                    <span className={found ? "text-emerald-300" : "text-slate-600"}>
                      {found
                        ? `(${found.center_px[0].toFixed(0)}, ${found.center_px[1].toFixed(0)}) px`
                        : "NO LOCK"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Simulated 3S LiPo Battery Sensor Card */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2 text-[10px]">
            <div className="mb-1 flex items-center justify-between">
              <span className="font-bold text-emerald-300">BATTERY SENSOR (3S LiPo)</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                  !telemetry?.safety.motors_armed
                    ? "bg-slate-800 text-slate-300"
                    : telemetry.battery.critical
                      ? "bg-red-500/30 text-red-300"
                      : telemetry.battery.low_warning
                        ? "bg-amber-500/25 text-amber-300"
                        : "bg-emerald-500/20 text-emerald-300"
                }`}
              >
                {!telemetry?.safety.motors_armed
                  ? "STANDBY (0A)"
                  : telemetry.battery.critical
                    ? "CRITICAL"
                    : telemetry.battery.low_warning
                      ? "LOW"
                      : "DISCHARGING"}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 text-center">
              <div className="rounded bg-slate-900 py-1">
                <div className="text-[9px] text-slate-500">SOC</div>
                <div className="font-bold text-white">
                  {(telemetry?.battery.soc_pct ?? 100).toFixed(1)}%
                </div>
              </div>
              <div className="rounded bg-slate-900 py-1">
                <div className="text-[9px] text-slate-500">VOLT</div>
                <div className="font-bold text-sky-300">
                  {(telemetry?.battery.voltage_v ?? 12.6).toFixed(2)}V
                </div>
              </div>
              <div className="rounded bg-slate-900 py-1">
                <div className="text-[9px] text-slate-500">CURR</div>
                <div className="font-bold text-amber-300">
                  {(telemetry?.battery.current_a ?? 0).toFixed(1)}A
                </div>
              </div>
              <div className="rounded bg-slate-900 py-1">
                <div className="text-[9px] text-slate-500">REM</div>
                <div className="font-bold text-emerald-300">
                  {(telemetry?.battery.remaining_s ?? 60).toFixed(1)}s
                </div>
              </div>
            </div>
          </div>

          {/* Live Raw Kinematics & IMU */}
          <div className="grid grid-cols-2 gap-2 text-[10px]">
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2">
              <div className="mb-1 font-bold text-sky-300">POSE (ENU)</div>
              <div>X: {(telemetry?.pose.x ?? 0).toFixed(3)} m</div>
              <div>Y: {(telemetry?.pose.y ?? 0).toFixed(3)} m</div>
              <div>Z: {(telemetry?.pose.z ?? 0).toFixed(3)} m</div>
              <div>R: {((telemetry?.pose.roll ?? 0) * RAD_TO_DEG).toFixed(1)}°</div>
              <div>P: {((telemetry?.pose.pitch ?? 0) * RAD_TO_DEG).toFixed(1)}°</div>
              <div>Y: {((telemetry?.pose.yaw ?? 0) * RAD_TO_DEG).toFixed(1)}°</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2">
              <div className="mb-1 font-bold text-amber-300">IMU &amp; RANGE</div>
              <div>ax: {(telemetry?.imu.ax ?? 0).toFixed(2)} m/s²</div>
              <div>ay: {(telemetry?.imu.ay ?? 0).toFixed(2)} m/s²</div>
              <div>az: {(telemetry?.imu.az ?? 0).toFixed(2)} m/s²</div>
              <div>gx: {(telemetry?.imu.gx ?? 0).toFixed(2)} rad/s</div>
              <div>gy: {(telemetry?.imu.gy ?? 0).toFixed(2)} rad/s</div>
              <div>
                RF: {(telemetry?.rangefinder.distance_m ?? 0).toFixed(3)} m{" "}
                {telemetry?.rangefinder.valid ? "✓" : "✕"}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom 5/12: Full-Width Live Sensor Charts */}
      <div className="row-span-5 min-h-0 overflow-hidden">
        <TelemetryCharts history={history} />
      </div>
    </div>
  );
}
