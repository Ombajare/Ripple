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
  setIdleConfig,
  setFireflyScale,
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
  setMasterLowpass,
  setAudioEcoMode,
} from "./audio.js";
import { rippleEvents } from "./logic/eventBus.js";
import { loadSettings } from "./settings.js";
import { setupHUD } from "./hud.js";
import { createLazySubsystems } from "./lazySubsystems.js";
import { CONFIG } from "./config.js";
import { kidsStartVolume } from "./logic/kidsMode.js";
import { getModeProfile, resolveAppMode } from "./logic/modeProfile.js";
import { loadKidsSettings } from "./kidsSettings.js";
import type { KidsController } from "./kids.js";
import type { OrchestraController } from "./orchestra.js";
import type { StudioController } from "./studio.js";

function main(): void {
  const canvas = document.getElementById("canvas") as HTMLCanvasElement | null;
  if (!canvas) throw new Error("Missing #canvas");

  const mode = resolveAppMode(window.location.search, CONFIG.kids.enabledByDefault);
  const profile = getModeProfile(mode);
  const kidsOn = profile.kids.loadKidsModule;
  document.documentElement.classList.toggle("kids", kidsOn);

  // ── 1. Initialise subsystems ──────────────────────────────────────────────
  initRenderer(canvas, (rx: number, ry: number) => {
    // Automatic idle ripple audio ping (quiet)
    playPing(rx, ry, canvas.width, canvas.height, 0, CONFIG.idle.autoRippleVolumeFactor);
  });

  setIdleConfig(
    profile.renderer.idleTimeoutMs,
    profile.renderer.autoRippleMinIntervalMs,
    profile.renderer.autoRippleMaxIntervalMs,
  );
  setFireflyScale(profile.renderer.fireflyScale);
  // Paint the day pond straight away so kids never see a black flash while kids.js loads.
  if (!kidsOn || loadKidsSettings().pond === "day") {
    setPondColor(...profile.renderer.pondRgb);
  }

  const settings = loadSettings();
  setScale(settings.scaleId);
  setMagneticTiming(settings.magneticTiming);
  setMotionPreference(settings.motionPreference);
  setMasterLowpass(profile.audio.masterLpHz);
  setMasterVolume(
    settings.muted
      ? 0
      : profile.audio.maxStartVolume !== null
        ? kidsStartVolume(settings.masterVolume, profile.audio.maxStartVolume)
        : settings.masterVolume,
  );

  // Kids Edition & Studio load lazily in the background so entry JS stays under budget.
  let kids: KidsController | null = null;
  let studio: StudioController | OrchestraController | null = null;
  if (kidsOn) {
    void import("./kids.js")
      .then((mod) => {
        kids = mod.initKids(canvas);
      })
      .catch(() => {
        /* offline first load etc. — the original experience keeps working */
      });
  } else if (mode === "studio") {
    void import("./studio.js")
      .then((mod) => {
        studio = mod.initStudio(canvas);
      })
      .catch(() => {});
  } else if (mode === "orchestra") {
    void import("./orchestra.js")
      .then((mod) => {
        studio = mod.initOrchestra(canvas);
      })
      .catch(() => {});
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
        studio?.onTap(x, y, speed, isDrag, canvas.width, canvas.height) ??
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
    profile.input,
  );

  // ── 3. Start render loop ──────────────────────────────────────────────────
  const stopLoop = startLoop();

  // ── 4. Wire settings HUD ──────────────────────────────────────────────────
  setupHUD(
    () => subsystems.toggleDebugPanel(),
    () => subsystems.onFirstInput(),
  );

  // ── 5. Expose Global Utilities for Console / Script Access ────────────────
  if (typeof window !== "undefined") {
    Object.assign(window, {
      toggleDebugPanel: () => subsystems.toggleDebugPanel(),
      downloadAnalyticsCSV: () => subsystems.downloadAnalyticsCSV(),
      exportMeasurementsJSON: () => subsystems.exportMeasurementsJSON(),
      getRippleAnalytics: () => subsystems.getRippleAnalytics(),
      downloadFeelTestCSV: () => subsystems.downloadFeelTestCSV(),
      showObservationForm: () => subsystems.showObservationForm(),
    });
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
      (studio as StudioController | null)?.dispose();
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
