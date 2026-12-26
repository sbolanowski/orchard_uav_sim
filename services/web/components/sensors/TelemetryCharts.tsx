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
const CHART_HEIGHT = 100;
const PLOT_LEFT = 2;
const PLOT_RIGHT = 298;
const PLOT_TOP = 4;
const PLOT_BOTTOM = 96;

// Standard robotics RGB axis color convention (X=Red, Y=Green, Z=Blue)
const AXIS_X_RED = "#f87171";
const AXIS_Y_GREEN = "#4ade80";
const AXIS_Z_BLUE = "#38bdf8";

function SparklineChart({ title, unit, series, minSpan = 1.0 }: MiniChartProps) {
  const allValues = series.flatMap((s) => s.values);
  let minVal = allValues.length > 0 ? Math.min(...allValues) : -1;
  let maxVal = allValues.length > 0 ? Math.max(...allValues) : 1;
  if (maxVal - minVal < minSpan) {
    const mid = (maxVal + minVal) / 2;
    minVal = mid - minSpan / 2;
    maxVal = mid + minSpan / 2;
  }
  const midVal = (maxVal + minVal) / 2;
  const plotW = PLOT_RIGHT - PLOT_LEFT;
  const plotH = PLOT_BOTTOM - PLOT_TOP;

  const toPoints = (values: number[]): string => {
    if (values.length < 2) return "";
    const denomX = Math.max(1, values.length - 1);
    const spanY = Math.max(1e-6, maxVal - minVal);
    return values
      .map((val, idx) => {
        const x = PLOT_LEFT + (idx / denomX) * plotW;
        const normY = (val - minVal) / spanY;
        const y = PLOT_BOTTOM - normY * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  };

  const yTicks = [
    { value: maxVal, y: PLOT_TOP },
    { value: midVal, y: PLOT_TOP + plotH / 2 },
    { value: minVal, y: PLOT_BOTTOM },
  ];

  return (
    <div className="flex min-h-0 flex-col justify-between rounded-lg border border-emerald-300/20 bg-black p-2">
      <div className="flex items-center justify-between text-[10.5px]">
        <span className="font-bold text-emerald-300">{title}</span>
        <span className="text-[9.5px] font-bold text-emerald-300/65">({unit})</span>
      </div>

      <div className="my-1 flex min-h-0 flex-1 items-stretch gap-1">
        {/* Crisp non-stretched HTML Y-Axis labels (half visual height, zero SVG distortion) */}
        <div className="flex w-7 shrink-0 flex-col justify-between py-0.5 text-right text-[7.5px] font-semibold leading-none tabular-nums text-emerald-300/70">
          {yTicks.map((tick, idx) => (
            <span key={idx}>{tick.value.toFixed(1)}</span>
          ))}
        </div>

        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          className="min-h-0 min-w-0 flex-1"
          preserveAspectRatio="none"
        >
          {/* Left Y-Axis Spine */}
          <line
            x1={PLOT_LEFT}
            y1={PLOT_TOP}
            x2={PLOT_LEFT}
            y2={PLOT_BOTTOM}
            stroke="rgba(110, 231, 183, 0.3)"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />

          {/* Horizontal Gridlines */}
          {yTicks.map((tick, idx) => (
            <line
              key={idx}
              x1={PLOT_LEFT}
              y1={tick.y}
              x2={PLOT_RIGHT}
              y2={tick.y}
              stroke="rgba(110, 231, 183, 0.14)"
              strokeDasharray="3 3"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ))}

          {/* Data Series Curves */}
          {series.map((s) => (
            <polyline
              key={s.label}
              fill="none"
              stroke={s.color}
              strokeWidth={1.8}
              vectorEffect="non-scaling-stroke"
              points={toPoints(s.values)}
            />
          ))}
        </svg>
      </div>

      <div className="flex flex-wrap gap-2.5 text-[9.5px]">
        {series.map((s) => {
          const latest = s.values.length > 0 ? s.values[s.values.length - 1] : 0;
          return (
            <span key={s.label} className="flex items-center gap-1" style={{ color: s.color }}>
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: s.color }}
              />
              {s.label}: {latest.toFixed(2)} {unit}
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

/** Full-height 4-channel live sensor charts with Y-axis scales, units, and RGB axis colors. */
export function TelemetryCharts({ history }: TelemetryChartsProps) {
  return (
    <section className="flex h-full min-h-0 flex-col rounded-xl border border-emerald-300/25 bg-cockpit-panel p-2.5">
      <div className="mb-1.5 flex items-center justify-between">
        <h2 className="text-[10px] font-bold uppercase tracking-widest text-emerald-300">
          Live Sensor Telemetry
        </h2>
        <span className="text-[10px] text-emerald-300/50">{history.length} samples</span>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-2 lg:grid-cols-4">
        <SparklineChart
          title="Altitude & Rangefinder"
          unit="m"
          minSpan={1.5}
          series={[
            { label: "Z", color: AXIS_Z_BLUE, values: history.map((f) => f.pose.z) },
            {
              label: "RF",
              color: "#fde047",
              values: history.map((f) => f.rangefinder.distance_m),
            },
          ]}
        />
        <SparklineChart
          title="Attitude (R/P/Y)"
          unit="deg"
          minSpan={20}
          series={[
            { label: "R", color: AXIS_X_RED, values: history.map((f) => f.pose.roll * RAD_TO_DEG) },
            {
              label: "P",
              color: AXIS_Y_GREEN,
              values: history.map((f) => f.pose.pitch * RAD_TO_DEG),
            },
            { label: "Y", color: AXIS_Z_BLUE, values: history.map((f) => f.pose.yaw * RAD_TO_DEG) },
          ]}
        />
        <SparklineChart
          title="IMU Accelerometer"
          unit="m/s²"
          minSpan={4}
          series={[
            { label: "ax", color: AXIS_X_RED, values: history.map((f) => f.imu.ax) },
            { label: "ay", color: AXIS_Y_GREEN, values: history.map((f) => f.imu.ay) },
            { label: "az", color: AXIS_Z_BLUE, values: history.map((f) => f.imu.az) },
          ]}
        />
        <SparklineChart
          title="IMU Gyroscope"
          unit="rad/s"
          minSpan={1.0}
          series={[
            { label: "gx", color: AXIS_X_RED, values: history.map((f) => f.imu.gx) },
            { label: "gy", color: AXIS_Y_GREEN, values: history.map((f) => f.imu.gy) },
            { label: "gz", color: AXIS_Z_BLUE, values: history.map((f) => f.imu.gz) },
          ]}
        />
      </div>
    </section>
  );
}
