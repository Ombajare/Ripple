/**
 * kids.ts — Kids Edition controller (ages 1–4). Loaded lazily so the entry bundle stays small.
 *
 * • Each tap that passes the rate limiter brings up a cartoon character that plays its own
 *   instrument (pitch still follows the tap position, so everything stays in key).
 * • Every 5–9 taps a "surprise": the character flips and a silly sound plays.
 * • Taps the limiter refuses fall back to the soft base note (handled by the caller).
 * • Idle ripples bring up a peeking character; fireflies are bigger.
 * • Parent area (press and hold) unlocks settings: pond theme and bedtime timer.
 * • Bedtime: the pond dims, volume fades, then the pond sleeps until a parent wakes it.
 */

import { CONFIG } from "./config.js";
import {
  getAudioLatencies,
  getFrequencyForX,
  getInstrumentBus,
  getMasterVolume,
  setMasterLowpass,
  setMasterVolume,
  type PingResult,
} from "./audio.js";
import { createCharacterLayer } from "./characters.js";
import { playInstrument, playSurprise } from "./instruments.js";
import { loadKidsSettings, saveKidsSettings, type KidsWorld, type PondTheme } from "./kidsSettings.js";
import { WORLD_ENVIRONMENTS } from "./logic/creatureRegistry.js";
import { velocityToVolume } from "./logic/audioMath.js";
import { rippleEvents } from "./logic/eventBus.js";
import {
  CHARACTER_INSTRUMENT,
  pickCharacter,
  pickSurprise,
  type CharacterId,
  type SurpriseId,
} from "./logic/instrumentMap.js";
import { createHoldGate } from "./logic/parentGate.js";
import { createSfxGate } from "./logic/sfxGate.js";
import { createSleepTimer, type SleepPhase } from "./logic/sleepTimer.js";
import { createSurpriseCounter } from "./logic/surprise.js";
import { isReducedMotionActive, setFireflyScale, setIdleConfig, setPondColor } from "./renderer.js";

