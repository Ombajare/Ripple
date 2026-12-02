/**
 * main.ts — Application entry point.
 *
 * Coordinates subsystems:
 * • Visual render loop with additive blending, fireflies, and interference shimmers.
 * • Pointer input with drag-speed tracking, 3-finger debug toggle, and idle activity reporting.
 * • Web Audio API synthesis engine with 70 BPM magnetic grid & interference fifths.
 * • Real-time telemetry debug panel (tap-to-ring, tap-to-sound, frame time, live counts).
 * • Privacy-first local session analytics (localStorage + memory).
 * • Feel Test mode (?test=1) with hidden 2-minute timer and observer feedback form.
 * • First-run sound notice ("Tap anywhere. Sound on.") dismissed on first tap.
 * • Offline PWA service worker registration.
 * • Settings HUD for magnetic timing, motion modes, scales, and debug panel.
 */

import {
  initRenderer,
  spawnRing,
  startLoop,
  reportUserInput,
  setMotionPreference,
} from "./renderer.js";
import { attachInput } from "./input.js";
import {
  initAudio,
  playPing,
  playInterferenceReward,
  getFrequencyForX,
  setMagneticTiming,
  setScale,
  setMasterVolume,
  setAudioEcoMode,
} from "./audio.js";
import { rippleEvents } from "./logic/eventBus.js";
import { loadSettings } from "./settings.js";
import { setupHUD } from "./hud.js";
import { CONFIG } from "./config.js";
import { recordTap, downloadAnalyticsCSV, getCurrentSession } from "./analytics.js";
import {
  initDebug,
  toggleDebugPanel,
  recordTapTelemetry,
  exportMeasurementsJSON,
} from "./debug.js";
import {
  initFeelTest,
  recordFeelTestTap,
  downloadFeelTestCSV,
  showObservationForm,
} from "./feelTest.js";

function main(): void {
  const canvas = document.getElementById("canvas") as HTMLCanvasElement | null;
  if (!canvas) throw new Error("Missing #canvas element");

  // ── 1. Initialise subsystems ──────────────────────────────────────────────
  initRenderer(canvas, (rx: number, ry: number) => {
    // Automatic idle ripple audio ping (quiet)
    playPing(rx, ry, canvas.width, canvas.height, 0, CONFIG.idle.autoRippleVolumeFactor);
  });

  const settings = loadSettings();
  setScale(settings.scaleId);
  setMagneticTiming(settings.magneticTiming);
  setMotionPreference(settings.motionPreference);
  setMasterVolume(settings.muted ? 0 : settings.masterVolume);

  const badgeSoundOff = document.getElementById("badge-sound-off");
  const cleanupAudio = initAudio((isSoundOffVisible: boolean) => {
    if (badgeSoundOff) {
      badgeSoundOff.style.display = isSoundOffVisible ? "inline-flex" : "none";
    }
  });

  // Wire renderer ↔ audio strictly via typed event bus
  const unsubBorn = rippleEvents.on("ringBorn", (e) => {
    if (!e.freq) e.freq = getFrequencyForX(e.xNorm);
  });
  const unsubCrossed = rippleEvents.on("ringsCrossed", (e) => {
    if (playInterferenceReward(e.lowerFreq, e.yNorm)) {
      e.handled = true;
    }
  });
  const unsubEco = rippleEvents.on("ecoChanged", (e) => {
    setAudioEcoMode(e.isLowDetail);
  });
  initDebug();
  initFeelTest();
  registerServiceWorker();

  let hasTappedFirst = false;

  // ── 2. Wire pointer input ─────────────────────────────────────────────────
  const detachInput = attachInput(
    canvas,
    (x: number, y: number, speed: number, tapTimestampMs: number, isDrag = false) => {
      reportUserInput();

      // Dismiss first-run sound notice on the first tap
      if (!hasTappedFirst) {
        hasTappedFirst = true;
        dismissFirstRunNotice();
      }

      // Log discrete taps only in analytics & Feel Test (avoid inflating counts during drag)
      if (!isDrag) {
        recordTap();
        recordFeelTestTap();
      }

      // Trigger audio note (quantized if magnetic timing is active)
      const ping = playPing(x, y, canvas.width, canvas.height, speed, 1.0, isDrag);

      // Visual spawn is synchronous for instant feedback
      spawnRing(x, y, ping ? ping.freq : undefined);

      // Record latency telemetry for debug panel & export buffer
      recordTapTelemetry(tapTimestampMs, ping, speed, isDrag);
    },
    () => {
      reportUserInput();
    },
    () => {
      // 3-finger tap or keyboard shortcut triggers hidden debug panel
      toggleDebugPanel();
    },
  );

  // ── 3. Start render loop ──────────────────────────────────────────────────
  const stopLoop = startLoop();

  // ── 4. Wire settings HUD ──────────────────────────────────────────────────
  setupHUD();

  // ── 5. Expose Global Utilities for Console / Script Access ────────────────
  if (typeof window !== "undefined") {
    const win = window as unknown as Record<string, unknown>;
    win.toggleDebugPanel = toggleDebugPanel;
    win.downloadAnalyticsCSV = downloadAnalyticsCSV;
    win.exportMeasurementsJSON = exportMeasurementsJSON;
    win.getRippleAnalytics = getCurrentSession;
    win.downloadFeelTestCSV = downloadFeelTestCSV;
    win.showObservationForm = showObservationForm;
  }

  // ── 6. HMR Cleanup ────────────────────────────────────────────────────────
  const hot = (import.meta as unknown as Record<string, unknown>).hot as
    | { dispose: (fn: () => void) => void }
    | undefined;
  if (hot) {
    hot.dispose(() => {
      stopLoop();
      detachInput();
      unsubBorn();
      unsubCrossed();
      unsubEco();
      cleanupAudio();
    });
  }
}

function dismissFirstRunNotice(): void {
  const notice = document.getElementById("first-run-notice");
  if (notice) {
    notice.classList.add("hidden");
    window.setTimeout(() => {
      notice.remove();
    }, 500);
  }
}

function registerServiceWorker(): void {
  if (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    (window.location.protocol === "https:" || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
  ) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    });
  }
}

main();
