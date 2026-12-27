"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  sendTeleopCommand,
  triggerAcroTrick,
  triggerEmergencyStop,
} from "@/lib/apiClient";
import {
  DEFAULT_WS_BASE_URL,
  TAKEOFF_ASSIST_DURATION_MS,
  TAKEOFF_ASSIST_VZ_MPS,
  TELEOP_HEARTBEAT_INTERVAL_MS,
  WS_RECONNECT_DELAY_MS,
} from "@/lib/constants";
import type {
  AcrobaticTrickName,
  PublicConfig,
  TeleopCommandPayload,
} from "@/lib/contracts";

const ZERO_CMD: TeleopCommandPayload = {
  vx_mps: 0,
  vy_mps: 0,
  vz_mps: 0,
  yaw_rate_radps: 0,
};

const CONTROLLED_CODES = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyQ",
  "KeyE",
  "KeyR",
  "KeyF",
  "Space",
  "ShiftLeft",
  "ShiftRight",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

const TRICK_HOTKEYS: Record<string, AcrobaticTrickName> = {
  KeyZ: "ROLL_CCW",
  KeyX: "BACKFLIP",
  KeyC: "ROLL_CW",
};

export interface TeleopControlState {
  activeKeys: Set<string>;
  speedScale: number;
  setSpeedScale: (scale: number) => void;
  wsConnected: boolean;
  latencyMs: number | null;
  takeoffActive: boolean;
  setButtonVector: (cmd: TeleopCommandPayload) => void;
  sendZeroHover: () => void;
  triggerTakeoffAssist: () => void;
  triggerTrick: (trick: AcrobaticTrickName) => Promise<void>;
  triggerEstop: () => Promise<void>;
}

/**
 * Low-latency WebSocket teleoperation controller with immediate edge dispatch,
 * guaranteed Space takeoff capture (preventing button-focus hijack), and RTT measurement.
 */
