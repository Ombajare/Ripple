/**
 * skyWorld.ts — Lazy-loaded Sky World coordinator for Ripple Kids.
 *
 * Renders an illustrated 2D sky (warm sunlight, drifting clouds, perching branches
 * with blossoms, and wind-blown motes) with Bird, Owl, Parrot, and Butterfly
 * using the shared Phase 7 Creature Engine and CreatureAudioAdapter.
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
import { createSkyEnvironment } from "./logic/skyEnvironment.js";
import { getPerformanceState, isReducedMotionActive, spawnRing } from "./renderer.js";

export function createSkyWorld(mainCanvas: HTMLCanvasElement, rng: () => number = Math.random) {
  const layer = document.createElement("canvas");
  layer.id = "sky-world";
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText =
    "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;";
  mainCanvas.after(layer);
  const ctx = layer.getContext("2d");

  const defMap = new Map<string, CreatureDefinition>();
  const skyDefs: CreatureDefinition[] = [];
  for (const d of CREATURE_DEFINITIONS) {
    if (d.environment === "sky") {
      defMap.set(d.id, d);
      skyDefs.push(d);
    }
  }

  const population = createWorldPopulationManager("sky", CREATURE_DEFINITIONS, rng);
  const env = createSkyEnvironment(rng);
  const renderer = createWorldLayerRenderer();
  const audioAdapter = createCreatureAudioAdapter({
    respectKidsCeiling: true,
    maxConcurrent: 6,
  });

  renderer.preloadAssets(skyDefs);
  population.initStartup(performance.now());

  let rafId = 0;
  let lastFrameMs = 0;
  let paused = false;
  let disposed = false;
  let preloadedAudio = false;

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

  function drawSkyAtmosphere(
    c: CanvasRenderingContext2D,
    w: number,
    h: number,
    now: number,
    eco: boolean,
  ): void {
    const short = Math.min(w, h);

    // Warm sunlight glow
    const sunX = w * 0.18;
    const sunY = h * 0.16;
    const sunR = short * 0.14;
    if (!eco) {
      const grad = c.createRadialGradient(sunX, sunY, sunR * 0.15, sunX, sunY, sunR * 2.2);
      grad.addColorStop(0, "rgba(254, 240, 138, 0.55)");
      grad.addColorStop(0.5, "rgba(253, 224, 71, 0.18)");
      grad.addColorStop(1, "rgba(253, 224, 71, 0)");
      c.fillStyle = grad;
      c.beginPath();
      c.arc(sunX, sunY, sunR * 2.2, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = "rgba(254, 240, 138, 0.85)";
    c.beginPath();
    c.arc(sunX, sunY, sunR * 0.38, 0, Math.PI * 2);
    c.fill();

    // Soft drifting clouds
    for (const cloud of env.clouds) {
      const cx = cloud.xNorm * w;
      const cy = cloud.yNorm * h + Math.sin(now * 0.0008 + cloud.bobPhase) * 3;
      const r = short * cloud.scaleFactor;
      c.fillStyle = "rgba(255, 255, 255, 0.42)";
      c.beginPath();
      c.arc(cx, cy, r * 0.45, 0, Math.PI * 2);
      c.arc(cx - r * 0.35, cy + r * 0.08, r * 0.32, 0, Math.PI * 2);
      c.arc(cx + r * 0.38, cy + r * 0.08, r * 0.35, 0, Math.PI * 2);
      c.fill();
    }

    // Perching branches & blossoms
    for (const perch of env.perches) {
      const px = perch.xNorm * w;
      const py = perch.yNorm * h;
      const bw = short * perch.widthFactor;
      const sway = perch.swayEnergy * Math.sin(now * 0.012) * 5;

      c.save();
      c.strokeStyle = "rgba(120, 74, 42, 0.78)";
      c.lineWidth = Math.max(3, short * 0.012);
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(px - bw * 0.5, py + 4);
      c.quadraticCurveTo(px, py - 4 + sway, px + bw * 0.5, py + sway);
      c.stroke();

      // Blossom on perch
      const br = short * (0.016 + perch.blossomBloom * 0.008);
      c.fillStyle = perch.blossomBloom > 0.1 ? "rgba(251, 207, 232, 0.95)" : "rgba(249, 168, 212, 0.8)";
      c.beginPath();
      c.arc(px + bw * 0.25, py - 2 + sway * 0.6, br, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    // Wind-blown motes
    const cap = env.getMaxMotes(eco);
    c.fillStyle = "rgba(255, 255, 255, 0.65)";
    for (let i = 0; i < cap; i++) {
      const m = env.motes[i]!;
      c.beginPath();
      c.arc(m.xNorm * w, m.yNorm * h, m.sizePx, 0, Math.PI * 2);
      c.fill();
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
    env.step(dtS, eco, reduced);

    const alive = population.getAliveInstances();
    for (const inst of alive) {
      if (inst.state === "move" || inst.state === "interact") {
        env.notifyWingActivity(inst.xNorm, inst.yNorm);
      }
    }

    ctx.clearRect(0, 0, layer.width, layer.height);
    drawSkyAtmosphere(ctx, layer.width, layer.height, now, eco);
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
        audioAdapter.preload(skyDefs);
      }
      env.triggerWindGust(0.75);
      const alive = population.getAliveInstances();
      for (const inst of alive) {
        const dist = Math.hypot(inst.xNorm - xNorm, inst.yNorm - yNorm);
        if (dist < 0.3 && inst.state === "idle" && nowMs - inst.stateEnteredAtMs > 800) {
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
        audioAdapter.preload(skyDefs);
      }
      const alive = population.getAliveInstances();
      const hit = hitTestCreatures(alive, defMap, xNorm, yNorm, width, height);
      if (!hit) return null;

      const res = interactWithCreature(alive, defMap, hit.instanceId, nowMs, rng);
      if (!res.handled || !res.targetDef) return null;

      env.notifyWingActivity(hit.xNorm, hit.yNorm);
      env.triggerWindGust(0.4);

      const freq = getFrequencyForX(xNorm);
      spawnRing(hit.xNorm * width, hit.yNorm * height, freq, true);

      if (res.mischievous) {
        audioAdapter.playVariation(res.targetDef, xNorm, yNorm, nowMs, rng);
      } else {
        audioAdapter.playPrimary(res.targetDef, xNorm, yNorm, nowMs, rng);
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
