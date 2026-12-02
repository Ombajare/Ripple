// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createAnalyticsManager } from "../src/analytics.js";
import {
  ANALYTICS_STORAGE_KEY_V1,
  ANALYTICS_STORAGE_KEY_V2,
  buildAnalyticsCsv,
  mergeAndCapSessions,
  type SessionRecord,
} from "../src/logic/analyticsStore.js";
import type { StorageLike } from "../src/settings.js";
import { CONFIG } from "../src/config.js";

function makeFakeStorage() {
  const store = new Map<string, string>();
  const setItem = vi.fn((k: string, v: string) => {
    store.set(k, v);
  });
  const getItem = vi.fn((k: string) => store.get(k) ?? null);
  return { store, storage: { getItem, setItem } as StorageLike, getItem, setItem };
}

describe("Task F5 — throttled analytics storage, 50-session cap, multi-tab merge & visible-only clock", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("performs zero storage writes on recordTap() and flushes on throttle, visibility-hidden, and pagehide", () => {
    let now = 1000;
    const { storage, setItem } = makeFakeStorage();
    const mgr = createAnalyticsManager({
      storage,
      now: () => now,
      isHidden: () => false,
      sessionId: "tab_1",
      startTimeIso: "2026-12-02T10:00:00.000Z",
    });

    // 10 rapid taps produce 0 synchronous storage writes
    for (let i = 0; i < 10; i++) {
      now += 50;
      mgr.recordTap();
    }
    expect(setItem).not.toHaveBeenCalled();

    // Advancing past flushIntervalMs (5000ms) coalesces into 1 write
    vi.advanceTimersByTime(CONFIG.analytics.flushIntervalMs);
    expect(setItem).toHaveBeenCalledTimes(1);

    // Tap again, then hide tab -> flushes immediately
    now += 100;
    mgr.recordTap();
    expect(setItem).toHaveBeenCalledTimes(1);
    mgr.handleVisibilityChange(true);
    expect(setItem).toHaveBeenCalledTimes(2);

    // Pagehide also flushes immediately
    mgr.handlePageHide();
    expect(setItem).toHaveBeenCalledTimes(3);
  });

  it("counts only visible time toward session_length_s and reached_2_minutes (schema v2)", () => {
    let now = 0;
    const { storage } = makeFakeStorage();
    const mgr = createAnalyticsManager({
      storage,
      now: () => now,
      isHidden: () => false,
      sessionId: "tab_vis",
      startTimeIso: "2026-12-02T10:00:00.000Z",
    });

    // 40s visible
    now += 40_000;
    mgr.recordTap();
    expect(mgr.getCurrentSession().session_length_s).toBe(40);
    expect(mgr.getCurrentSession().schemaVersion).toBe(2);
    expect(mgr.getCurrentSession().session_length_metric).toBe("visible_seconds");

    // Mobile backgrounded for 300 seconds -> does NOT count!
    mgr.handleVisibilityChange(true);
    now += 300_000;
    expect(mgr.getCurrentSession().session_length_s).toBe(40);
    expect(mgr.getCurrentSession().reached_2_minutes).toBe(false);

    // Reopened -> visible clock resumes from 40s; +85s = 125s -> reached_2_minutes = true
    mgr.handleVisibilityChange(false);
    now += 85_000;
    expect(mgr.getCurrentSession().session_length_s).toBe(125);
    expect(mgr.getCurrentSession().reached_2_minutes).toBe(true);
  });

  it("merges sessions by id across two concurrent tabs without overwriting each other", () => {
    let now = 0;
    const { store, storage } = makeFakeStorage();

    const tabA = createAnalyticsManager({
      storage,
      now: () => now,
      isHidden: () => false,
      sessionId: "tab_A",
      startTimeIso: "2026-12-02T10:00:00.000Z",
    });
    const tabB = createAnalyticsManager({
      storage,
      now: () => now,
      isHidden: () => false,
      sessionId: "tab_B",
      startTimeIso: "2026-12-02T10:00:01.000Z",
    });

    now += 1000;
    tabA.recordTap();
    tabA.flush();

    now += 2000;
    tabB.recordTap();
    tabB.recordTap();
    tabB.flush();

    const saved = JSON.parse(store.get(ANALYTICS_STORAGE_KEY_V2)!) as SessionRecord[];
    expect(saved.map((s) => s.id)).toEqual(["tab_A", "tab_B"]);
    expect(saved[0]!.taps_in_first_30s).toBe(1);
    expect(saved[1]!.taps_in_first_30s).toBe(2);
  });

  it("caps history at 50 sessions dropping oldest, while preserving legacy v1 wall_clock records", () => {
    const legacyV1 = [
      {
        id: "old_v1_00",
        startTimeIso: "2026-11-30T00:00:00.000Z",
        first_tap_ms: 500,
        taps_in_first_30s: 4,
        session_length_s: 60,
        reached_2_minutes: false,
      },
    ];
    const existingV2: SessionRecord[] = Array.from({ length: 55 }, (_, i) => ({
      schemaVersion: 2,
      session_length_metric: "visible_seconds",
      id: `sess_${String(i).padStart(2, "0")}`,
      startTimeIso: `2026-12-01T00:${String(i).padStart(2, "0")}:00.000Z`,
      first_tap_ms: 100,
      taps_in_first_30s: 1,
      session_length_s: 10,
      reached_2_minutes: false,
    }));

    const current: SessionRecord = {
      schemaVersion: 2,
      session_length_metric: "visible_seconds",
      id: "sess_live",
      startTimeIso: "2026-12-02T12:00:00.000Z",
      first_tap_ms: 250,
      taps_in_first_30s: 3,
      session_length_s: 20,
      reached_2_minutes: false,
    };

    const capped = mergeAndCapSessions(
      JSON.stringify(existingV2),
      JSON.stringify(legacyV1),
      current,
      CONFIG.analytics.maxSessions,
    );

    expect(CONFIG.analytics.maxSessions).toBe(50);
    expect(capped).toHaveLength(50);
    // Oldest sessions (old_v1_00 and sess_00..sess_05) were dropped; newest 50 remain
    expect(capped[0]!.id).toBe("sess_06");
    expect(capped[capped.length - 1]!.id).toBe("sess_live");

    // When total <= 50, legacy v1 stays readable and version-stamped in CSV
    const small = mergeAndCapSessions(null, JSON.stringify(legacyV1), current, 50);
    const csv = buildAnalyticsCsv(small);
    expect(csv).toContain("1,wall_clock_seconds,old_v1_00");
    expect(csv).toContain("2,visible_seconds,sess_live");
    expect(ANALYTICS_STORAGE_KEY_V1).toBe("ripple_local_analytics_v1");
  });
});
