/**
 * livingPond.ts — Living Pond World coordinator for Kids Edition.
 *
 * Integrates the Phase 7 Creature Engine (`creatureRegistry`, `creatureState`,
 * `creatureInteraction`, `creatureAudio`, `creatureRenderer`) with `pondEnvironment`
 * on a dedicated transparent overlay canvas (`#living-pond`, z-index: 1) so the
 * existing pond trail-fade, tap-pop characters (`#characters`, z-index: 2), and
 * Studio Mode remain untouched.
 */

import { CONFIG } from "./config.js";
import { getAudioLatencies, getFrequencyForX, type PingResult } from "./audio.js";
import { createCreatureAudioAdapter } from "./creatureAudio.js";
import { createWorldLayerRenderer } from "./creatureRenderer.js";
import { getEffectiveDpr } from "./logic/coordinates.js";
import { hitTestCreatures, interactWithCreature } from "./logic/creatureInteraction.js";
import { CREATURE_DEFINITIONS } from "./logic/creatureRegistry.js";
import { createWorldPopulationManager } from "./logic/creatureState.js";
import type { CreatureDefinition } from "./logic/creatureTypes.js";
import { createPondEnvironment } from "./logic/pondEnvironment.js";
import { getPerformanceState, isReducedMotionActive, spawnRing } from "./renderer.js";

