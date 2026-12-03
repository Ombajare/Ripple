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
 * • Kids Edition (default; `?kids=0` for the original): cartoon characters with their own
 *   instruments, surprise sounds, parent area and bedtime timer — loaded lazily (kids.ts).
 */

import {
  initRenderer,
  spawnRing,
  startLoop,
  reportUserInput,
  setMotionPreference,
  setPondColor,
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
import { createLazySubsystems } from "./lazySubsystems.js";
import { CONFIG } from "./config.js";
import { kidsStartVolume, resolveKidsMode } from "./logic/kidsMode.js";
import { loadKidsSettings } from "./kidsSettings.js";
import type { KidsController } from "./kids.js";

function main(): void {
  const canvas = document.getElementById("canvas") as HTMLCanvasElement | null;
  if (!canvas) throw new Error("Missing #canvas element");

  const kidsOn = resolveKidsMode(window.location.search, CONFIG.kids.enabledByDefault);
  document.documentElement.classList.toggle("kids", kidsOn);

  // ── 1. Initialise subsystems ──────────────────────────────────────────────
  initRenderer(canvas, (rx: number, ry: number) => {
    // Automatic idle ripple audio ping (quiet)
    playPing(rx, ry, canvas.width, canvas.height, 0, CONFIG.idle.autoRippleVolumeFactor);
  });

  // Paint the day pond straight away so kids never see a black flash while kids.js loads.
  if (kidsOn && loadKidsSettings().pond === "day") setPondColor(...CONFIG.kids.pondDayRgb);

  const settings = loadSettings();
  setScale(settings.scaleId);
  setMagneticTiming(settings.magneticTiming);
  setMotionPreference(settings.motionPreference);
  setMasterVolume(
    settings.muted
      ? 0
      : kidsOn
        ? kidsStartVolume(settings.masterVolume, CONFIG.kids.maxStartVolume)
        : settings.masterVolume,
  );

  // Kids Edition loads in the background; until it is ready, taps use the soft base note.
  let kids: KidsController | null = null;
  if (kidsOn) {
    void import("./kids.js")
      .then((mod) => {
        kids = mod.initKids(canvas);
      })
      .catch(() => {
        /* offline first load etc. — the original experience keeps working */
      });
  }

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
  const subsystems = createLazySubsystems();
  if (typeof window !== "undefined") {
    subsystems.initFromQuery(window.location.search);
  }
  registerServiceWorker();

  let hasTappedFirst = false;

  // ── 2. Wire pointer input ─────────────────────────────────────────────────
  const detachInput = attachInput(
    canvas,
    (x: number, y: number, speed: number, tapTimestampMs: number, isDrag = false) => {
      reportUserInput();

      // Dismiss first-run sound notice and load analytics lazily on first input
      if (!hasTappedFirst) {
        hasTappedFirst = true;
        dismissFirstRunNotice();
        subsystems.onFirstInput();
      }

      // Log discrete taps only in analytics & Feel Test (avoid inflating counts during drag)
      if (!isDrag) {
        subsystems.recordTap();
        subsystems.recordFeelTestTap();
      }

      // Trigger audio note (quantized if magnetic timing is active)
      const ping =
        kids?.onTap(x, y, speed, isDrag, canvas.width, canvas.height) ??
        playPing(x, y, canvas.width, canvas.height, speed, 1.0, isDrag);

      // Visual spawn is synchronous for instant feedback
      spawnRing(x, y, ping ? ping.freq : undefined);

      // Record latency telemetry for debug panel & export buffer
      subsystems.recordTapTelemetry(tapTimestampMs, ping, speed, isDrag);
    },
    () => {
      reportUserInput();
    },
    () => {
      // 3-finger tap or keyboard shortcut triggers hidden debug panel
      subsystems.toggleDebugPanel();
    },
    // Toddler palms must never open the debug panel; small hands often drag with several fingers.
    { debugGestures: !kidsOn, multiPointerDrag: kidsOn },
  );

  // ── 3. Start render loop ──────────────────────────────────────────────────
  const stopLoop = startLoop();

  // ── 4. Wire settings HUD ──────────────────────────────────────────────────
  setupHUD(() => subsystems.toggleDebugPanel());

  // ── 5. Expose Global Utilities for Console / Script Access ────────────────
  if (typeof window !== "undefined") {
    const win = window as unknown as Record<string, unknown>;
    win.toggleDebugPanel = () => subsystems.toggleDebugPanel();
    win.downloadAnalyticsCSV = () => subsystems.downloadAnalyticsCSV();
    win.exportMeasurementsJSON = () => subsystems.exportMeasurementsJSON();
    win.getRippleAnalytics = () => subsystems.getRippleAnalytics();
    win.downloadFeelTestCSV = () => subsystems.downloadFeelTestCSV();
    win.showObservationForm = () => subsystems.showObservationForm();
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
      (kids as KidsController | null)?.dispose();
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
