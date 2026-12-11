import type { PingResult } from "./audio.js";
import { rippleEvents } from "./logic/eventBus.js";

type DebugMod = typeof import("./debug.js");
type FeelTestMod = typeof import("./feelTest.js");
type AnalyticsMod = typeof import("./analytics.js");

export interface LazySubsystemLoaders {
  loadDebug?: () => Promise<DebugMod>;
  loadFeelTest?: () => Promise<FeelTestMod>;
  loadAnalytics?: () => Promise<AnalyticsMod>;
}

export function hasDebugFlag(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.has("debug") && params.get("debug") !== "0";
}

export function hasFeelTestFlag(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.has("test") && params.get("test") !== "0";
}

export function createLazySubsystems(loaders: LazySubsystemLoaders = {}) {
  const loadDebug = loaders.loadDebug ?? (() => import("./debug.js"));
  const loadFeelTest = loaders.loadFeelTest ?? (() => import("./feelTest.js"));
  const loadAnalytics = loaders.loadAnalytics ?? (() => import("./analytics.js"));

  let debugMod: DebugMod | null = null;
  let debugPromise: Promise<DebugMod> | null = null;
  const debugTapQueue: Array<{
    tapTimestampMs: number;
    ping: PingResult | null;
    speed: number;
    isDrag: boolean;
  }> = [];
  let pendingDebugToggle = false;

  let feelTestMod: FeelTestMod | null = null;
  let feelTestPromise: Promise<FeelTestMod> | null = null;
  let feelTestEnabled = false;
  let feelTestTapQueue = 0;

  let analyticsMod: AnalyticsMod | null = null;
  let analyticsPromise: Promise<AnalyticsMod> | null = null;
  let analyticsTapQueue = 0;

  function ensureDebug(): Promise<DebugMod> {
    if (debugMod) return Promise.resolve(debugMod);
    if (!debugPromise) {
      debugPromise = loadDebug().then((mod) => {
        debugMod = mod;
        mod.initDebug();
        while (debugTapQueue.length > 0) {
          const ev = debugTapQueue.shift()!;
          mod.recordTapTelemetry(ev.tapTimestampMs, ev.ping, ev.speed, ev.isDrag);
        }
        if (pendingDebugToggle) {
          pendingDebugToggle = false;
          mod.toggleDebugPanel();
        }
        return mod;
      });
    }
    return debugPromise;
  }

  function ensureFeelTest(): Promise<FeelTestMod> {
    if (feelTestMod) return Promise.resolve(feelTestMod);
    if (!feelTestPromise) {
      feelTestPromise = loadFeelTest().then((mod) => {
        feelTestMod = mod;
        mod.initFeelTest();
        while (feelTestTapQueue > 0) {
          feelTestTapQueue--;
          mod.recordFeelTestTap();
        }
        return mod;
      });
    }
    return feelTestPromise;
  }

  function ensureAnalytics(): Promise<AnalyticsMod> {
    if (analyticsMod) return Promise.resolve(analyticsMod);
    if (!analyticsPromise) {
      analyticsPromise = loadAnalytics().then((mod) => {
        analyticsMod = mod;
        while (analyticsTapQueue > 0) {
          analyticsTapQueue--;
          mod.recordTap();
        }
        return mod;
      });
    }
    return analyticsPromise;
  }

  rippleEvents.on("track", (ev) => {
    void ensureAnalytics().then((m) => m.trackAnalyticsEvent(ev.name, ev.props));
  });

  return {
    initFromQuery(search: string): void {
      if (hasDebugFlag(search)) {
        void ensureDebug();
      }
      if (hasFeelTestFlag(search)) {
        feelTestEnabled = true;
        void ensureFeelTest();
      }
      if (search.includes("key=") || search.includes("payment_id=")) {
        void ensureAnalytics();
      }
    },

    onFirstInput(): void {
      void ensureAnalytics();
    },

    recordTap(): void {
      if (analyticsMod) {
        analyticsMod.recordTap();
      } else {
        analyticsTapQueue++;
        void ensureAnalytics();
      }
    },

    recordFeelTestTap(): void {
      if (!feelTestEnabled) return;
      if (feelTestMod) {
        feelTestMod.recordFeelTestTap();
      } else {
        feelTestTapQueue++;
        void ensureFeelTest();
      }
    },

    recordTapTelemetry(
      tapTimestampMs: number,
      ping: PingResult | null,
      speed: number,
      isDrag: boolean,
    ): void {
      if (debugMod) {
        debugMod.recordTapTelemetry(tapTimestampMs, ping, speed, isDrag);
      } else if (debugPromise) {
        debugTapQueue.push({ tapTimestampMs, ping, speed, isDrag });
      }
    },

    toggleDebugPanel(): void {
      if (debugMod) {
        debugMod.toggleDebugPanel();
      } else {
        pendingDebugToggle = !pendingDebugToggle;
        void ensureDebug();
      }
    },

    async downloadAnalyticsCSV(): Promise<void> {
      const mod = await ensureAnalytics();
      mod.downloadAnalyticsCSV();
    },

    async getRippleAnalytics() {
      const mod = await ensureAnalytics();
      return mod.getCurrentSession();
    },

    async exportMeasurementsJSON(): Promise<void> {
      const mod = await ensureDebug();
      mod.exportMeasurementsJSON();
    },

    async downloadFeelTestCSV(): Promise<void> {
      const mod = await ensureFeelTest();
      mod.downloadFeelTestCSV();
    },

    async showObservationForm(): Promise<void> {
      const mod = await ensureFeelTest();
      mod.showObservationForm();
    },

    whenReady(): Promise<void> {
      return Promise.all([
        debugPromise ?? Promise.resolve(),
        feelTestPromise ?? Promise.resolve(),
        analyticsPromise ?? Promise.resolve(),
      ]).then(() => undefined);
    },
  };
}