export function createLivingPond(mainCanvas: HTMLCanvasElement, rng: () => number = Math.random) {
  const layer = document.createElement("canvas");
  layer.id = "living-pond";
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText =
    "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;";
  mainCanvas.after(layer);
  const ctx = layer.getContext("2d");

  const defMap = new Map<string, CreatureDefinition>();
  for (const d of CREATURE_DEFINITIONS) {
    if (d.environment === "pond") defMap.set(d.id, d);
  }

  const population = createWorldPopulationManager("pond", CREATURE_DEFINITIONS, rng);
  const env = createPondEnvironment(rng);
  const renderer = createWorldLayerRenderer();
  const audioAdapter = createCreatureAudioAdapter({
    respectKidsCeiling: true,
    maxConcurrent: 6,
  });

  renderer.preloadAssets(CREATURE_DEFINITIONS);
  population.initStartup(performance.now());

  let rafId = 0;
  let lastFrameMs = 0;
  let paused = false;
  let disposed = false;
  let lastAmbientBubbleMs = 0;
  let preloadedAudio = false;
  const pondDefs = Array.from(defMap.values());

  function syncSize(): void {
    const dpr = getEffectiveDpr(
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
      getPerformanceState().isLowDetail,
      CONFIG.renderer.maxDpr,
      CONFIG.performance.ecoMaxDpr,
      CONFIG.renderer.dprCapEnabled,
    );
    const w = Math.max(1, Math.floor((layer.clientWidth || mainCanvas.clientWidth || 800) * dpr));
    const h = Math.max(1, Math.floor((layer.clientHeight || mainCanvas.clientHeight || 600) * dpr));
    if (layer.width !== w || layer.height !== h) {
      layer.width = w;
      layer.height = h;
    }
  }

  function drawEnvironment(c: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    const short = Math.min(w, h);
    // Lily pads & water-lily flowers
    for (const pad of env.lilyPads) {
      const cx = pad.xNorm * w;
      const cy = pad.yNorm * h;
      const bob = 1 + pad.bobEnergy * 0.08 * Math.sin(now * 0.015);
      const r = short * pad.radiusFactor * bob;

      c.save();
      c.translate(cx, cy);
      c.rotate(pad.rotation);
      c.fillStyle = "rgba(34, 139, 84, 0.72)";
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, r, 0.25, Math.PI * 2 - 0.25);
      c.closePath();
      c.fill();

      if (pad.hasFlower) {
        const petals = 6;
        const fr = r * (0.28 + pad.flowerBloom * 0.12);
        c.fillStyle = pad.flowerBloom > 0.1 ? "rgba(251, 182, 206, 0.92)" : "rgba(244, 143, 177, 0.8)";
        for (let p = 0; p < petals; p++) {
          const a = (Math.PI * 2 * p) / petals + pad.flowerBloom * 0.2;
          c.beginPath();
          c.ellipse(Math.cos(a) * fr * 0.55, Math.sin(a) * fr * 0.55, fr * 0.45, fr * 0.22, a, 0, Math.PI * 2);
          c.fill();
        }
        c.fillStyle = "#fde047";
        c.beginPath();
        c.arc(0, 0, fr * 0.22, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }

    // Floating leaves
    for (const leaf of env.leaves) {
      c.save();
      c.translate(leaf.xNorm * w, leaf.yNorm * h);
      c.rotate(leaf.angle);
      c.fillStyle = "rgba(110, 175, 92, 0.65)";
      c.beginPath();
      c.ellipse(0, 0, short * leaf.sizeFactor, short * leaf.sizeFactor * 0.48, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    // Water bubbles
    for (const b of env.bubbles) {
      if (!b.alive || b.alpha <= 0.01) continue;
      c.save();
      c.globalAlpha = b.alpha;
      c.strokeStyle = "rgba(186, 230, 253, 0.9)";
      c.lineWidth = 1.2;
      c.beginPath();
      c.arc(b.xNorm * w, b.yNorm * h, b.radiusPx, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
  }

  function frame(now: number): void {
    rafId = 0;
    if (disposed || paused || (typeof document !== "undefined" && document.hidden)) return;
    syncSize();
    if (!ctx) return;

    const dtS = lastFrameMs > 0 ? Math.min(0.05, (now - lastFrameMs) / 1000) : 0.016;
    lastFrameMs = now;

    const eco = getPerformanceState().isLowDetail;
    const reduced = isReducedMotionActive();
    population.setEcoMode(eco);
    population.step(now, dtS);
    env.step(dtS, reduced);

    // Subtle creature-to-environment interactions
    const alive = population.getAliveInstances();
    for (const inst of alive) {
      if (inst.defId === "pond_butterfly") {
        env.notifyButterflyNear(inst.xNorm, inst.yNorm);
      } else if (inst.state === "move" && (inst.defId === "pond_fish" || inst.defId === "pond_duck")) {
        if (now - lastAmbientBubbleMs > 900) {
          lastAmbientBubbleMs = now;
          env.spawnBubble(inst.xNorm, inst.yNorm, 1, eco, reduced);
        }
      }
    }

    ctx.clearRect(0, 0, layer.width, layer.height);
    drawEnvironment(ctx, layer.width, layer.height, now);
    renderer.renderCreatures(ctx, alive, defMap, layer.width, layer.height, now, reduced, eco);

    rafId = requestAnimationFrame(frame);
  }

  function startLoop(): void {
    if (rafId || disposed || paused || (typeof document !== "undefined" && document.hidden)) return;
    lastFrameMs = performance.now();
    rafId = requestAnimationFrame(frame);
  }

  const onVisibility = () => {
    if (typeof document !== "undefined" && document.hidden) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    } else {
      startLoop();
    }
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
  }
  startLoop();

  return {
    population,
    env,

    setPaused(nextPaused: boolean): void {
      paused = nextPaused;
      if (paused && rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      } else if (!paused) {
        startLoop();
      }
    },

    notifyWaterRipple(xNorm: number, yNorm: number, nowMs: number): void {
      if (!preloadedAudio) {
        preloadedAudio = true;
        audioAdapter.preload(pondDefs);
      }
      env.reactToDisturbance(xNorm, yNorm, 0.7);
      const eco = getPerformanceState().isLowDetail;
      env.spawnBubble(xNorm, yNorm, 2, eco, isReducedMotionActive());
      // Let nearby curious/playful creatures occasionally glance at the splash
      const alive = population.getAliveInstances();
      for (const inst of alive) {
        const dist = Math.hypot(inst.xNorm - xNorm, inst.yNorm - yNorm);
        if (dist < 0.25 && inst.state === "idle" && nowMs - inst.stateEnteredAtMs > 800) {
          inst.facing = xNorm >= inst.xNorm ? 1 : -1;
        }
      }
    },

    tryInteractAt(
      xNorm: number,
      yNorm: number,
      width: number,
      height: number,
      nowMs: number,
      isDrag: boolean,
    ): PingResult | null {
      if (isDrag) return null;
      if (!preloadedAudio) {
        preloadedAudio = true;
        audioAdapter.preload(pondDefs);
      }
      const alive = population.getAliveInstances();
      const hit = hitTestCreatures(alive, defMap, xNorm, yNorm, width, height);
      if (!hit) return null;

      const res = interactWithCreature(alive, defMap, hit.instanceId, nowMs, rng);
      if (!res.handled || !res.targetDef) return null;

      const eco = getPerformanceState().isLowDetail;
      const reduced = isReducedMotionActive();
      env.reactToDisturbance(hit.xNorm, hit.yNorm, 1.0);
      env.spawnBubble(hit.xNorm, hit.yNorm, 3, eco, reduced);

      const freq = getFrequencyForX(xNorm);
      spawnRing(hit.xNorm * width, hit.yNorm * height, freq, true);

      if (res.mischievous) {
        audioAdapter.playVariation(res.targetDef, xNorm, yNorm, nowMs, rng);
      } else {
        audioAdapter.playPrimary(res.targetDef, xNorm, yNorm, nowMs);
      }

      const { baseLatencyMs, outputLatencyMs } = getAudioLatencies();
      return {
        freq,
        scheduledTime: 0,
        schedulingDelayMs: 0,
        baseLatencyMs,
        outputLatencyMs,
      };
    },

    dispose(): void {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
      audioAdapter.dispose();
      renderer.dispose();
      layer.remove();
    },
  };
}
