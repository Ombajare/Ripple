/**
 * logic/feelTestLogic.ts — Pure Feel Test schema migration, CSV sanitization, and serialization.
 */

export const FEEL_TEST_STORAGE_KEY_V1 = "ripple_feel_test_records_v1";
export const FEEL_TEST_STORAGE_KEY_V2 = "ripple_feel_test_records_v2";

export interface FeelTestObservationV2 {
  schemaVersion: 2;
  id: string;
  testerId: string;
  timestampIso: string;
  sessionDurationSec: number;
  firstTapMs: number | null;
  tapsInFirst30s: number;
  totalTaps: number;
  playedPast2Min: boolean;
  tapsPast2Min: number;
  reactions: string[];
  notes: string;
}

export interface LegacyFeelTestObservationV1 {
  id?: string;
  testerId?: string;
  timestampIso?: string;
  sessionDurationSec?: number;
  firstTapMs?: number | null;
  tapsInFirst30s?: number;
  totalTaps?: number;
  playedPast2Min?: boolean;
  tapsPast2Min?: number;
  reaction?: string;
  reactions?: string[];
  notes?: string;
  schemaVersion?: number;
}

function normalizeRecord(raw: LegacyFeelTestObservationV1): FeelTestObservationV2 | null {
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string") return null;
  const reactions = Array.isArray(raw.reactions)
    ? raw.reactions.filter((r): r is string => typeof r === "string" && r.length > 0)
    : typeof raw.reaction === "string" && raw.reaction.length > 0
      ? [raw.reaction]
      : [];

  return {
    schemaVersion: 2,
    id: raw.id,
    testerId: typeof raw.testerId === "string" ? raw.testerId : "Tester",
    timestampIso: typeof raw.timestampIso === "string" ? raw.timestampIso : "",
    sessionDurationSec: typeof raw.sessionDurationSec === "number" ? raw.sessionDurationSec : 0,
    firstTapMs: typeof raw.firstTapMs === "number" ? raw.firstTapMs : null,
    tapsInFirst30s: typeof raw.tapsInFirst30s === "number" ? raw.tapsInFirst30s : 0,
    totalTaps: typeof raw.totalTaps === "number" ? raw.totalTaps : 0,
    playedPast2Min: Boolean(raw.playedPast2Min),
    tapsPast2Min: typeof raw.tapsPast2Min === "number" ? raw.tapsPast2Min : 0,
    reactions,
    notes: typeof raw.notes === "string" ? raw.notes : "",
  };
}

function safeParseArray(rawJson: string | null): LegacyFeelTestObservationV1[] {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Merges v2 and legacy v1 stored Feel Test arrays non-destructively,
 * preserving order and deduplicating by record id.
 */
export function migrateFeelTestRecords(
  v2RawJson: string | null,
  v1RawJson: string | null,
): FeelTestObservationV2[] {
  const byId = new Map<string, FeelTestObservationV2>();

  for (const item of safeParseArray(v1RawJson)) {
    const norm = normalizeRecord(item);
    if (norm) byId.set(norm.id, norm);
  }
  for (const item of safeParseArray(v2RawJson)) {
    const norm = normalizeRecord(item);
    if (norm) byId.set(norm.id, norm);
  }

  return Array.from(byId.values());
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) and applies RFC 4180 CSV quoting.
 */
export function sanitizeCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = raw === null || raw === undefined ? "" : String(raw);
  const needsFormulaGuard = /^[=+\-@\t\r]/.test(str);
  const safe = needsFormulaGuard ? `'${str}` : str;
  if (safe.includes(",") || safe.includes('"') || safe.includes("\n") || safe.includes("\r")) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildFeelTestCsv(records: readonly FeelTestObservationV2[]): string {
  const headers = [
    "schema_version",
    "tester_id",
    "timestamp_iso",
    "session_duration_sec",
    "first_tap_ms",
    "taps_in_first_30s",
    "total_taps",
    "played_past_2_min",
    "taps_past_2_min",
    "reactions",
    "notes",
  ];

  const rows = records.map((r) =>
    [
      r.schemaVersion,
      r.testerId,
      r.timestampIso,
      r.sessionDurationSec,
      r.firstTapMs,
      r.tapsInFirst30s,
      r.totalTaps,
      r.playedPast2Min,
      r.tapsPast2Min,
      r.reactions.join("; "),
      r.notes,
    ]
      .map(sanitizeCsvCell)
      .join(","),
  );

  return [headers.join(","), ...rows].join("\r\n");
}