export function useTeleopControl(
  config: PublicConfig | null,
  enabled: boolean
): TeleopControlState {
  const [speedScale, setSpeedScale] = useState<number>(
    config?.teleop.default_speed_scale ?? 0.75
  );
  const [activeKeys, setActiveKeys] = useState<Set<string>>(new Set());
  const [wsConnected, setWsConnected] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [takeoffActive, setTakeoffActive] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const activeKeysRef = useRef<Set<string>>(new Set());
  const buttonVecRef = useRef<TeleopCommandPayload>(ZERO_CMD);
  const speedScaleRef = useRef<number>(speedScale);
  const takeoffTimerRef = useRef<number | null>(null);
  const takeoffActiveRef = useRef<boolean>(false);

  useEffect(() => {
    if (config) {
      setSpeedScale(config.teleop.default_speed_scale);
      speedScaleRef.current = config.teleop.default_speed_scale;
    }
  }, [config]);

  useEffect(() => {
    speedScaleRef.current = speedScale;
  }, [speedScale]);

  const dispatchCommand = useCallback(
    (cmd: TeleopCommandPayload) => {
      if (!enabled) return;
      const ws = wsRef.current;
      const nowMs = Date.now();
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ ...cmd, client_ts_ms: nowMs }));
      } else {
        void sendTeleopCommand(cmd).catch(() => undefined);
      }
    },
    [enabled]
  );

  const computeCurrentCommand = useCallback((): TeleopCommandPayload => {
    const maxXy = (config?.teleop.max_linear_vel_xy_mps ?? 3.5) * speedScaleRef.current;
    const maxZ = (config?.teleop.max_linear_vel_z_mps ?? 2.2) * speedScaleRef.current;
    const maxYaw = (config?.teleop.max_yaw_rate_radps ?? 2.0) * speedScaleRef.current;

    const keys = activeKeysRef.current;
    const btn = buttonVecRef.current;

    let vx = btn.vx_mps * maxXy;
    let vy = btn.vy_mps * maxXy;
    let vz = btn.vz_mps * maxZ;
    let yawRate = btn.yaw_rate_radps * maxYaw;

    if (keys.has("KeyW") || keys.has("ArrowUp")) vx += maxXy;
    if (keys.has("KeyS") || keys.has("ArrowDown")) vx -= maxXy;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) vy += maxXy;
    if (keys.has("KeyD") || keys.has("ArrowRight")) vy -= maxXy;
    if (keys.has("Space") || keys.has("KeyR")) vz += maxZ;
    if (keys.has("ShiftLeft") || keys.has("ShiftRight") || keys.has("KeyF")) vz -= maxZ;
    if (keys.has("KeyQ")) yawRate += maxYaw;
    if (keys.has("KeyE")) yawRate -= maxYaw;

    if (takeoffActiveRef.current && vz === 0) {
      vz = TAKEOFF_ASSIST_VZ_MPS;
    }

    return {
      vx_mps: Math.max(-maxXy, Math.min(maxXy, vx)),
      vy_mps: Math.max(-maxXy, Math.min(maxXy, vy)),
      vz_mps: Math.max(-maxZ, Math.min(maxZ, vz)),
      yaw_rate_radps: Math.max(-maxYaw, Math.min(maxYaw, yawRate)),
    };
  }, [config]);

  const cancelTakeoffAssist = useCallback(() => {
    if (takeoffTimerRef.current !== null) {
      window.clearTimeout(takeoffTimerRef.current);
      takeoffTimerRef.current = null;
    }
    takeoffActiveRef.current = false;
    setTakeoffActive(false);
  }, []);

  const triggerEstop = useCallback(async () => {
    cancelTakeoffAssist();
    activeKeysRef.current = new Set();
    setActiveKeys(new Set());
    buttonVecRef.current = ZERO_CMD;
    dispatchCommand(ZERO_CMD);
    await triggerEmergencyStop();
  }, [cancelTakeoffAssist, dispatchCommand]);

  const setButtonVector = useCallback(
    (cmd: TeleopCommandPayload) => {
      buttonVecRef.current = cmd;
      dispatchCommand(computeCurrentCommand());
    },
    [computeCurrentCommand, dispatchCommand]
  );

  const sendZeroHover = useCallback(() => {
    cancelTakeoffAssist();
    activeKeysRef.current = new Set();
    setActiveKeys(new Set());
    buttonVecRef.current = ZERO_CMD;
    dispatchCommand(ZERO_CMD);
  }, [cancelTakeoffAssist, dispatchCommand]);

  const triggerTakeoffAssist = useCallback(() => {
    if (!enabled) return;
    cancelTakeoffAssist();
    takeoffActiveRef.current = true;
    setTakeoffActive(true);
    dispatchCommand(computeCurrentCommand());
    takeoffTimerRef.current = window.setTimeout(() => {
      takeoffActiveRef.current = false;
      setTakeoffActive(false);
      dispatchCommand(computeCurrentCommand());
    }, TAKEOFF_ASSIST_DURATION_MS);
  }, [cancelTakeoffAssist, computeCurrentCommand, dispatchCommand, enabled]);

  const triggerTrick = useCallback(
    async (trick: AcrobaticTrickName) => {
      if (!enabled) return;
      cancelTakeoffAssist();
      await triggerAcroTrick(trick).catch(() => undefined);
    },
    [cancelTakeoffAssist, enabled]
  );

  // Persistent low-latency WebSocket `/ws/teleop`
  useEffect(() => {
    if (!enabled) {
      setWsConnected(false);
      setLatencyMs(null);
      return;
    }

    let closed = false;
    let retryTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const ws = new WebSocket(`${DEFAULT_WS_BASE_URL}/ws/teleop`);
      wsRef.current = ws;

      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        if (wsRef.current === ws) wsRef.current = null;
        if (!closed) {
          retryTimer = window.setTimeout(connect, WS_RECONNECT_DELAY_MS);
        }
      };
      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as {
            ack?: boolean;
            client_ts_ms?: number;
          };
          if (parsed.ack && typeof parsed.client_ts_ms === "number") {
            const rtt = Math.max(1, Date.now() - parsed.client_ts_ms);
            setLatencyMs(rtt);
          }
        } catch {
          // Ignore non-JSON frames
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [enabled]);

  // Global keyboard listeners + 25 Hz keepalive while any control is held
  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }

      if (event.code === "Escape") {
        event.preventDefault();
        void triggerEstop();
        return;
      }

      const trick = TRICK_HOTKEYS[event.code];
      if (trick) {
        event.preventDefault();
        if (!event.repeat) {
          void triggerTrick(trick);
        }
        return;
      }

      if (!CONTROLLED_CODES.has(event.code)) return;

      // Prevent Space/Arrow from triggering focused UI buttons or scrolling
      event.preventDefault();
      if (target && target.tagName === "BUTTON") {
        target.blur();
      }

      if (!activeKeysRef.current.has(event.code)) {
        const next = new Set(activeKeysRef.current);
        next.add(event.code);
        activeKeysRef.current = next;
        setActiveKeys(next);
        dispatchCommand(computeCurrentCommand());
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (activeKeysRef.current.has(event.code)) {
        const next = new Set(activeKeysRef.current);
        next.delete(event.code);
        activeKeysRef.current = next;
        setActiveKeys(next);
        // Immediate stop/recompute on release eliminates drift latency
        dispatchCommand(computeCurrentCommand());
      }
    };

    const onBlur = () => {
      cancelTakeoffAssist();
      activeKeysRef.current = new Set();
      setActiveKeys(new Set());
      buttonVecRef.current = ZERO_CMD;
      dispatchCommand(ZERO_CMD);
    };

    window.addEventListener("keydown", onKeyDown, { capture: true });
    window.addEventListener("keyup", onKeyUp, { capture: true });
    window.addEventListener("blur", onBlur);

    const heartbeat = window.setInterval(() => {
      const cmd = computeCurrentCommand();
      const active =
        cmd.vx_mps !== 0 ||
        cmd.vy_mps !== 0 ||
        cmd.vz_mps !== 0 ||
        cmd.yaw_rate_radps !== 0;
      if (active) {
        dispatchCommand(cmd);
      }
    }, TELEOP_HEARTBEAT_INTERVAL_MS);

    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      window.removeEventListener("keyup", onKeyUp, { capture: true });
      window.removeEventListener("blur", onBlur);
      window.clearInterval(heartbeat);
      cancelTakeoffAssist();
    };
  }, [
    cancelTakeoffAssist,
    computeCurrentCommand,
    dispatchCommand,
    enabled,
    triggerEstop,
    triggerTrick,
  ]);

  return {
    activeKeys,
    speedScale,
    setSpeedScale,
    wsConnected,
    latencyMs,
    takeoffActive,
    setButtonVector,
    sendZeroHover,
    triggerTakeoffAssist,
    triggerTrick,
    triggerEstop,
  };
}
