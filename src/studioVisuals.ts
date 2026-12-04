/**
 * studioVisuals.ts — Sound-reactive visual creation engine for Ripple Studio.
 *
 * Uses a dedicated cleared overlay canvas (`#studio-visuals`, pointer-events: none)
 * layered over the main ripple pond so particle bursts, instrument shapes, theme
 * atmospheres, and the event-driven spectrum ribbon never smear.
 *
 * Zero Web Audio AnalyserNode overhead: driven directly by musical note events.
 * Zero per-frame object allocations via pre-allocated particle & mote pools.
 */

import { CONFIG } from "./config.js";
import { getEffectiveDpr } from "./logic/coordinates.js";
import type { StudioVoiceId } from "./logic/recorder.js";
import {
  DEFAULT_STUDIO_THEME_ID,
  getStudioTheme,
  INSTRUMENT_VISUAL_STYLES,
  type ParticleShape,
  type StudioTheme,
  type StudioThemeId,
} from "./logic/studioThemes.js";
import { getPerformanceState, isReducedMotionActive, setPondColor } from "./renderer.js";

export interface VisualNoteEvent {
  xNorm: number;
  yNorm: number;
  freq: number;
  velocity: number;
  instrumentId: StudioVoiceId;
}

interface BurstParticle {
  alive: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  bornAt: number;
  lifetimeMs: number;
  size: number;
  color: string;
  shape: ParticleShape;
}

interface AmbientMote {
  nx: number;
  ny: number;
  speed: number;
  size: number;
  phase: number;
  colorIdx: number;
}

const MAX_PARTICLES = 120;
const ECO_MAX_PARTICLES = 45;
const MAX_AMBIENT = 40;
const ECO_MAX_AMBIENT = 14;
const BAND_COUNT = 16;

