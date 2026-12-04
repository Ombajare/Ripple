/**
 * underwaterWorld.ts — Lazy-loaded Underwater World coordinator for Ripple Kids.
 *
 * Renders an illustrated 2D underwater ecosystem (layered ocean depth, soft
 * sunlight rays, distant seabed ridges, coral formations, swaying seaweed,
 * floating particles, and gentle bubble streams) with Clownfish, Dolphin,
 * Whale, Octopus, and Seahorse using the shared Creature Engine and
 * CreatureAudioAdapter.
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
import { createUnderwaterEnvironment } from "./logic/underwaterEnvironment.js";
import { getPerformanceState, isReducedMotionActive, spawnRing } from "./renderer.js";

const CORAL_COLORS = {
  coral: "rgba(251, 113, 133, 0.78)",
  teal: "rgba(45, 212, 191, 0.74)",
  lavender: "rgba(192, 132, 252, 0.72)",
} as const;

export function createUnderwaterWorld(mainCanvas: HTMLCanvasElement, rng: () => number = Math.random) {
  const layer = document.createElement("canvas");
  layer.id = "underwater-world";
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText =
    "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;";
  mainCanvas.after(layer);
  const ctx = layer.getContext("2d");

  const defMap = new Map<string, CreatureDefinition>();
  const underwaterDefs: CreatureDefinition[] = [];
  for (const d of CREATURE_DEFINITIONS) {
    if (d.environment === "underwater") {
      defMap.set(d.id, d);
      underwaterDefs.push(d);
    }
  }

  const population = createWorldPopulationManager("underwater", CREATURE_DEFINITIONS, rng);
  const env = createUnderwaterEnvironment(rng);
  const renderer = createWorldLayerRenderer();
  const audioAdapter = createCreatureAudioAdapter({
    respectKidsCeiling: true,
    maxConcurrent: 6,
  });

  renderer.preloadAssets(underwaterDefs);
  population.initStartup(performance.now());

  let rafId = 0;
  let lastFrameMs = 0;
  let paused = false;
  let disposed = false;
  let preloadedAudio = false;
  let lastAmbientBubbleMs = 0;
  let lastTrailMs = 0;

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

  function drawUnderwaterBackdrop(
    c: CanvasRenderingContext2D,
    w: number,
    h: number,
    now: number,
    eco: boolean,
    reduced: boolean,
  ): void {
    const short = Math.min(w, h);

    // Layered depth gradient (subtle translucent overlay over #canvas backdrop)
    if (!eco) {
      const grad = c.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, "rgba(20, 120, 155, 0.34)");
      grad.addColorStop(0.55, "rgba(10, 68, 108, 0.24)");
      grad.addColorStop(1, "rgba(4, 24, 48, 0.42)");
      c.fillStyle = grad;
      c.fillRect(0, 0, w, h);

      // Soft underwater sunlight rays
      const sway = reduced ? 0 : Math.sin(now * 0.0005) * w * 0.03;
      for (let i = 0; i < 3; i++) {
        const rx = w * (0.2 + i * 0.28) + sway * (i % 2 === 0 ? 1 : -0.7);
        const rayGrad = c.createLinearGradient(rx, 0, rx + w * 0.12, h * 0.72);
        rayGrad.addColorStop(0, "rgba(186, 230, 253, 0.14)");
        rayGrad.addColorStop(1, "rgba(186, 230, 253, 0)");
        c.fillStyle = rayGrad;
        c.beginPath();
        c.moveTo(rx - w * 0.04, 0);
        c.lineTo(rx + w * 0.06, 0);
        c.lineTo(rx + w * 0.18, h * 0.72);
        c.lineTo(rx - w * 0.02, h * 0.72);
        c.closePath();
        c.fill();
      }
    }

    // Distant seabed ridge for background depth
    c.fillStyle = "rgba(8, 38, 66, 0.55)";
    c.beginPath();
    c.moveTo(0, h);
    c.lineTo(0, h * 0.87);
    c.quadraticCurveTo(w * 0.28, h * 0.81, w * 0.55, h * 0.88);
    c.quadraticCurveTo(w * 0.8, h * 0.93, w, h * 0.85);
    c.lineTo(w, h);
    c.closePath();
    c.fill();

    // Swaying seaweed stalks
    for (const s of env.seaweeds) {
      const bx = s.xNorm * w;
      const by = h;
      const sh = h * s.heightFactor;
      const swayAmp = reduced ? 0 : 8 + s.swayEnergy * 16;
      const dx = Math.sin(now * 0.0018 + s.phase) * swayAmp;
      c.save();
      c.strokeStyle = "rgba(34, 197, 148, 0.62)";
      c.lineWidth = Math.max(4, short * 0.014);
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(bx, by);
      c.quadraticCurveTo(bx + dx * 0.6, by - sh * 0.5, bx + dx, by - sh);
      c.stroke();
      c.restore();
    }

    // Coral formations
    for (const coral of env.corals) {
      const cx = coral.xNorm * w;
      const cy = coral.yNorm * h;
      const r = short * coral.scaleFactor;
      const sway = reduced ? 0 : coral.swayEnergy * Math.sin(now * 0.014) * 4;
      c.save();
      c.translate(cx + sway, cy);
      c.fillStyle = CORAL_COLORS[coral.hue];
      if (!eco && coral.glowEnergy > 0.05) {
        c.shadowColor = "rgba(186, 230, 253, 0.75)";
        c.shadowBlur = 12 * coral.glowEnergy;
      }
      // Three organic coral branches
      c.beginPath();
      c.ellipse(0, 0, r * 0.52, r * 0.36, 0, Math.PI, 0);
      c.ellipse(-r * 0.34, -r * 0.18, r * 0.2, r * 0.36, -0.35, 0, Math.PI * 2);
      c.ellipse(r * 0.32, -r * 0.2, r * 0.22, r * 0.38, 0.3, 0, Math.PI * 2);
      c.ellipse(0, -r * 0.3, r * 0.18, r * 0.34, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    // Floating particles
    const pCap = env.getMaxParticles(eco);
    for (let i = 0; i < pCap; i++) {
      const p = env.particles[i]!;
      c.fillStyle = `rgba(186, 230, 253, ${p.alpha})`;
      c.beginPath();
      c.arc(p.xNorm * w, p.yNorm * h, p.sizePx, 0, Math.PI * 2);
      c.fill();
    }

    // Gentle bubble streams & playful sparkle puffs
    for (const b of env.bubbles) {
      if (!b.alive || b.alpha <= 0.01) continue;
      c.save();
      c.globalAlpha = b.alpha;
      if (b.tint === "sparkle") {
        c.fillStyle = "rgba(244, 114, 182, 0.55)";
        c.strokeStyle = "rgba(253, 224, 71, 0.9)";
        c.lineWidth = 1.4;
        c.beginPath();
        c.arc(b.xNorm * w, b.yNorm * h, b.radiusPx, 0, Math.PI * 2);
        c.fill();
        c.stroke();
      } else {
        c.strokeStyle = "rgba(224, 242, 254, 0.9)";
        c.lineWidth = 1.2;
        c.beginPath();
        c.arc(b.xNorm * w, b.yNorm * h, b.radiusPx, 0, Math.PI * 2);
        c.stroke();
      }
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
    env.step(dtS, eco, reduced);

    // Subtle ambient coral vent bubble stream
    if (now - lastAmbientBubbleMs > (eco ? 2400 : 1200)) {
      lastAmbientBubbleMs = now;
      const coral = env.corals[Math.floor(rng() * env.corals.length)]!;
      env.spawnBubble(coral.xNorm, coral.yNorm - 0.04, 1, eco, reduced);
    }

    // Creature-to-environment responses
    const alive = population.getAliveInstances();
    for (const inst of alive) {
      if (inst.state === "move") {
        if (inst.defId === "underwater_dolphin" && now - lastTrailMs > 420) {
          lastTrailMs = now;
          env.spawnBubble(inst.xNorm, inst.yNorm, 1, eco, reduced);
        } else if (inst.defId === "underwater_whale") {
          env.disturbWater(inst.xNorm, inst.yNorm, 0.12);
        } else if (inst.defId === "underwater_clownfish" || inst.defId === "underwater_octopus") {
          env.disturbWater(inst.xNorm, inst.yNorm, 0.08);
        }
      }
    }

    ctx.clearRect(0, 0, layer.width, layer.height);
    drawUnderwaterBackdrop(ctx, layer.width, layer.height, now, eco, reduced);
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
        audioAdapter.preload(underwaterDefs);
      }
      const eco = getPerformanceState().isLowDetail;
      const reduced = isReducedMotionActive();
      env.disturbWater(xNorm, yNorm, 0.8);
      env.spawnBubble(xNorm, yNorm, 2, eco, reduced);

      const alive = population.getAliveInstances();
      for (const inst of alive) {
        const dist = Math.hypot(inst.xNorm - xNorm, inst.yNorm - yNorm);
        if (dist < 0.28 && inst.state === "idle" && nowMs - inst.stateEnteredAtMs > 800) {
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
        audioAdapter.preload(underwaterDefs);
      }
      const alive = population.getAliveInstances();
      const hit = hitTestCreatures(alive, defMap, xNorm, yNorm, width, height);
      if (!hit) return null;

      const res = interactWithCreature(alive, defMap, hit.instanceId, nowMs, rng);
      if (!res.handled || !res.targetDef) return null;

      const eco = getPerformanceState().isLowDetail;
      const reduced = isReducedMotionActive();

      if (hit.defId === "underwater_octopus") {
        env.spawnBubble(hit.xNorm, hit.yNorm, 5, eco, reduced, "sparkle");
        env.disturbWater(hit.xNorm, hit.yNorm, 1.0);
      } else if (hit.defId === "underwater_whale") {
        env.disturbWater(hit.xNorm, hit.yNorm, 1.25);
        env.spawnBubble(hit.xNorm, hit.yNorm - 0.05, 3, eco, reduced);
      } else {
        env.disturbWater(hit.xNorm, hit.yNorm, 0.75);
        env.spawnBubble(hit.xNorm, hit.yNorm, 3, eco, reduced);
      }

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
