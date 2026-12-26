"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { fetchReplayDetail, fetchReplayList } from "@/lib/apiClient";
import { REPLAY_TICK_BASE_HZ, TELEMETRY_HISTORY_MAX_POINTS } from "@/lib/constants";
import {
  replayRowToTelemetryFrame,
  type AuditEvent,
  type EpisodeDetail,
  type EpisodeSummary,
  type TelemetryFrame,
} from "@/lib/contracts";

export interface ReplayPlayerState {
  episodes: EpisodeSummary[];
  selectedRunId: string | null;
  frames: TelemetryFrame[];
  currentIndex: number;
  currentFrame: TelemetryFrame | null;
  historyWindow: TelemetryFrame[];
  trailSlice: TelemetryFrame[];
  events: AuditEvent[];
  isPlaying: boolean;
  speedMultiplier: number;
  loading: boolean;
  refreshEpisodes: () => Promise<void>;
  selectEpisode: (runId: string) => void;
  togglePlay: () => void;
  seek: (index: number) => void;
  setSpeedMultiplier: (speed: number) => void;
}

/** Manages recorded episode listing, Parquet telemetry loading, and deterministic playback. */
export function useReplayPlayer(active: boolean): ReplayPlayerState {
  const [episodes, setEpisodes] = useState<EpisodeSummary[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [detail, setDetail] = useState<EpisodeDetail | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState(1);
  const [loading, setLoading] = useState(false);

  const refreshEpisodes = useCallback(async () => {
    try {
      const list = await fetchReplayList();
      setEpisodes(list);
      setSelectedRunId((prev) => (prev === null && list.length > 0 ? list[0].run_id : prev));
    } catch {
      // Gateway may still be starting
    }
  }, []);

  useEffect(() => {
    void refreshEpisodes();
  }, [refreshEpisodes]);

  useEffect(() => {
    if (!active || !selectedRunId) return;
    let mounted = true;
    setLoading(true);
    setIsPlaying(false);
    void fetchReplayDetail(selectedRunId)
      .then((res) => {
        if (!mounted) return;
        setDetail(res);
        setCurrentIndex(0);
      })
      .catch(() => undefined)
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [active, selectedRunId]);

  const frames = useMemo<TelemetryFrame[]>(() => {
    if (!detail) return [];
    return detail.telemetry.map((row) => replayRowToTelemetryFrame(detail.summary.run_id, row));
  }, [detail]);

  useEffect(() => {
    if (!isPlaying || frames.length === 0) return;
    const intervalMs = Math.max(16, Math.round(1000 / (REPLAY_TICK_BASE_HZ * speedMultiplier)));
    const timer = window.setInterval(() => {
      setCurrentIndex((idx) => {
        if (idx + 1 >= frames.length) {
          setIsPlaying(false);
          return idx;
        }
        return idx + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, speedMultiplier, frames.length]);

  const currentFrame = frames[currentIndex] ?? null;

  const historyWindow = useMemo(() => {
    const start = Math.max(0, currentIndex - TELEMETRY_HISTORY_MAX_POINTS + 1);
    return frames.slice(start, currentIndex + 1);
  }, [frames, currentIndex]);

  const trailSlice = useMemo(() => frames.slice(0, currentIndex + 1), [frames, currentIndex]);

  return {
    episodes,
    selectedRunId,
    frames,
    currentIndex,
    currentFrame,
    historyWindow,
    trailSlice,
    events: detail?.events ?? [],
    isPlaying,
    speedMultiplier,
    loading,
    refreshEpisodes,
    selectEpisode: setSelectedRunId,
    togglePlay: () => setIsPlaying((p) => !p),
    seek: (idx: number) => {
      setIsPlaying(false);
      setCurrentIndex(idx);
    },
    setSpeedMultiplier,
  };
}