export function createStudioVisuals(mainCanvas: HTMLCanvasElement, initialTheme?: StudioThemeId) {
  const layer = document.createElement("canvas");
  layer.id = "studio-visuals";
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText =
    "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;";
  mainCanvas.after(layer);
  const ctx = layer.getContext("2d");

  let theme: StudioTheme = getStudioTheme(initialTheme ?? DEFAULT_STUDIO_THEME_ID);
  setPondColor(...theme.pondRgb);

  const particles: BurstParticle[] = Array.from({ length: MAX_PARTICLES }, () => ({
    alive: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    bornAt: 0,
    lifetimeMs: 700,
    size: 3,
    color: "#22d3ee",
    shape: "circle",
  }));
  let particleCursor = 0;

  const motes: AmbientMote[] = Array.from({ length: MAX_AMBIENT }, (_, i) => ({
    nx: Math.random(),
    ny: Math.random(),
    speed: 0.008 + Math.random() * 0.018,
    size: 1.2 + Math.random() * 2.2,
    phase: Math.random() * Math.PI * 2,
    colorIdx: i % 4,
  }));

  const bands = new Float32Array(BAND_COUNT);
  let playing = false;
  let playEnergy = 0;
  let stopPulse = 0;
  let rafId = 0;
  let lastFrameMs = 0;
  let disposed = false;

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

  function acquireParticle(cap: number): BurstParticle {
    for (let i = 0; i < cap; i++) {
      const idx = (particleCursor + i) % cap;
      if (!particles[idx]!.alive) {
        particleCursor = (idx + 1) % cap;
        return particles[idx]!;
      }
    }
    const slot = particles[particleCursor % cap]!;
    particleCursor = (particleCursor + 1) % cap;
    return slot;
  }

  function exciteBand(freq: number, velocity: number): void {
    // Map ~110 Hz .. 1300 Hz logarithmically across 16 bands
    const norm = Math.max(
      0,
      Math.min(1, (Math.log2(Math.max(80, freq)) - Math.log2(110)) / Math.log2(1300 / 110)),
    );
    const center = Math.round(norm * (BAND_COUNT - 1));
    const amp = Math.max(0.15, Math.min(1, velocity));
    bands[center] = Math.min(1, bands[center]! + amp * 0.9);
    if (center > 0) bands[center - 1] = Math.min(1, bands[center - 1]! + amp * 0.45);
    if (center < BAND_COUNT - 1) bands[center + 1] = Math.min(1, bands[center + 1]! + amp * 0.45);
  }

  function drawShape(
    c: CanvasRenderingContext2D,
    p: BurstParticle,
    alpha: number,
  ): void {
    c.globalAlpha = alpha;
    if (p.shape === "ring") {
      c.strokeStyle = p.color;
      c.lineWidth = 1.6;
      c.beginPath();
      c.arc(p.x, p.y, p.size * (2.2 - alpha), 0, Math.PI * 2);
      c.stroke();
      return;
    }

    c.fillStyle = p.color;
    if (p.shape === "diamond") {
      c.beginPath();
      c.moveTo(p.x, p.y - p.size);
      c.lineTo(p.x + p.size, p.y);
      c.lineTo(p.x, p.y + p.size);
      c.lineTo(p.x - p.size, p.y);
      c.closePath();
      c.fill();
    } else if (p.shape === "spark" || p.shape === "star") {
      const len = p.shape === "star" ? p.size * 1.5 : p.size * 1.25;
      c.strokeStyle = p.color;
      c.lineWidth = 1.4;
      c.beginPath();
      c.moveTo(p.x - len, p.y);
      c.lineTo(p.x + len, p.y);
      c.moveTo(p.x, p.y - len);
      c.lineTo(p.x, p.y + len);
      c.stroke();
    } else {
      c.beginPath();
      c.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      c.fill();
    }
  }

  function drawThemeAtmosphere(
    c: CanvasRenderingContext2D,
    w: number,
    h: number,
    now: number,
    dtS: number,
    eco: boolean,
    reduced: boolean,
  ): void {
    const moteCount = eco ? ECO_MAX_AMBIENT : MAX_AMBIENT;
    const motionMul = reduced ? 0.15 : playing ? 1.0 + playEnergy * 0.6 : 0.65;

    if (theme.ambientKind === "curtain" && !eco) {
      const shift = reduced ? 0 : Math.sin(now * 0.0004) * 0.12;
      const grad = c.createLinearGradient(0, 0, w, h * 0.65);
      grad.addColorStop(0, "rgba(167,139,250,0.06)");
      grad.addColorStop(Math.max(0.1, Math.min(0.9, 0.5 + shift)), "rgba(52,211,153,0.07)");
      grad.addColorStop(1, "rgba(34,211,238,0.04)");
      c.fillStyle = grad;
      c.fillRect(0, 0, w, h * 0.7);
    }

    for (let i = 0; i < moteCount; i++) {
      const m = motes[i]!;
      if (theme.ambientKind === "bubbles") {
        m.ny -= m.speed * motionMul * dtS;
        m.nx += Math.sin(now * 0.001 + m.phase) * 0.005 * dtS;
        if (m.ny < -0.02) m.ny = 1.02;
      } else {
        m.nx += m.speed * 0.35 * motionMul * dtS;
        if (m.nx > 1.02) m.nx = -0.02;
      }

      const twinkle =
        theme.ambientKind === "stars"
          ? 0.25 + 0.55 * Math.abs(Math.sin(now * 0.0018 + m.phase))
          : 0.22 + 0.18 * Math.sin(now * 0.0012 + m.phase);
      c.globalAlpha = twinkle * (playing ? 1 : 0.75);
      c.fillStyle = theme.accentColors[m.colorIdx % theme.accentColors.length]!;
      c.beginPath();
      c.arc(m.nx * w, m.ny * h, m.size, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  function drawVisualizerRibbon(c: CanvasRenderingContext2D, w: number, h: number, dtS: number): void {
    const decay = Math.pow(0.06, dtS);
    const baseY = h * 0.84;
    const maxAmp = h * 0.08;
    const stepW = w / (BAND_COUNT - 1);

    c.save();
    c.strokeStyle = theme.ribbonColor;
    c.lineWidth = 2;
    c.beginPath();
    for (let i = 0; i < BAND_COUNT; i++) {
      bands[i] = bands[i]! * decay;
      const x = i * stepW;
      const amp = bands[i]! * maxAmp + (playing ? Math.sin(i * 0.7 + performance.now() * 0.004) * 3 : 0);
      const y = baseY - amp;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();

    if (stopPulse > 0.01) {
      c.globalAlpha = stopPulse * 0.35;
      c.strokeStyle = theme.accentColors[0]!;
      c.beginPath();
      c.moveTo(0, baseY);
      c.lineTo(w, baseY);
      c.stroke();
      stopPulse = Math.max(0, stopPulse - dtS * 1.6);
    }
    c.restore();
  }

  function frame(now: number): void {
    rafId = 0;
    if (disposed || (typeof document !== "undefined" && document.hidden)) return;
    syncSize();
    if (!ctx) return;

    const dtS = lastFrameMs > 0 ? Math.min(0.05, (now - lastFrameMs) / 1000) : 0.016;
    lastFrameMs = now;

    const w = layer.width;
    const h = layer.height;
    const eco = getPerformanceState().isLowDetail;
    const reduced = isReducedMotionActive();
    const particleCap = eco ? ECO_MAX_PARTICLES : MAX_PARTICLES;

    playEnergy += ((playing ? 1 : 0) - playEnergy) * Math.min(1, dtS * 4);

    ctx.clearRect(0, 0, w, h);
    drawThemeAtmosphere(ctx, w, h, now, dtS, eco, reduced);
    drawVisualizerRibbon(ctx, w, h, dtS);

    for (let i = 0; i < particleCap; i++) {
      const p = particles[i]!;
      if (!p.alive) continue;
      const age = now - p.bornAt;
      if (age >= p.lifetimeMs) {
        p.alive = false;
        continue;
      }
      const t = age / p.lifetimeMs;
      p.x += p.vx * dtS;
      p.y += p.vy * dtS;
      p.vx *= 0.96;
      p.vy *= 0.96;
      drawShape(ctx, p, (1 - t) * 0.85);
    }
    ctx.globalAlpha = 1;

    rafId = requestAnimationFrame(frame);
  }

  function startLoop(): void {
    if (rafId || disposed || (typeof document !== "undefined" && document.hidden)) return;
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
    getThemeId(): StudioThemeId {
      return theme.id;
    },

    setTheme(nextId: StudioThemeId): void {
      theme = getStudioTheme(nextId);
      setPondColor(...theme.pondRgb);
    },

    setPlaying(nextPlaying: boolean): void {
      if (playing && !nextPlaying) {
        stopPulse = 1;
        for (let i = 0; i < BAND_COUNT; i++) {
          bands[i] = bands[i]! * 0.35;
        }
      }
      playing = nextPlaying;
    },

    triggerNote(ev: VisualNoteEvent): void {
      exciteBand(ev.freq, ev.velocity);
      const eco = getPerformanceState().isLowDetail;
      const reduced = isReducedMotionActive();
      const cap = eco ? ECO_MAX_PARTICLES : MAX_PARTICLES;
      const style = INSTRUMENT_VISUAL_STYLES[ev.instrumentId];
      const count = reduced
        ? Math.max(2, Math.round(style.particleCountBase * 0.35))
        : Math.max(3, Math.round(style.particleCountBase * (0.45 + ev.velocity * 0.85) * (eco ? 0.5 : 1)));

      const cx = ev.xNorm * layer.width;
      const cy = ev.yNorm * layer.height;
      const now = performance.now();
      const color = theme.accentColors[style.colorIndex % theme.accentColors.length]!;

      for (let i = 0; i < count; i++) {
        const p = acquireParticle(cap);
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
        const speed = (reduced ? 22 : 65 + ev.velocity * 120) * style.speedScale * (0.7 + Math.random() * 0.6);
        p.alive = true;
        p.x = cx;
        p.y = cy;
        p.vx = Math.cos(angle) * speed;
        p.vy = Math.sin(angle) * speed;
        p.bornAt = now;
        p.lifetimeMs = reduced ? 550 : 650 + Math.random() * 350;
        p.size = (reduced ? 2.2 : 2.5 + ev.velocity * 2.5);
        p.color = color;
        p.shape = style.shape;
      }
    },

    dispose(): void {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
      layer.remove();
    },
  };
}