export interface KidsController {
  /**
   * Handle a tap or drag spawn. Returns the note info when a character instrument played,
   * or null when the caller should play the soft base note instead.
   */
  onTap(
    x: number,
    y: number,
    speed: number,
    isDrag: boolean,
    width: number,
    height: number,
  ): PingResult | null;
  dispose(): void;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function applyPond(theme: PondTheme): void {
  const [r, g, b] = theme === "day" ? CONFIG.kids.pondDayRgb : ([0, 0, 0] as const);
  setPondColor(r, g, b);
  document.documentElement.style.background = `rgb(${r},${g},${b})`;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", `rgb(${r},${g},${b})`);
}

function resolveInitialWorld(saved: KidsWorld): KidsWorld {
  try {
    const p = new URLSearchParams(window.location.search).get("world");
    if (p === "sky" || p === "pond" || p === "underwater") return p;
  } catch {
    /* ignore */
  }
  return saved;
}

interface ActiveWorldController {
  setPaused(paused: boolean): void;
  notifyWaterRipple(xNorm: number, yNorm: number, nowMs: number): void;
  tryInteractAt(
    xNorm: number,
    yNorm: number,
    width: number,
    height: number,
    nowMs: number,
    isDrag: boolean,
  ): PingResult | null;
  dispose(): void;
}

export function initKids(canvas: HTMLCanvasElement): KidsController {
  const settings = loadKidsSettings();
  let activeWorldKind: KidsWorld = resolveInitialWorld(settings.world);
  let activeWorld: ActiveWorldController | null = null;
  let worldLoadSeq = 0;
  let kidsDisposed = false;

  async function switchWorld(nextWorld: KidsWorld): Promise<void> {
    const seq = ++worldLoadSeq;
    activeWorldKind = nextWorld;
    activeWorld?.dispose();
    activeWorld = null;

    if (nextWorld === "sky") {
      const [r, g, b] = WORLD_ENVIRONMENTS.sky.backdropRgb;
      setPondColor(r, g, b);
      document.documentElement.style.background = `rgb(${r},${g},${b})`;
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", `rgb(${r},${g},${b})`);
      const mod = await import("./skyWorld.js");
      if (kidsDisposed || seq !== worldLoadSeq) return;
      activeWorld = mod.createSkyWorld(canvas);
    } else if (nextWorld === "underwater") {
      const [r, g, b] = WORLD_ENVIRONMENTS.underwater.backdropRgb;
      setPondColor(r, g, b);
      document.documentElement.style.background = `rgb(${r},${g},${b})`;
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", `rgb(${r},${g},${b})`);
      const mod = await import("./underwaterWorld.js");
      if (kidsDisposed || seq !== worldLoadSeq) return;
      activeWorld = mod.createUnderwaterWorld(canvas);
    } else {
      applyPond(loadKidsSettings().pond);
      const mod = await import("./livingPond.js");
      if (kidsDisposed || seq !== worldLoadSeq) return;
      activeWorld = mod.createLivingPond(canvas);
    }
    activeWorld.setPaused(phase === "asleep");
  }

  const layer = createCharacterLayer(canvas);
  const gate = createSfxGate(3, 220);
  const surprises = createSurpriseCounter(5, 9);
  const timer = createSleepTimer(30_000);
  timer.setMinutes(settings.sleepMinutes);

  const recentCharacters: CharacterId[] = [];
  let lastSurprise: SurpriseId | null = null;

  // ── Look & feel ───────────────────────────────────────────────────────────
  applyPond(settings.pond);
  setIdleConfig(
    CONFIG.kids.idleTimeoutMs,
    CONFIG.kids.autoRippleMinIntervalMs,
    CONFIG.kids.autoRippleMaxIntervalMs,
  );
  setFireflyScale(CONFIG.kids.fireflyScale);
  setMasterLowpass(CONFIG.kids.masterLpHz);

  // ── Sleep / bedtime ───────────────────────────────────────────────────────
  const overlay = document.getElementById("sleep-overlay");
  let phase: SleepPhase = "awake";
  let volumeBeforeSleep: number | null = null;

  function setPhase(next: SleepPhase, now: number): void {
    if (next === "awake" && phase !== "awake") {
      overlay?.classList.remove("asleep");
      if (overlay) {
        overlay.style.opacity = "0";
        window.setTimeout(() => {
          if (phase === "awake") overlay.hidden = true;
        }, 1100);
      }
      if (volumeBeforeSleep !== null) setMasterVolume(volumeBeforeSleep);
      volumeBeforeSleep = null;
    }
    if (next !== "awake" && phase === "awake") {
      volumeBeforeSleep = getMasterVolume();
      if (overlay) {
        overlay.hidden = false;
        overlay.classList.toggle("still", isReducedMotionActive());
      }
    }
    if (next === "drowsy" && overlay) {
      const p = timer.drowsyProgress(now);
      overlay.style.opacity = String(0.9 * p);
      if (volumeBeforeSleep !== null) setMasterVolume(volumeBeforeSleep * (1 - 0.7 * p));
    }
    if (next === "asleep") {
      activeWorld?.setPaused(true);
      overlay?.classList.add("asleep");
      if (overlay) overlay.style.opacity = "1";
      setMasterVolume(0);
    }
    if (next === "awake") {
      activeWorld?.setPaused(false);
    }
    phase = next;
  }

  const sleepInterval = window.setInterval(() => {
    const now = performance.now();
    setPhase(timer.tick(now), now);
  }, 1000);

  // ── Parent area ───────────────────────────────────────────────────────────
  const root = document.documentElement;
  const zone = document.getElementById("parent-zone");
  const ring = document.getElementById("pz-progress") as SVGCircleElement | null;
  const settingsBtn = document.getElementById("btn-settings");
  const popover = document.getElementById("settings-popover");
  const holdGate = createHoldGate(3_000);
  const RING_LEN = 2 * Math.PI * 19;
  let holdRaf = 0;
  let parentTimer: number | null = null;

  function paintRing(p: number): void {
    ring?.setAttribute("stroke-dashoffset", String(RING_LEN * (1 - p)));
  }

  function closeParent(): void {
    if (parentTimer !== null) {
      window.clearTimeout(parentTimer);
      parentTimer = null;
    }
    if (popover && !popover.hidden) settingsBtn?.click();
    root.classList.remove("parent-open");
  }

  function openParent(): void {
    root.classList.add("parent-open");
    if (popover?.hidden) settingsBtn?.click();
    if (parentTimer !== null) window.clearTimeout(parentTimer);
    parentTimer = window.setTimeout(closeParent, 120_000);
  }

  function onUnlocked(): void {
    const now = performance.now();
    if (phase !== "awake") {
      timer.wake(now);
      setPhase("awake", now);
      return;
    }
    openParent();
  }

  function holdLoop(): void {
    holdRaf = 0;
    if (!holdGate.isHolding()) return;
    const now = performance.now();
    paintRing(holdGate.progress(now));
    if (holdGate.update(now)) {
      holdGate.release();
      paintRing(0);
      onUnlocked();
      return;
    }
    holdRaf = requestAnimationFrame(holdLoop);
  }

  const pressZone = (): void => {
    holdGate.press(performance.now());
    if (!holdRaf) holdRaf = requestAnimationFrame(holdLoop);
  };
  const releaseZone = (): void => {
    holdGate.release();
    paintRing(0);
  };

  const onZoneKeyDown = (e: KeyboardEvent): void => {
    if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
      e.preventDefault();
      pressZone();
    }
  };
  const onZoneKeyUp = (e: KeyboardEvent): void => {
    if (e.key === "Enter" || e.key === " ") releaseZone();
  };

