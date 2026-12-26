"use client";

import { ArUcoCameraView } from "@/components/ArUcoCameraView";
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
      {/* Top 7/12: Full-Height Dual Webcams + Live Sensor/ArUco Matrix */}
      <div className="row-span-7 grid min-h-0 grid-cols-12 gap-2.5">
        {/* Front Camera (fills 100% of container height & width) */}
        <div className="col-span-4 flex min-h-0 flex-col overflow-hidden rounded-xl border border-emerald-300/25 bg-black">
          <div className="flex shrink-0 items-center justify-between border-b border-emerald-300/20 bg-cockpit-panel px-3 py-1.5 font-mono text-[11px]">
            <span className="font-bold tracking-wider text-emerald-300">FRONT OPTICAL CAM</span>
            <span className="text-emerald-300/60">
              {cameras ? `${cameras.front.width_px}x${cameras.front.height_px}` : "--"}
            </span>
          </div>
          <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
            {isReplayOnly ? (
              <div className="flex h-full w-full items-center justify-center font-mono text-xs text-emerald-300/50">
                Disabled in Replay-Only mode
              </div>
            ) : cameras ? (
              <img
                src={`data:image/jpeg;base64,${cameras.front.jpeg_b64}`}
                alt="Front camera feed"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center font-mono text-xs text-emerald-300/50">
                Waiting for front_cam...
              </div>
            )}
          </div>
        </div>

        {/* Downward ArUco Camera (fills 100% height with razor-sharp SVG vector overlay) */}
        <div className="col-span-4 flex min-h-0 flex-col overflow-hidden rounded-xl border border-emerald-300/25 bg-black">
          <div className="flex shrink-0 items-center justify-between border-b border-emerald-300/20 bg-cockpit-panel px-3 py-1.5 font-mono text-[11px]">
            <span className="font-bold tracking-wider text-emerald-300">DOWNWARD ARUCO CAM</span>
            <span className="font-bold text-emerald-300">
              LOCK {detectedSet.size}/{expectedMarkerIds.length}
            </span>
          </div>
          <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
            {isReplayOnly ? (
              <div className="flex h-full w-full items-center justify-center font-mono text-xs text-emerald-300/50">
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

        {/* Numeric Sensor Matrix, Battery & ArUco Detections */}
        <div className="col-span-4 flex min-h-0 flex-col justify-between gap-2 overflow-hidden rounded-xl border border-emerald-300/25 bg-cockpit-panel p-3 font-mono text-[11px]">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-bold uppercase tracking-wider text-emerald-300">
                4-ArUco Pad Vision
              </span>
              <div className="flex gap-1">
                {expectedMarkerIds.map((id) => (
                  <span
                    key={id}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      detectedSet.has(id)
                        ? "bg-emerald-300/20 text-emerald-300 ring-1 ring-emerald-300/60"
                        : "bg-black text-emerald-300/35 ring-1 ring-emerald-300/15"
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
                    className="flex items-center justify-between rounded border border-emerald-300/15 bg-black px-2 py-1"
                  >
                    <span className="text-emerald-300/60">M#{id}</span>
                    <span className={found ? "text-emerald-300" : "text-emerald-300/30"}>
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
          <div className="rounded-lg border border-emerald-300/20 bg-black p-2 text-[10px]">
            <div className="mb-1 flex items-center justify-between">
              <span className="font-bold text-emerald-300">BATTERY SENSOR (3S LiPo)</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                  !telemetry?.safety.motors_armed
                    ? "bg-emerald-300/10 text-emerald-300/70"
                    : telemetry.battery.critical
                      ? "bg-red-500/30 text-red-300"
                      : telemetry.battery.low_warning
                        ? "bg-amber-500/25 text-amber-300"
                        : "bg-emerald-300/20 text-emerald-300"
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
              <div className="rounded border border-emerald-300/15 bg-cockpit-panel py-1">
                <div className="text-[9px] text-emerald-300/50">SOC</div>
                <div className="font-bold text-emerald-300">
                  {(telemetry?.battery.soc_pct ?? 100).toFixed(1)}%
                </div>
              </div>
              <div className="rounded border border-emerald-300/15 bg-cockpit-panel py-1">
                <div className="text-[9px] text-emerald-300/50">VOLT</div>
                <div className="font-bold text-emerald-300">
                  {(telemetry?.battery.voltage_v ?? 12.6).toFixed(2)}V
                </div>
              </div>
              <div className="rounded border border-emerald-300/15 bg-cockpit-panel py-1">
                <div className="text-[9px] text-emerald-300/50">CURR</div>
                <div className="font-bold text-emerald-300">
                  {(telemetry?.battery.current_a ?? 0).toFixed(1)}A
                </div>
              </div>
              <div className="rounded border border-emerald-300/15 bg-cockpit-panel py-1">
                <div className="text-[9px] text-emerald-300/50">REM</div>
                <div className="font-bold text-emerald-300">
                  {(telemetry?.battery.remaining_s ?? 60).toFixed(1)}s
                </div>
              </div>
            </div>
          </div>

          {/* Live Raw Kinematics & IMU */}
          <div className="grid grid-cols-2 gap-2 text-[10px]">
            <div className="rounded-lg border border-emerald-300/20 bg-black p-2">
              <div className="mb-1 font-bold text-emerald-300">POSE (ENU)</div>
              <div className="text-emerald-300/85">X: {(telemetry?.pose.x ?? 0).toFixed(3)} m</div>
              <div className="text-emerald-300/85">Y: {(telemetry?.pose.y ?? 0).toFixed(3)} m</div>
              <div className="text-emerald-300/85">Z: {(telemetry?.pose.z ?? 0).toFixed(3)} m</div>
              <div className="text-emerald-300/85">
                R: {((telemetry?.pose.roll ?? 0) * RAD_TO_DEG).toFixed(1)}°
              </div>
              <div className="text-emerald-300/85">
                P: {((telemetry?.pose.pitch ?? 0) * RAD_TO_DEG).toFixed(1)}°
              </div>
              <div className="text-emerald-300/85">
                Y: {((telemetry?.pose.yaw ?? 0) * RAD_TO_DEG).toFixed(1)}°
              </div>
            </div>
            <div className="rounded-lg border border-emerald-300/20 bg-black p-2">
              <div className="mb-1 font-bold text-emerald-300">IMU &amp; RANGE</div>
              <div className="text-emerald-300/85">
                ax: {(telemetry?.imu.ax ?? 0).toFixed(2)} m/s²
              </div>
              <div className="text-emerald-300/85">
                ay: {(telemetry?.imu.ay ?? 0).toFixed(2)} m/s²
              </div>
              <div className="text-emerald-300/85">
                az: {(telemetry?.imu.az ?? 0).toFixed(2)} m/s²
              </div>
              <div className="text-emerald-300/85">
                gx: {(telemetry?.imu.gx ?? 0).toFixed(2)} rad/s
              </div>
              <div className="text-emerald-300/85">
                gy: {(telemetry?.imu.gy ?? 0).toFixed(2)} rad/s
              </div>
              <div className="text-emerald-300">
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
