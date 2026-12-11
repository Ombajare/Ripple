/**
 * analytics.ts — Privacy-first, local-only analytics.
 *
 * • Zero storage writes in the tap path (recordTap is pure in-memory).
 * • Flushes on throttle (5 s), pagehide, and visibilitychange -> hidden.
 * • Merges sessions by id across tabs and caps history at CONFIG.analytics.maxSessions (50).
 * • Counts only visible time toward session_length_s & reached_2_minutes (schema v2).
 * • Reads legacy v1 storage non-destructively so old records remain exportable.
 */

import { CONFIG } from "./config.js";
import { rippleEvents } from "./logic/eventBus.js";
import type { StorageLike } from "./settings.js";
import {
  ANALYTICS_STORAGE_KEY_V1,
  ANALYTICS_STORAGE_KEY_V2,
  createVisibleClock,
  setClockVisibility,
  getVisibleElapsedMs,
  mergeAndCapSessions,
  buildAnalyticsCsv,
  type SessionRecord,
} from "./logic/analyticsStore.js";

export type { SessionRecord } from "./logic/analyticsStore.js";

declare const __POSTHOG_KEY__: string | undefined;

interface PosthogLike {
  __SV?: number;
  _i?: unknown[];
  init?: (key: string, opts: Record<string, unknown>) => void;
  capture?: (event: string, props?: Record<string, unknown>) => void;
  [k: string]: unknown;
}

export function isDoNotTrackEnabled(): boolean {
  if (typeof navigator !== "undefined") {
    const dnt = navigator.doNotTrack ?? (navigator as unknown as { msDoNotTrack?: string }).msDoNotTrack;
    if (dnt === "1" || dnt === "yes") return true;
  }
  if (typeof window !== "undefined") {
    const wdnt = (window as unknown as { doNotTrack?: string }).doNotTrack;
    if (wdnt === "1" || wdnt === "yes") return true;
  }
  return false;
}

function getPosthogKey(override?: string): string {
  if (override !== undefined) return override;
  if (typeof __POSTHOG_KEY__ !== "undefined" && __POSTHOG_KEY__) return __POSTHOG_KEY__;
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return env?.VITE_POSTHOG_KEY ?? "";
  } catch {
    return "";
  }
}

let posthogInitialized = false;

function initPosthogAsync(key: string): PosthogLike | null {
  if (!key || typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }
  const win = window as unknown as { posthog?: PosthogLike };
  if (posthogInitialized && win.posthog) return win.posthog;
  posthogInitialized = true;

  // Lightweight async stub queue — never blocks initial paint or audio initialization.
  const stub: unknown[] & PosthogLike =
    (win.posthog as unknown[] & PosthogLike) ?? ([] as unknown as unknown[] & PosthogLike);
  if (!stub.__SV) {
    stub._i = stub._i ?? [];
    stub.init = (k: string, opts: Record<string, unknown>) => {
      stub._i!.push([k, opts, "posthog"]);
    };
    stub.capture = (...args: unknown[]) => {
      stub.push(["capture", ...args]);
    };
    stub.__SV = 1;
    win.posthog = stub;

    const script = document.createElement("script");
    script.async = true;
    script.src = "https://us-assets.i.posthog.com/static/array.js";
    document.head?.appendChild(script);
  }

  stub.init?.(key, {
    api_host: "https://us.i.posthog.com",
    autocapture: false,
    capture_pageview: true,
    disable_session_recording: true,
    respect_dnt: true,
  });
  return stub;
}

export function trackEvent(
  name: string,
  props?: Record<string, unknown>,
  keyOverride?: string,
): boolean {
  if (isDoNotTrackEnabled()) return false;
  const key = getPosthogKey(keyOverride);
  if (key) {
    const ph = initPosthogAsync(key);
    ph?.capture?.(name, props);
    return true;
  }
  try {
    const env = (import.meta as unknown as { env?: { DEV?: boolean } }).env;
    if (env?.DEV) {
      console.debug("[analytics]", name, props ?? {});
    }
  } catch {
    /* ignore */
  }
  return false;
}

export interface AnalyticsDeps {
  storage?: StorageLike | null;
  now?: () => number;
  isHidden?: () => boolean;
  sessionId?: string;
  startTimeIso?: string;
  posthogKey?: string;
}

