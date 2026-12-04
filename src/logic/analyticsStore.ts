/**
 * logic/analyticsStore.ts — Pure visible-time clock, multi-tab session merge,
 * 50-session cap, legacy v1 migration, and CSV serialization.
 */

import { sanitizeCsvCell } from "./feelTestLogic.js";

export const ANALYTICS_STORAGE_KEY_V1 = "ripple_local_analytics_v1";
export const ANALYTICS_STORAGE_KEY_V2 = "ripple_local_analytics_v2";

export interface SessionRecord {
  schemaVersion: 1 | 2;
  session_length_metric: "wall_clock_seconds" | "visible_seconds";
  id: string;
  startTimeIso: string;
  first_tap_ms: number | null;
  taps_in_first_30s: number;
  session_length_s: number;
  reached_2_minutes: boolean;
}

export interface VisibleClock {
  accumulatedVisibleMs: number;
  visibleSegmentStartMs: number | null;
}

export function createVisibleClock(nowMs: number, isHidden: boolean): VisibleClock {
  return {
    accumulatedVisibleMs: 0,
    visibleSegmentStartMs: isHidden ? null : nowMs,
  };
}

export function setClockVisibility(clock: VisibleClock, isHidden: boolean, nowMs: number): void {
  if (isHidden) {
    if (clock.visibleSegmentStartMs !== null) {
      clock.accumulatedVisibleMs += Math.max(0, nowMs - clock.visibleSegmentStartMs);
      clock.visibleSegmentStartMs = null;
    }
  } else if (clock.visibleSegmentStartMs === null) {
    clock.visibleSegmentStartMs = nowMs;
  }
}

export function getVisibleElapsedMs(clock: VisibleClock, nowMs: number): number {
  const active =
    clock.visibleSegmentStartMs !== null ? Math.max(0, nowMs - clock.visibleSegmentStartMs) : 0;
  return clock.accumulatedVisibleMs + active;
}

function normalizeRecord(raw: unknown, defaultVersion: 1 | 2): SessionRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== "string") return null;

  const version: 1 | 2 = obj.schemaVersion === 1 || defaultVersion === 1 ? 1 : 2;
  const metric =
    obj.session_length_metric === "wall_clock_seconds" || version === 1
      ? "wall_clock_seconds"
      : "visible_seconds";

  return {
    schemaVersion: version,
    session_length_metric: metric,
    id: obj.id,
    startTimeIso: typeof obj.startTimeIso === "string" ? obj.startTimeIso : "",
    first_tap_ms: typeof obj.first_tap_ms === "number" ? obj.first_tap_ms : null,
    taps_in_first_30s: typeof obj.taps_in_first_30s === "number" ? obj.taps_in_first_30s : 0,
    session_length_s: typeof obj.session_length_s === "number" ? obj.session_length_s : 0,
    reached_2_minutes: Boolean(obj.reached_2_minutes),
  };
}

function safeParseList(rawJson: string | null, defaultVersion: 1 | 2): SessionRecord[] {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    const out: SessionRecord[] = [];
    for (const item of parsed) {
      const norm = normalizeRecord(item, defaultVersion);
      if (norm) out.push(norm);
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Merges v2 and legacy v1 stored records with the current live session by session id
 * (preserving concurrent tabs' sessions), sorts chronologically, and caps at maxSessions.
 */
export function mergeAndCapSessions(
  v2RawJson: string | null,
  v1RawJson: string | null,
  currentSession: SessionRecord,
  maxSessions: number,
): SessionRecord[] {
  const byId = new Map<string, SessionRecord>();

  for (const r of safeParseList(v1RawJson, 1)) {
    byId.set(r.id, r);
  }
  for (const r of safeParseList(v2RawJson, 2)) {
    byId.set(r.id, r);
  }
  // Current tab's live session always updates its own id
  byId.set(currentSession.id, { ...currentSession });

  const merged = Array.from(byId.values());
  merged.sort((a, b) => a.startTimeIso.localeCompare(b.startTimeIso));

  if (maxSessions > 0 && merged.length > maxSessions) {
    return merged.slice(merged.length - maxSessions);
  }
  return merged;
}

export function buildAnalyticsCsv(sessions: readonly SessionRecord[]): string {
  const headers = [
    "schema_version",
    "session_length_metric",
    "session_id",
    "start_time_iso",
    "first_tap_ms",
    "taps_in_first_30s",
    "session_length_seconds",
    "reached_2_minutes",
  ];

  const rows = sessions.map((s) =>
    [
      s.schemaVersion,
      s.session_length_metric,
      s.id,
      s.startTimeIso,
      s.first_tap_ms,
      s.taps_in_first_30s,
      s.session_length_s,
      s.reached_2_minutes,
    ]
      .map(sanitizeCsvCell)
      .join(","),
  );

  return [headers.join(","), ...rows].join("\r\n");
}