  zone?.addEventListener("pointerdown", pressZone);
  zone?.addEventListener("pointerup", releaseZone);
  zone?.addEventListener("pointercancel", releaseZone);
  zone?.addEventListener("pointerleave", releaseZone);
  zone?.addEventListener("keydown", onZoneKeyDown);
  zone?.addEventListener("keyup", onZoneKeyUp);
  zone?.addEventListener("blur", releaseZone);
  zone?.addEventListener("contextmenu", (e) => e.preventDefault());

  // Settings popover closed by any route → lock the parent area again.
  const popoverObserver =
    popover && typeof MutationObserver !== "undefined"
      ? new MutationObserver(() => {
          if (popover.hidden) root.classList.remove("parent-open");
        })
      : null;
  if (popover) popoverObserver?.observe(popover, { attributes: true, attributeFilter: ["hidden"] });

  // ── Kids settings in the popover ──────────────────────────────────────────
  const hud = document.getElementById("hud");
  function syncKidsChoices(): void {
    const s = loadKidsSettings();
    hud?.querySelectorAll<HTMLButtonElement>("[data-world]").forEach((btn) => {
      const on = btn.dataset.world === activeWorldKind;
      btn.classList.toggle("selected", on);
      btn.setAttribute("aria-pressed", String(on));
    });
    hud?.querySelectorAll<HTMLButtonElement>("[data-pond]").forEach((btn) => {
      const on = btn.dataset.pond === s.pond;
      btn.classList.toggle("selected", on);
      btn.setAttribute("aria-pressed", String(on));
    });
    hud?.querySelectorAll<HTMLButtonElement>("[data-sleep]").forEach((btn) => {
      const on = Number(btn.dataset.sleep) === s.sleepMinutes;
      btn.classList.toggle("selected", on);
      btn.setAttribute("aria-pressed", String(on));
    });
  }
  hud?.querySelectorAll<HTMLButtonElement>("[data-world]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const w = btn.dataset.world;
      const world: KidsWorld = w === "sky" || w === "underwater" ? w : "pond";
      saveKidsSettings({ world });
      void switchWorld(world);
      syncKidsChoices();
    });
  });
  hud?.querySelectorAll<HTMLButtonElement>("[data-pond]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pond = btn.dataset.pond === "night" ? "night" : "day";
      saveKidsSettings({ pond });
      if (activeWorldKind === "pond") applyPond(pond);
      syncKidsChoices();
    });
  });
  hud?.querySelectorAll<HTMLButtonElement>("[data-sleep]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const minutes = Number(btn.dataset.sleep);
      const saved = saveKidsSettings({ sleepMinutes: minutes });
      timer.setMinutes(saved.sleepMinutes);
      if (saved.sleepMinutes > 0) {
        rippleEvents.emit("track", {
          name: "bedtime_timer_started",
          props: { duration_minutes: saved.sleepMinutes },
        });
      }
      syncKidsChoices();
    });
  });
  syncKidsChoices();
  void switchWorld(activeWorldKind);

  // ── Idle peeks ────────────────────────────────────────────────────────────
  const unsubBorn = rippleEvents.on("ringBorn", (e) => {
    if (!e.isQuiet || phase !== "awake") return;
    layer.spawn(nextCharacter(), e.x, e.y, "peek");
  });

  function nextCharacter(): CharacterId {
    const kind = pickCharacter(Math.random, recentCharacters);
    recentCharacters.push(kind);
    if (recentCharacters.length > 2) recentCharacters.shift();
    return kind;
  }

  // ── Taps ──────────────────────────────────────────────────────────────────
  function onTap(
    x: number,
    y: number,
    speed: number,
    isDrag: boolean,
    width: number,
    height: number,
  ): PingResult | null {
    const now = performance.now();
    timer.start(now);
    if (phase === "asleep") return null;
    if (!gate.tryAcquire(now)) return null;

    const xN = clamp01(width > 0 ? x / width : 0.5);
    const yN = clamp01(height > 0 ? y / height : 0.5);

    // Check if the child tapped a living creature in the active world directly
    const creaturePing = activeWorld?.tryInteractAt(xN, yN, width, height, now, isDrag) ?? null;
    if (creaturePing) {
      return creaturePing;
    }

    const bus = getInstrumentBus();
    if (!bus) return null;

    activeWorld?.notifyWaterRipple(xN, yN, now);
    const freq = getFrequencyForX(xN);
    const reverbWet = lerp(CONFIG.audio.reverbWetTop, CONFIG.audio.reverbWetBottom, yN) * 0.7;
    const volume = velocityToVolume(
      speed,
      isDrag,
      CONFIG.audio.volumeMin,
      CONFIG.audio.volumeDefault,
      CONFIG.audio.volumeMax,
      CONFIG.audio.dragSpeedFloor,
      CONFIG.audio.dragSpeedCeiling,
    );

    const kind = nextCharacter();
    const surprise = !isDrag && surprises.onTap();
    if (surprise) {
      const id = pickSurprise(Math.random, lastSurprise);
      if (!playSurprise(bus, id, freq, volume, reverbWet)) return null;
      lastSurprise = id;
      layer.spawn(kind, x, y, "surprise");
    } else {
      if (playInstrument(bus, CHARACTER_INSTRUMENT[kind], freq, volume, reverbWet) === null) {
        return null;
      }
      layer.spawn(kind, x, y, "pop");
    }

    const { baseLatencyMs, outputLatencyMs } = getAudioLatencies();
    const delayMs = Math.max(0, bus.startTime - bus.ctx.currentTime) * 1000;
    return {
      freq,
      scheduledTime: bus.startTime,
      schedulingDelayMs: Math.round(delayMs * 10) / 10,
      baseLatencyMs,
      outputLatencyMs,
    };
  }

  return {
    onTap,
    dispose(): void {
      window.clearInterval(sleepInterval);
      if (holdRaf) cancelAnimationFrame(holdRaf);
      if (parentTimer !== null) window.clearTimeout(parentTimer);
      popoverObserver?.disconnect();
      zone?.removeEventListener("pointerdown", pressZone);
      zone?.removeEventListener("pointerup", releaseZone);
      zone?.removeEventListener("pointercancel", releaseZone);
      zone?.removeEventListener("pointerleave", releaseZone);
      zone?.removeEventListener("keydown", onZoneKeyDown);
      zone?.removeEventListener("keyup", onZoneKeyUp);
      zone?.removeEventListener("blur", releaseZone);
      unsubBorn();
      kidsDisposed = true;
      activeWorld?.dispose();
      activeWorld = null;
      layer.dispose();
    },
  };
}
