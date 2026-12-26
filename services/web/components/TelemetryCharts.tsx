"use client";

import { RAD_TO_DEG } from "@/lib/constants";
import type { TelemetryFrame } from "@/lib/contracts";

interface SeriesSpec {
  label: string;
  color: string;
  values: number[];
}

interface MiniChartProps {
  title: string;
  unit: string;
  series: SeriesSpec[];
  minSpan?: number;
}

const CHART_WIDTH = 300;
const CHART_HEIGHT = 96;
const CHART_PAD_Y = 8;

function SparklineChart({ title, unit, series, minSpan = 1.0 }: MiniChartProps) {
  const allValues = series.flatMap((s) => s.values);
  let minVal = allValues.length > 0 ? Math.min(...allValues) : -1;
  let maxVal = allValues.length > 0 ? Math.max(...allValues) : 1;
  if (maxVal - minVal < minSpan) {
    const mid = (maxVal + minVal) / 2;
    minVal = mid - minSpan / 2;
    maxVal = mid + minSpan / 2;
  }

  const toPoints = (values: number[]): string => {
    if (values.length < 2) {
      return "";
    }
    const denomX = Math.max(1, values.length - 1);
    const spanY = Math.max(1e-6, maxVal - minVal);
    return values
      .map((val, idx) => {
        const x = (idx / denomX) * CHART_WIDTH;
        const normY = (val - minVal) / spanY;
        const y = CHART_HEIGHT - CHART_PAD_Y - normY * (CHART_HEIGHT - CHART_PAD_Y * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  };

  return (
    <div className="flex min-h-0 flex-col justify-between rounded-lg border border-slate-800 bg-slate-950/75 p-2.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold text-slate-200">{title}</span>
        <span className="font-mono text-[10px] text-slate-400">
          [{minVal.toFixed(1)}, {maxVal.toFixed(1)}] {unit}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        className="my-1 min-h-0 w-full flex-1 overflow-visible"
        preserveAspectRatio="none"
      >
        <line
          x1={0}
          y1={CHART_HEIGHT / 2}
          x2={CHART_WIDTH}
          y2={CHART_HEIGHT / 2}
          stroke="#1e293b"
          strokeDasharray="3 3"
          strokeWidth={1}
        />
        {series.map((s) => (
          <polyline
            key={s.label}
            fill="none"
            stroke={s.color}
            strokeWidth={1.8}
            points={toPoints(s.values)}
          />
        ))}
      </svg>
      <div className="flex flex-wrap gap-2.5 font-mono text-[10px]">
        {series.map((s) => {
          const latest = s.values.length > 0 ? s.values[s.values.length - 1] : 0;
          return (
            <span key={s.label} className="flex items-center gap-1 text-slate-300">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: s.color }}
              />
              {s.label}: {latest.toFixed(2)}
            </span>
          );
        })}
      </div>
    </div>
  );
}

interface TelemetryChartsProps {
  history: TelemetryFrame[];
}

/** Full-height 4-channel live sensor charts fitting zero-scroll cockpit grids. */
export function TelemetryCharts({ history }: TelemetryChartsProps) {
  return (
    <section className="flex h-full min-h-0 flex-col rounded-xl border border-cockpit-border bg-cockpit-panel p-2.5">
      <div className="mb-1.5 flex items-center justify-between">
        <h2 className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-300">
          Live Sensor Telemetry
        </h2>
        <span className="font-mono text-[10px] text-slate-500">{history.length} samples</span>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-2 lg:grid-cols-4">
        <SparklineChart
          title="Altitude & Rangefinder"
          unit="m"
          minSpan={1.5}
          series={[
            { label: "Z", color: "#38bdf8", values: history.map((f) => f.pose.z) },
            {
              label: "RF",
              color: "#facc15",
              values: history.map((f) => f.rangefinder.distance_m),
            },
          ]}
        />
        <SparklineChart
          title="Attitude (R/P/Y)"
          unit="deg"
          minSpan={20}
          series={[
            { label: "R", color: "#fb7185", values: history.map((f) => f.pose.roll * RAD_TO_DEG) },
            {
              label: "P",
              color: "#34d399",
              values: history.map((f) => f.pose.pitch * RAD_TO_DEG),
            },
            { label: "Y", color: "#a78bfa", values: history.map((f) => f.pose.yaw * RAD_TO_DEG) },
          ]}
        />
        <SparklineChart
          title="IMU Accelerometer"
          unit="m/s²"
          minSpan={4}
          series={[
            { label: "ax", color: "#f87171", values: history.map((f) => f.imu.ax) },
            { label: "ay", color: "#4ade80", values: history.map((f) => f.imu.ay) },
            { label: "az", color: "#60a5fa", values: history.map((f) => f.imu.az) },
          ]}
        />
        <SparklineChart
          title="IMU Gyroscope"
          unit="rad/s"
          minSpan={1.0}
          series={[
            { label: "gx", color: "#f97316", values: history.map((f) => f.imu.gx) },
            { label: "gy", color: "#2dd4bf", values: history.map((f) => f.imu.gy) },
            { label: "gz", color: "#c084fc", values: history.map((f) => f.imu.gz) },
          ]}
        />
      </div>
    </section>
  );
}
