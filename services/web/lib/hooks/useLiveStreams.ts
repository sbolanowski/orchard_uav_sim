"use client";

import { useEffect, useState } from "react";

import { fetchHealth, fetchPublicConfig } from "@/lib/apiClient";
import {
  DEFAULT_WS_BASE_URL,
  TELEMETRY_HISTORY_MAX_POINTS,
  WS_RECONNECT_DELAY_MS,
} from "@/lib/constants";
import type {
  CameraBundle,
  HealthResponse,
  PublicConfig,
  TelemetryFrame,
} from "@/lib/contracts";

export interface LiveStreamsState {
  health: HealthResponse | null;
  config: PublicConfig | null;
  isReplayOnly: boolean;
  telemWsConnected: boolean;
  camWsConnected: boolean;
  liveTelemetry: TelemetryFrame | null;
  liveHistory: TelemetryFrame[];
  cameras: CameraBundle | null;
}

/** Manages API bootstrap (`/health`, `/api/v1/config`) and live telemetry/camera WebSockets. */
export function useLiveStreams(): LiveStreamsState {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [telemWsConnected, setTelemWsConnected] = useState(false);
  const [camWsConnected, setCamWsConnected] = useState(false);
  const [liveTelemetry, setLiveTelemetry] = useState<TelemetryFrame | null>(null);
  const [liveHistory, setLiveHistory] = useState<TelemetryFrame[]>([]);
  const [cameras, setCameras] = useState<CameraBundle | null>(null);

  const isReplayOnly = health?.sim_mode === "replay";

  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      try {
        const [h, cfg] = await Promise.all([fetchHealth(), fetchPublicConfig()]);
        if (!active) return;
        setHealth(h);
        setConfig(cfg);
      } catch {
        // Gateway may still be booting
      }
    };
    void bootstrap();

    const poll = window.setInterval(() => {
      void fetchHealth()
        .then((h) => {
          if (active) setHealth(h);
        })
        .catch(() => undefined);
    }, 5000);

    return () => {
      active = false;
      window.clearInterval(poll);
    };
  }, []);

  useEffect(() => {
    if (isReplayOnly) {
      setTelemWsConnected(false);
      setCamWsConnected(false);
      return;
    }

    let closed = false;
    let telemWs: WebSocket | null = null;
    let camWs: WebSocket | null = null;
    let telemRetry: number | null = null;
    let camRetry: number | null = null;

    const connectTelemetry = () => {
      if (closed) return;
      telemWs = new WebSocket(`${DEFAULT_WS_BASE_URL}/ws/telemetry`);
      telemWs.onopen = () => setTelemWsConnected(true);
      telemWs.onclose = () => {
        setTelemWsConnected(false);
        if (!closed) {
          telemRetry = window.setTimeout(connectTelemetry, WS_RECONNECT_DELAY_MS);
        }
      };
      telemWs.onmessage = (event) => {
        try {
          const frame = JSON.parse(String(event.data)) as TelemetryFrame;
          setLiveTelemetry(frame);
          setLiveHistory((prev) => {
            if (prev.length > 0 && prev[prev.length - 1].run_id !== frame.run_id) {
              return [frame];
            }
            const next = [...prev, frame];
            return next.length > TELEMETRY_HISTORY_MAX_POINTS
              ? next.slice(next.length - TELEMETRY_HISTORY_MAX_POINTS)
              : next;
          });
        } catch {
          // Ignore malformed payloads
        }
      };
    };

    const connectCameras = () => {
      if (closed) return;
      camWs = new WebSocket(`${DEFAULT_WS_BASE_URL}/ws/cameras`);
      camWs.onopen = () => setCamWsConnected(true);
      camWs.onclose = () => {
        setCamWsConnected(false);
        if (!closed) {
          camRetry = window.setTimeout(connectCameras, WS_RECONNECT_DELAY_MS);
        }
      };
      camWs.onmessage = (event) => {
        try {
          const bundle = JSON.parse(String(event.data)) as CameraBundle;
          setCameras(bundle);
        } catch {
          // Ignore malformed payloads
        }
      };
    };

    connectTelemetry();
    connectCameras();

    return () => {
      closed = true;
      if (telemRetry !== null) window.clearTimeout(telemRetry);
      if (camRetry !== null) window.clearTimeout(camRetry);
      telemWs?.close();
      camWs?.close();
    };
  }, [isReplayOnly]);

  return {
    health,
    config,
    isReplayOnly,
    telemWsConnected,
    camWsConnected,
    liveTelemetry,
    liveHistory,
    cameras,
  };
}
