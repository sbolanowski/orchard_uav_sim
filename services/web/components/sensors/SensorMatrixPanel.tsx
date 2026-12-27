"use client";

import { RAD_TO_DEG } from "@/lib/constants";
import type { ArUcoMarkerSummary, TelemetryFrame } from "@/lib/contracts";

interface SensorMatrixPanelProps {
  telemetry: TelemetryFrame | null;
  markers: ArUcoMarkerSummary[];
  expectedMarkerIds: number[];
}

/** Displays live 4-ArUco lock coordinates, 3S LiPo battery sensor, and raw ENU/IMU/RF values. */
export function SensorMatrixPanel({
  telemetry,
  markers,
  expectedMarkerIds,
}: SensorMatrixPanelProps) {
  const detectedSet = new Set(markers.map((m) => m.marker_id));

  return (
    <div className="flex h-full min-h-0 flex-col justify-between gap-2 overflow-hidden rounded-xl border border-emerald-300/25 bg-cockpit-panel p-3 text-[10.5px]">
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="font-bold uppercase tracking-wider text-emerald-300">
            4-ArUco Pad Vision
          </span>
          <div className="flex gap-1">
            {expectedMarkerIds.map((id) => (
              <span
                key={id}
                className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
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
        <div className="grid grid-cols-2 gap-1.5 text-[9.5px]">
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
                    ? `(${found.center_px[0].toFixed(0)}, ${found.center_px[1].toFixed(0)})`
                    : "NO LOCK"}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Simulated 3S LiPo Battery Sensor Card */}
      <div className="rounded-lg border border-emerald-300/20 bg-black p-2 text-[9.5px]">
        <div className="mb-1 flex items-center justify-between">
          <span className="font-bold text-emerald-300">BATTERY SENSOR (3S LiPo)</span>
          <span
            className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold ${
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
            <div className="text-[8.5px] text-emerald-300/50">SOC</div>
            <div className="font-bold text-emerald-300">
              {(telemetry?.battery.soc_pct ?? 100).toFixed(1)}%
            </div>
          </div>
          <div className="rounded border border-emerald-300/15 bg-cockpit-panel py-1">
            <div className="text-[8.5px] text-emerald-300/50">VOLT</div>
            <div className="font-bold text-emerald-300">
              {(telemetry?.battery.voltage_v ?? 12.6).toFixed(2)}V
            </div>
          </div>
          <div className="rounded border border-emerald-300/15 bg-cockpit-panel py-1">
            <div className="text-[8.5px] text-emerald-300/50">CURR</div>
            <div className="font-bold text-emerald-300">
              {(telemetry?.battery.current_a ?? 0).toFixed(1)}A
            </div>
          </div>
          <div className="rounded border border-emerald-300/15 bg-cockpit-panel py-1">
            <div className="text-[8.5px] text-emerald-300/50">REM</div>
            <div className="font-bold text-emerald-300">
              {(telemetry?.battery.remaining_s ?? 60).toFixed(1)}s
            </div>
          </div>
        </div>
      </div>

      {/* Live Raw Kinematics & IMU (Standard RGB Axis Colors: X=Red, Y=Green, Z=Blue) */}
      <div className="grid grid-cols-2 gap-2 text-[9.5px]">
        <div className="rounded-lg border border-emerald-300/20 bg-black p-2">
          <div className="mb-1 font-bold text-emerald-300">POSE (ENU)</div>
          <div className="text-red-400">X: {(telemetry?.pose.x ?? 0).toFixed(3)} m</div>
          <div className="text-emerald-400">Y: {(telemetry?.pose.y ?? 0).toFixed(3)} m</div>
          <div className="text-sky-400">Z: {(telemetry?.pose.z ?? 0).toFixed(3)} m</div>
          <div className="text-red-400">
            R: {((telemetry?.pose.roll ?? 0) * RAD_TO_DEG).toFixed(1)}°
          </div>
          <div className="text-emerald-400">
            P: {((telemetry?.pose.pitch ?? 0) * RAD_TO_DEG).toFixed(1)}°
          </div>
          <div className="text-sky-400">
            Y: {((telemetry?.pose.yaw ?? 0) * RAD_TO_DEG).toFixed(1)}°
          </div>
        </div>
        <div className="rounded-lg border border-emerald-300/20 bg-black p-2">
          <div className="mb-1 font-bold text-emerald-300">IMU &amp; RANGE</div>
          <div className="text-red-400">ax: {(telemetry?.imu.ax ?? 0).toFixed(2)} m/s²</div>
          <div className="text-emerald-400">ay: {(telemetry?.imu.ay ?? 0).toFixed(2)} m/s²</div>
          <div className="text-sky-400">az: {(telemetry?.imu.az ?? 0).toFixed(2)} m/s²</div>
          <div className="text-red-400">gx: {(telemetry?.imu.gx ?? 0).toFixed(2)} rad/s</div>
          <div className="text-emerald-400">gy: {(telemetry?.imu.gy ?? 0).toFixed(2)} rad/s</div>
          <div className="text-sky-400">
            RF: {(telemetry?.rangefinder.distance_m ?? 0).toFixed(2)}m{" "}
            {telemetry?.rangefinder.valid ? "✓" : "✕"}
          </div>
        </div>
      </div>

      {/* Latest Touchdown Quality Readout */}
      {telemetry?.last_landing && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-300/20 bg-black px-2.5 py-1.5 text-[9px]">
          <span
            className={`rounded px-1.5 py-0.5 font-bold ${
              telemetry.last_landing.classification === "SOFT_LANDING"
                ? "bg-emerald-300/20 text-emerald-300"
                : "bg-red-500/25 text-red-300"
            }`}
          >
            {telemetry.last_landing.classification === "SOFT_LANDING" ? "SOFT LAND" : "HARD LAND"}
          </span>
          <span className="text-emerald-300/80">
            vz {telemetry.last_landing.impact_vz_mps.toFixed(2)} m/s
          </span>
          <span className="text-sky-300">
            err {telemetry.last_landing.landing_error_cm.toFixed(1)} cm
          </span>
          <span
            className={
              telemetry.last_landing.on_pad
                ? "font-bold text-emerald-300"
                : "font-bold text-amber-300"
            }
          >
            {telemetry.last_landing.on_pad ? "ON PAD" : "OFF PAD"}
          </span>
        </div>
      )}

      {/* Simulator Engine Health (Real-Time Factor, Physics Hz, OSMesa Camera FPS) */}
      <div className="flex items-center justify-between rounded-lg border border-emerald-300/20 bg-black px-2.5 py-1.5 text-[9px] tabular-nums">
        <span className="font-bold uppercase tracking-wider text-emerald-300/70">SIM HEALTH</span>
        <span
          className={`font-bold ${
            (telemetry?.performance?.sim_rtf ?? 0) >= 0.9
              ? "text-emerald-300"
              : (telemetry?.performance?.sim_rtf ?? 0) >= 0.6
                ? "text-amber-300"
                : "text-red-400"
          }`}
        >
          RTF {(telemetry?.performance?.sim_rtf ?? 0).toFixed(2)}x
        </span>
        <span className="text-sky-300">
          {(telemetry?.performance?.physics_hz ?? 0).toFixed(0)} Hz
        </span>
        <span className="text-emerald-300/90">
          CAM {(telemetry?.performance?.camera_fps ?? 0).toFixed(1)} fps
        </span>
      </div>
    </div>
  );
}
