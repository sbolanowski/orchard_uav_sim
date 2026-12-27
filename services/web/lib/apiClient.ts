/** Typed REST client helpers for CitrusGuard-Sim public API gateway. */

import { DEFAULT_API_BASE_URL } from "@/lib/constants";
import type {
  AcrobaticTrickName,
  EpisodeDetail,
  EpisodeSummary,
  HealthResponse,
  PublicConfig,
  TeleopCommandPayload,
} from "@/lib/contracts";

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${DEFAULT_API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`API ${path} failed (${response.status}): ${text}`);
  }
  return (await response.json()) as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  return fetchJson<HealthResponse>("/health");
}

export function fetchPublicConfig(): Promise<PublicConfig> {
  return fetchJson<PublicConfig>("/api/v1/config");
}

export function sendTeleopCommand(payload: TeleopCommandPayload): Promise<{ accepted: boolean }> {
  return fetchJson<{ accepted: boolean }>("/api/v1/simulation/teleop", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function triggerEmergencyStop(): Promise<{ estop_active: boolean }> {
  return fetchJson<{ estop_active: boolean }>("/api/v1/simulation/estop", {
    method: "POST",
  });
}

export function setMotorsArmed(armed: boolean): Promise<{ motors_armed: boolean }> {
  return fetchJson<{ motors_armed: boolean }>("/api/v1/simulation/arm", {
    method: "POST",
    body: JSON.stringify({ armed }),
  });
}

export function triggerAcroTrick(
  trick: AcrobaticTrickName
): Promise<{ accepted: boolean; trick: AcrobaticTrickName; reason: string }> {
  return fetchJson<{ accepted: boolean; trick: AcrobaticTrickName; reason: string }>(
    "/api/v1/simulation/trick",
    {
      method: "POST",
      body: JSON.stringify({ trick }),
    }
  );
}

export function resetEpisode(
  seed: number,
  recordEpisode: boolean
): Promise<{ reset: boolean; run_id: string }> {
  return fetchJson<{ reset: boolean; run_id: string }>("/api/v1/simulation/reset", {
    method: "POST",
    body: JSON.stringify({ seed, record_episode: recordEpisode }),
  });
}

export function setRecordingState(
  enabled: boolean
): Promise<{ requested_recording: boolean; last_saved_summary: EpisodeSummary | null }> {
  return fetchJson<{ requested_recording: boolean; last_saved_summary: EpisodeSummary | null }>(
    "/api/v1/simulation/recording",
    {
      method: "POST",
      body: JSON.stringify({ enabled }),
    }
  );
}

export function fetchReplayList(): Promise<EpisodeSummary[]> {
  return fetchJson<EpisodeSummary[]>("/api/v1/replays");
}

export function fetchReplayDetail(runId: string): Promise<EpisodeDetail> {
  return fetchJson<EpisodeDetail>(`/api/v1/replays/${encodeURIComponent(runId)}`);
}