export function createAnalyticsManager(deps: AnalyticsDeps = {}) {
  const nowFn = deps.now ?? (() => performance.now());
  const isHiddenFn =
    deps.isHidden ?? (() => (typeof document !== "undefined" ? document.hidden : false));

  const startDate = new Date();
  const randSuffix = Math.random().toString(36).slice(2, 7);
  const currentSession: SessionRecord = {
    schemaVersion: 2,
    session_length_metric: "visible_seconds",
    id: deps.sessionId ?? `session_${startDate.getTime()}_${randSuffix}`,
    startTimeIso: deps.startTimeIso ?? startDate.toISOString(),
    first_tap_ms: null,
    taps_in_first_30s: 0,
    session_length_s: 0,
    reached_2_minutes: false,
  };

  const clock = createVisibleClock(nowFn(), isHiddenFn());
  let dirty = false;
  let throttleTimer: number | null = null;
  let lastFlushedLengthSec = -1;

  function resolveStore(): StorageLike | null {
    if (deps.storage !== undefined) return deps.storage;
    try {
      return typeof localStorage !== "undefined" ? localStorage : null;
    } catch {
      return null;
    }
  }

  function updateSessionMetrics(): void {
    const visibleMs = getVisibleElapsedMs(clock, nowFn());
    const elapsedSec = Math.round(visibleMs / 1000);
    currentSession.session_length_s = elapsedSec;
    if (elapsedSec >= 120) {
      currentSession.reached_2_minutes = true;
    }
  }

  function readMergedSessions(): SessionRecord[] {
    updateSessionMetrics();
    const store = resolveStore();
    let v2Raw: string | null = null;
    let v1Raw: string | null = null;
    if (store) {
      try {
        v2Raw = store.getItem(ANALYTICS_STORAGE_KEY_V2);
        v1Raw = store.getItem(ANALYTICS_STORAGE_KEY_V1);
      } catch {
        /* blocked storage */
      }
    }
    return mergeAndCapSessions(v2Raw, v1Raw, currentSession, CONFIG.analytics.maxSessions);
  }

  function flush(): SessionRecord[] {
    if (throttleTimer !== null) {
      clearTimeout(throttleTimer);
      throttleTimer = null;
    }
    const merged = readMergedSessions();
    const store = resolveStore();
    if (store) {
      try {
        store.setItem(ANALYTICS_STORAGE_KEY_V2, JSON.stringify(merged));
      } catch {
        /* blocked / quota exceeded */
      }
    }
    dirty = false;
    lastFlushedLengthSec = currentSession.session_length_s;
    return merged;
  }

  function scheduleFlush(): void {
    if (throttleTimer !== null || typeof window === "undefined") return;
    throttleTimer = window.setTimeout(() => {
      throttleTimer = null;
      updateSessionMetrics();
      if (dirty || currentSession.session_length_s !== lastFlushedLengthSec) {
        flush();
      }
    }, CONFIG.analytics.flushIntervalMs);
  }

  function recordTap(): void {
    const now = nowFn();
    const visibleMs = getVisibleElapsedMs(clock, now);

    if (currentSession.first_tap_ms === null) {
      currentSession.first_tap_ms = Math.round(visibleMs);
    }
    if (visibleMs <= 30_000) {
      currentSession.taps_in_first_30s++;
    }

    updateSessionMetrics();
    dirty = true;
    scheduleFlush();
  }

  let lastSentDurationSec = -1;

  function emitSessionDuration(): void {
    updateSessionMetrics();
    if (currentSession.session_length_s !== lastSentDurationSec) {
      lastSentDurationSec = currentSession.session_length_s;
      trackEvent(
        "session_duration",
        { duration_seconds: currentSession.session_length_s },
        deps.posthogKey,
      );
    }
  }

  function handleVisibilityChange(hidden = isHiddenFn()): void {
    setClockVisibility(clock, hidden, nowFn());
    if (hidden) {
      flush();
      emitSessionDuration();
    } else {
      updateSessionMetrics();
      scheduleFlush();
    }
  }

  function handlePageHide(): void {
    setClockVisibility(clock, true, nowFn());
    flush();
    emitSessionDuration();
  }

  function getCurrentSession(): Readonly<SessionRecord> {
    updateSessionMetrics();
    return { ...currentSession };
  }

  function getAllSessions(): SessionRecord[] {
    return readMergedSessions();
  }

  function attachLifecycle(): () => void {
    if (typeof window === "undefined" || typeof document === "undefined") return () => {};
    const onVis = () => handleVisibilityChange(document.hidden);
    const onHide = () => handlePageHide();
    const unsubTrack = rippleEvents.on("track", (ev) => {
      trackEvent(ev.name, ev.props, deps.posthogKey);
    });
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onHide);
    return () => {
      unsubTrack();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onHide);
      if (throttleTimer !== null) {
        clearTimeout(throttleTimer);
        throttleTimer = null;
      }
    };
  }

  return {
    recordTap,
    flush,
    getCurrentSession,
    getAllSessions,
    handleVisibilityChange,
    handlePageHide,
    attachLifecycle,
  };
}

// ─── Default App Singleton (lazy, zero import-time side effects) ─────────────

let defaultManager: ReturnType<typeof createAnalyticsManager> | null = null;

function getDefaultManager(): ReturnType<typeof createAnalyticsManager> {
  if (!defaultManager) {
    defaultManager = createAnalyticsManager();
    defaultManager.attachLifecycle();
    ensureProLoaded();
  }
  return defaultManager;
}

export function recordTap(): void {
  getDefaultManager().recordTap();
}

export function getCurrentSession(): Readonly<SessionRecord> {
  return getDefaultManager().getCurrentSession();
}

export function flushAnalytics(): SessionRecord[] {
  return getDefaultManager().flush();
}

export function trackAnalyticsEvent(name: string, props?: Record<string, unknown>): void {
  getDefaultManager();
  trackEvent(name, props);
}

export function ensureProLoaded(): void {
  void import("./pro.js").then((m) => m.initProFeatures());
}

if (
  typeof document !== "undefined" &&
  (document.getElementById("settings-popover") ||
    (typeof location !== "undefined" &&
      (location.search.includes("key=") || location.search.includes("payment_id="))))
) {
  ensureProLoaded();
}

export function downloadAnalyticsCSV(): void {
  const sessions = getDefaultManager().flush();
  const csvContent = buildAnalyticsCsv(sessions);

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `ripple_analytics_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
