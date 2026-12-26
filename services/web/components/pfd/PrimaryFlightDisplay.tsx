"use client";

import { AirspeedTape } from "@/components/pfd/AirspeedTape";
import { AltitudeTape } from "@/components/pfd/AltitudeTape";
import { AttitudeIndicator } from "@/components/pfd/AttitudeIndicator";
import { VerticalSpeedTape } from "@/components/pfd/VerticalSpeedTape";
import { RAD_TO_DEG } from "@/lib/constants";
import type { TelemetryFrame } from "@/lib/contracts";

interface PrimaryFlightDisplayProps {
  telemetry: TelemetryFrame | null;
}

const PFD_CENTER_X = 186;
const PFD_CENTER_Y = 126;

/**
 * Symmetrical Airbus-style Primary Flight Display orchestrating AirspeedTape,
 * centered rounded-rect AttitudeIndicator, AltitudeTape, and VerticalSpeedTape.
 */
export function PrimaryFlightDisplay({ telemetry }: PrimaryFlightDisplayProps) {
  const rollDeg = (telemetry?.pose.roll ?? 0) * RAD_TO_DEG;
  const pitchDeg = (telemetry?.pose.pitch ?? 0) * RAD_TO_DEG;
  const gs = Math.hypot(telemetry?.velocity.vx ?? 0, telemetry?.velocity.vy ?? 0);
  const alt = telemetry?.pose.z ?? 0;
  const agl = telemetry?.rangefinder.distance_m ?? 0;
  const vsi = telemetry?.velocity.vz ?? 0;

  const cmdVx = telemetry?.teleop_applied.vx_mps ?? 0;
  const cmdVy = telemetry?.teleop_applied.vy_mps ?? 0;
  const cmdVz = telemetry?.teleop_applied.vz_mps ?? 0;
  const fdX = Math.max(-44, Math.min(44, -cmdVy * 12));
  const fdY = Math.max(-42, Math.min(42, -(cmdVz - vsi) * 14 - cmdVx * 4));
  const slipPx = Math.max(-10, Math.min(10, (telemetry?.imu.ay ?? 0) * 3));

  return (
    <section className="flex flex-col rounded-xl border border-emerald-300/25 bg-black p-2">
      <div className="mb-1 flex items-center justify-between px-1 text-[10px]">
        <span className="font-bold uppercase tracking-widest text-emerald-300">
          Primary Flight Display
        </span>
        <span className="text-emerald-300/65">
          R {rollDeg.toFixed(1)}° • P {pitchDeg.toFixed(1)}°
        </span>
      </div>

      <svg viewBox="0 0 400 264" className="w-full select-none bg-black">
        <AirspeedTape cy={PFD_CENTER_Y} groundSpeedMps={gs} />
        <AttitudeIndicator
          cx={PFD_CENTER_X}
          cy={PFD_CENTER_Y}
          rollDeg={rollDeg}
          pitchDeg={pitchDeg}
          fdX={fdX}
          fdY={fdY}
          slipPx={slipPx}
        />
        <AltitudeTape cy={PFD_CENTER_Y} altitudeM={alt} aglM={agl} />
        <VerticalSpeedTape cy={PFD_CENTER_Y} vsiMps={vsi} />
      </svg>
    </section>
  );
}
