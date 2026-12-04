/**
 * renderer.ts — Ring object pool, interference detection, fireflies & render loop.
 *
 * Implements:
 * • Object pool with up to 150 live rings and zero per-frame garbage.
 * • Additive blending ("lighter") for natural optical bloom at crossings.
 * • Visual interference reward: detects ring intersection, triggers harmonic audio fifth
 *   and spawns shimmering spark particles (rate-limited to 4/sec).
 * • Idle mode: after 20s of inactivity, spawns gentle quiet ripples now and then.
 * • Slow drifting fireflies drifting organically over the dark pond.
 * • WCAG Safety: flash rate limiter guarantees never more than 3 flashes per second.
 * • Reduced Motion mode: honours OS prefers-reduced-motion (slower, smaller rings, soft ramps).
 * • Adaptive performance: drops glow layers and firefly count if frame time > 20ms for 2s.
 */

import { CONFIG } from "./config.js";
import { createHslaColorCache } from "./logic/colorCache.js";
import { rippleEvents } from "./logic/eventBus.js";
import type { RingBornEvent, RingsCrossedEvent } from "./logic/eventBus.js";
import { computeRingAlpha, evaluateRingCrossings, easeOutQuart } from "./logic/ring.js";
import { getEffectiveDpr } from "./logic/coordinates.js";
import { createEcoState, stepEcoState } from "./logic/performanceState.js";

// ─── Types ────────────────────────────────────────────────────────────────────

export type MotionPreference = "auto" | "reduced" | "standard";

interface Ring {
  id: number;
  alive: boolean;
  x: number;
  y: number;
  bornAt: number;
  lifetime: number;
  hue: number;
  maxRadius: number;
  radius: number;
  alpha: number;
  freq: number;
  isSoftSpawn: boolean;
  crossedWith: Set<number>;
}

interface ShimmerParticle {
  alive: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  bornAt: number;
  lifetime: number;
  hue: number;
  size: number;
}

interface Firefly {
  x: number;
  y: number;
  wanderAngle: number;
  speed: number;
  phase: number;
  pulseSpeed: number;
  hue: number;
  radius: number;
}

// ─── Module State ─────────────────────────────────────────────────────────────

let _canvas: HTMLCanvasElement | null = null;
let _ctx: CanvasRenderingContext2D | null = null;
let _animId = 0;
let _lastTime = 0;
let _ringIdSeq = 0;
let resizeTimer: number | null = null;

// Reduced motion settings
let userMotionPref: MotionPreference = "auto";
let osReducedMotion = false;

// Performance adaptation
const ecoState = createEcoState();

// Idle tracking
let lastUserInputTimeMs = performance.now();
let nextAutoRippleTimeMs = 0;
let onAutoRippleCallback: ((x: number, y: number) => void) | null = null;

// Flash safety tracker
const flashTimestamps: number[] = [];

// Kids Edition tunables (defaults reproduce the original look exactly)
let pondRgb = "0,0,0";
let idleTimeoutMs: number = CONFIG.idle.timeoutMs;
let autoRippleMinMs: number = CONFIG.idle.autoRippleMinIntervalMs;
let autoRippleMaxMs: number = CONFIG.idle.autoRippleMaxIntervalMs;
let fireflyScale = 1;

// ─── Pools & Collections ──────────────────────────────────────────────────────

const rings: Ring[] = Array.from({ length: CONFIG.renderer.maxRings }, (_, idx) => ({
  id: idx,
  alive: false,
  x: 0,
  y: 0,
  bornAt: 0,
  lifetime: 0,
  hue: 0,
  maxRadius: 0,
  radius: 0,
  alpha: 0,
  freq: 440,
  isSoftSpawn: false,
  crossedWith: new Set<number>(),
}));

let ringPoolCursor = 0;

const MAX_SHIMMERS = 80;
const shimmers: ShimmerParticle[] = Array.from({ length: MAX_SHIMMERS }, () => ({
  alive: false,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  bornAt: 0,
  lifetime: 0,
  hue: 60,
  size: 2,
}));

let fireflies: Firefly[] = [];
const activeRingsPool: Ring[] = [];
const ringColorCache = createHslaColorCache();

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Initialise the renderer, listeners, and firefly ecosystem.
 */
export function initRenderer(
  canvas: HTMLCanvasElement,
  onAutoRipple?: (x: number, y: number) => void,
): void {
  _canvas = canvas;
  _ctx = canvas.getContext("2d", { alpha: false })!;
  onAutoRippleCallback = onAutoRipple ?? null;

  // OS prefers-reduced-motion detection
  if (typeof window !== "undefined" && window.matchMedia) {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    osReducedMotion = mq.matches;
    mq.addEventListener("change", (e) => {
      osReducedMotion = e.matches;
    });
  }

  if (resizeTimer !== null) {
    window.clearTimeout(resizeTimer);
    resizeTimer = null;
  }
  resizeCanvas();
  window.removeEventListener("resize", scheduleResize);
  window.addEventListener("resize", scheduleResize);
  initFireflies();
}

/**
 * Report user activity to reset idle timer.
 */
export function reportUserInput(): void {
  lastUserInputTimeMs = performance.now();
}

/**
 * Pond (background) colour used by the trail-fade overlay. Defaults to black.
 */
export function setPondColor(r: number, g: number, b: number): void {
  pondRgb = `${r | 0},${g | 0},${b | 0}`;
  if (_ctx && _canvas) {
    _ctx.globalCompositeOperation = "source-over";
    _ctx.fillStyle = `rgb(${pondRgb})`;
    _ctx.fillRect(0, 0, _canvas.width, _canvas.height);
  }
}

/**
 * Idle behaviour tuning (Kids Edition wakes the pond sooner and more often).
 */
export function setIdleConfig(timeoutMs: number, minIntervalMs: number, maxIntervalMs: number): void {
  idleTimeoutMs = timeoutMs;
  autoRippleMinMs = minIntervalMs;
  autoRippleMaxMs = Math.max(minIntervalMs, maxIntervalMs);
}

/** Scale the drifting fireflies (and their glow) for small eyes. */
export function setFireflyScale(scale: number): void {
  fireflyScale = Math.max(0.5, Math.min(4, scale));
}

/**
 * Configure motion preference mode.
 */
export function setMotionPreference(mode: MotionPreference): void {
  userMotionPref = mode;
}

export function getMotionPreference(): MotionPreference {
  return userMotionPref;
}

export function isReducedMotionActive(): boolean {
  if (userMotionPref === "reduced") return true;
  if (userMotionPref === "standard") return false;
  return osReducedMotion;
}

/**
 * Returns current performance state and frame time for HUD displays.
 */
export function getPerformanceState(): { isLowDetail: boolean; frameTimeMs: number } {
  return {
    isLowDetail: ecoState.isLowDetailMode,
    frameTimeMs: Math.round(ecoState.smoothedFrameTime * 10) / 10,
  };
}

/**
 * Returns the number of currently active rings.
 */
export function getLiveRingCount(): number {
  let count = 0;
  for (let i = 0; i < rings.length; i++) {
    if (rings[i]!.alive) count++;
  }
  return count;
}

/**
 * Spawn a new ripple ring at canvas coordinates (x, y).
 */
export function spawnRing(
  x: number,
  y: number,
  noteFreq?: number,
  isQuiet = false,
): void {
  if (!_canvas) return;

  const now = performance.now();
  const reducedMotion = isReducedMotionActive();

  // Safety: flash rate limiter (max 3 flashes/second)
  while (flashTimestamps.length > 0 && now - flashTimestamps[0]! > CONFIG.safety.flashWindowMs) {
    flashTimestamps.shift();
  }

  let isSoftSpawn = false;
  if (reducedMotion) {
    isSoftSpawn = true;
  } else if (flashTimestamps.length >= CONFIG.safety.maxFlashesPerSecond) {
    isSoftSpawn = true; // clamp brightness ramp to avoid flashing
  } else {
    flashTimestamps.push(now);
  }

  const ring = acquireRing();
  const shortSide = Math.min(_canvas.width, _canvas.height);

  ring.id = ++_ringIdSeq;
  ring.alive = true;
  ring.x = x;
  ring.y = y;
  ring.bornAt = now;
  ring.crossedWith.clear();
  ring.radius = 0;
  ring.alpha = 0;
  ring.isSoftSpawn = isSoftSpawn;

  // Base lifetime
  let lifetime =
    CONFIG.renderer.lifetimeMinMs +
    Math.random() * (CONFIG.renderer.lifetimeMaxMs - CONFIG.renderer.lifetimeMinMs);

  // Base max radius
  let radiusFactor: number = CONFIG.renderer.maxRadiusFactor;

  if (reducedMotion) {
    lifetime *= CONFIG.safety.reducedMotionExpansionSlowdown;
    radiusFactor = CONFIG.safety.reducedMotionRadiusFactor;
  }

  if (isQuiet) {
    radiusFactor *= 0.65;
  }

  ring.lifetime = lifetime;
  ring.maxRadius = shortSide * radiusFactor;
  ring.hue = Math.random() * 360;

  const bornEvent: RingBornEvent = {
    id: ring.id,
    x,
    y,
    xNorm: _canvas.width > 0 ? x / _canvas.width : 0.5,
    yNorm: _canvas.height > 0 ? y / _canvas.height : 0.5,
    freq: noteFreq ?? 0,
    isQuiet,
    bornAt: now,
  };
  rippleEvents.emit("ringBorn", bornEvent);
  ring.freq = bornEvent.freq;
}

/**
 * Start the render loop. Returns a cleanup stop function.
 */
export function startLoop(): () => void {
  function frame(now: number): void {
    _animId = requestAnimationFrame(frame);
    render(now);
  }
  _animId = requestAnimationFrame(frame);

  return function stopLoop(): void {
    cancelAnimationFrame(_animId);
  };
}

// ─── Fireflies Setup ──────────────────────────────────────────────────────────

function initFireflies(): void {
  if (!_canvas) return;
  const count = CONFIG.idle.fireflyCount;
  fireflies = [];

  for (let i = 0; i < count; i++) {
    const wanderAngle = Math.random() * Math.PI * 2;
    const speed =
      CONFIG.idle.fireflyMinSpeedPx +
      Math.random() * (CONFIG.idle.fireflyMaxSpeedPx - CONFIG.idle.fireflyMinSpeedPx);

    fireflies.push({
      x: Math.random() * _canvas.width,
      y: Math.random() * _canvas.height,
      wanderAngle,
      speed,
      phase: Math.random() * Math.PI * 2,
      pulseSpeed: CONFIG.idle.fireflyPulseRate * (0.8 + Math.random() * 0.4),
      hue: 50 + Math.random() * 35, // soft warm golden/green luminescence
      radius: CONFIG.idle.fireflyRadiusPx,
    });
  }
}

// ─── Internal Rendering & Simulation ──────────────────────────────────────────

function getDpr(): number {
  return getEffectiveDpr(
    window.devicePixelRatio || 1,
    ecoState.isLowDetailMode,
    CONFIG.renderer.maxDpr,
    CONFIG.performance.ecoMaxDpr,
    CONFIG.renderer.dprCapEnabled,
  );
}

function scheduleResize(): void {
  if (resizeTimer !== null) {
    window.clearTimeout(resizeTimer);
  }
  resizeTimer = window.setTimeout(() => {
    resizeTimer = null;
    resizeCanvas();
  }, CONFIG.renderer.resizeDebounceMs);
}

function resizeCanvas(): void {
  if (!_canvas || !_ctx) return;
  const dpr = getDpr();
  const prevW = _canvas.width;
  const prevH = _canvas.height;
  const newW = Math.floor(_canvas.clientWidth * dpr);
  const newH = Math.floor(_canvas.clientHeight * dpr);
  if (newW === prevW && newH === prevH) return;

  let snapshot: HTMLCanvasElement | null = null;
  if (prevW > 0 && prevH > 0 && typeof document !== "undefined") {
    try {
      const snap = document.createElement("canvas");
      snap.width = prevW;
      snap.height = prevH;
      const snapCtx = snap.getContext("2d");
      if (snapCtx) {
        snapCtx.drawImage(_canvas, 0, 0);
        snapshot = snap;
      }
    } catch {
      snapshot = null;
    }
  }

  _canvas.width = newW;
  _canvas.height = newH;
  if (snapshot) {
    try {
      _ctx.drawImage(snapshot, 0, 0, newW, newH);
    } catch {
      // Ignore in headless mock contexts
    }
  }
  const fadeAlpha =
    CONFIG.renderer.ringFadeCurve === "v2"
      ? CONFIG.renderer.fadeAlphaV2
      : CONFIG.renderer.fadeAlpha;
  _ctx.fillStyle = `rgba(0,0,0,${fadeAlpha})`;

  if (prevW > 0 && prevH > 0) {
    const sx = newW / prevW;
    const sy = newH / prevH;
    const sr = Math.min(sx, sy);
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i]!;
      if (!r.alive) continue;
      r.x *= sx;
      r.y *= sy;
      r.maxRadius *= sr;
      r.radius *= sr;
    }
    for (let i = 0; i < shimmers.length; i++) {
      const s = shimmers[i]!;
      if (!s.alive) continue;
      s.x *= sx;
      s.y *= sy;
    }
    for (let i = 0; i < fireflies.length; i++) {
      const f = fireflies[i]!;
      f.x *= sx;
      f.y *= sy;
    }
  }
}

function acquireRing(): Ring {
  for (let i = 0; i < CONFIG.renderer.maxRings; i++) {
    const idx = (ringPoolCursor + i) % CONFIG.renderer.maxRings;
    if (!rings[idx].alive) {
      ringPoolCursor = (idx + 1) % CONFIG.renderer.maxRings;
      return rings[idx];
    }
  }
  const evicted = rings[ringPoolCursor];
  ringPoolCursor = (ringPoolCursor + 1) % CONFIG.renderer.maxRings;
  return evicted;
}

function render(now: number): void {
  if (!_canvas || !_ctx) return;
  const ctx = _ctx;

  // ── Delta time & adaptive performance monitoring ──────────────────────────
  if (_lastTime === 0) _lastTime = now;
  const dtMs = Math.min(100, Math.max(1, now - _lastTime));
  _lastTime = now;

  if (stepEcoState(ecoState, dtMs, now, CONFIG.performance)) {
    resizeCanvas();
    rippleEvents.emit("ecoChanged", { isLowDetail: ecoState.isLowDetailMode });
  }

  const dpr = getDpr();

  // ── Idle automatic ripple check ───────────────────────────────────────────
  const idleElapsed = now - lastUserInputTimeMs;
  if (idleElapsed > idleTimeoutMs) {
    if (now >= nextAutoRippleTimeMs) {
      const rx = (0.15 + Math.random() * 0.7) * _canvas.width;
      const ry = (0.15 + Math.random() * 0.7) * _canvas.height;
      spawnRing(rx, ry, undefined, true);
      onAutoRippleCallback?.(rx, ry);

      const interval = autoRippleMinMs + Math.random() * (autoRippleMaxMs - autoRippleMinMs);
      nextAutoRippleTimeMs = now + interval;
    }
  }

  // ── 1. Trail fade overlay ─────────────────────────────────────────────────
  const fadeAlpha =
    CONFIG.renderer.ringFadeCurve === "v2"
      ? CONFIG.renderer.fadeAlphaV2
      : CONFIG.renderer.fadeAlpha;
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = `rgba(${pondRgb},${fadeAlpha})`;
  ctx.fillRect(0, 0, _canvas.width, _canvas.height);

  // ── 2. Additive blending pass ─────────────────────────────────────────────
  ctx.globalCompositeOperation = "lighter";

  // ── Update and render fireflies ───────────────────────────────────────────
  renderFireflies(ctx, now, dtMs, dpr);

  // ── Update ring radii and test visual crossings ───────────────────────────
  updateAndCrossRings(now);

  // ── Draw rings ────────────────────────────────────────────────────────────
  renderRings(ctx, now, dpr);

  // ── Update and render shimmer particles ───────────────────────────────────
  renderShimmers(ctx, now, dtMs, dpr);

  // Reset composite operation
  ctx.globalCompositeOperation = "source-over";
}

function updateAndCrossRings(now: number): void {
  let activeRings: Ring[];
  if (CONFIG.renderer.zeroAllocRingLoop) {
    activeRingsPool.length = 0;
    activeRings = activeRingsPool;
  } else {
    activeRings = [];
  }
  const reducedMotion = isReducedMotionActive();
  const curve = CONFIG.renderer.ringFadeCurve;
  const minAlpha = CONFIG.renderer.minVisibleAlpha;

  // Update radii and visible alpha
  for (let i = 0; i < CONFIG.renderer.maxRings; i++) {
    const ring = rings[i];
    if (!ring.alive) continue;

    const elapsed = now - ring.bornAt;
    const t = elapsed / ring.lifetime;

    if (t >= 1) {
      ring.alive = false;
      ring.alpha = 0;
      ring.crossedWith.clear();
      continue;
    }

    ring.radius = ring.maxRadius * easeOutQuart(t);
    ring.alpha = computeRingAlpha(
      t,
      elapsed,
      ring.isSoftSpawn,
      reducedMotion,
      CONFIG.safety.reducedMotionSoftAttackMs,
      curve,
    );

    if (ring.alpha > minAlpha) {
      activeRings.push(ring);
    }
  }

  evaluateRingCrossings(activeRings, minAlpha, (rA, rB, dist, dx, dy) => {
    const crossEvent: RingsCrossedEvent = {
      lowerFreq: Math.min(rA.freq, rB.freq),
      yNorm: _canvas ? ((rA.y + rB.y) * 0.5) / _canvas.height : 0.5,
      handled: false,
    };
    rippleEvents.emit("ringsCrossed", crossEvent);
    if (crossEvent.handled) {
      spawnShimmerAtIntersection(rA, rB, dist, dx, dy, now);
    }
    return crossEvent.handled;
  });
}

function spawnShimmerAtIntersection(
  rA: Ring,
  rB: Ring,
  dist: number,
  dx: number,
  dy: number,
  now: number,
): void {
  // Intersection geometry
  const a = (rA.radius * rA.radius - rB.radius * rB.radius + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, rA.radius * rA.radius - a * a));

  const pX = rA.x - (dx * a) / dist;
  const pY = rA.y - (dy * a) / dist;

  const rx = (-dy * h) / dist;
  const ry = (dx * h) / dist;

  const points = [
    { x: pX + rx, y: pY + ry },
    { x: pX - rx, y: pY - ry },
  ];

  const avgHue = (rA.hue + rB.hue) * 0.5;
  const particlesPerPoint = Math.floor(
    (ecoState.isLowDetailMode ? 4 : CONFIG.interference.shimmerParticleCount) / 2,
  );

  for (const pt of points) {
    for (let k = 0; k < particlesPerPoint; k++) {
      const p = acquireShimmer();
      p.alive = true;
      p.x = pt.x + (Math.random() - 0.5) * 6;
      p.y = pt.y + (Math.random() - 0.5) * 6;
      const angle = Math.random() * Math.PI * 2;
      const speed = 15 + Math.random() * 40;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.bornAt = now;
      p.lifetime = CONFIG.interference.shimmerLifetimeMs * (0.8 + Math.random() * 0.4);
      p.hue = (avgHue + (Math.random() - 0.5) * 40 + 360) % 360;
      p.size = CONFIG.interference.shimmerSizePx;
    }
  }
}

function acquireShimmer(): ShimmerParticle {
  for (const s of shimmers) {
    if (!s.alive) return s;
  }
  return shimmers[Math.floor(Math.random() * shimmers.length)]!;
}

function renderRings(ctx: CanvasRenderingContext2D, _now: number, dpr: number): void {
  const curve = CONFIG.renderer.ringFadeCurve;
  const isV2 = curve === "v2";
  const configuredGlowLayers = isV2
    ? CONFIG.renderer.v2GlowLayers
    : CONFIG.renderer.standardGlowLayers;
  const maxGlowLayers = ecoState.isLowDetailMode
    ? CONFIG.performance.lowDetailGlowLayers
    : configuredGlowLayers;
  const coreAlphaScale = isV2 ? CONFIG.renderer.v2CoreAlphaScale : 1;
  const outerAlphaScale = isV2 ? CONFIG.renderer.v2OuterAlphaScale : 0.25;
  const lightness = isV2 ? CONFIG.renderer.v2LightnessPct : 72;

  for (let i = 0; i < CONFIG.renderer.maxRings; i++) {
    const ring = rings[i];
    if (!ring.alive || ring.alpha <= CONFIG.renderer.minVisibleAlpha) continue;

    const alpha = ring.alpha;
    const baseLineWidth = CONFIG.renderer.lineWidthPx * dpr;

    for (let g = maxGlowLayers - 1; g >= 0; g--) {
      const spread = g * 3 * dpr;
      const glowAlpha = alpha * (g === 0 ? coreAlphaScale : outerAlphaScale / g);
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, Math.max(1, ring.radius - spread * 0.5), 0, Math.PI * 2);
      ctx.strokeStyle = CONFIG.renderer.colorCacheEnabled
        ? ringColorCache.getHsla(ring.hue, lightness, glowAlpha)
        : `hsla(${ring.hue}, 100%, ${lightness}%, ${glowAlpha.toFixed(3)})`;
      ctx.lineWidth = baseLineWidth + spread;
      ctx.stroke();
    }
  }
}

function renderShimmers(
  ctx: CanvasRenderingContext2D,
  now: number,
  dtMs: number,
  dpr: number,
): void {
  const dtS = dtMs / 1000;
  for (const p of shimmers) {
    if (!p.alive) continue;
    const elapsed = now - p.bornAt;
    const t = elapsed / p.lifetime;

    if (t >= 1) {
      p.alive = false;
      continue;
    }

    p.x += p.vx * dtS;
    p.y += p.vy * dtS;
    p.vx *= 0.96;
    p.vy *= 0.96;

    const alpha = (1 - t) * (0.6 + 0.4 * Math.sin(now * 0.02 + p.bornAt));
    if (alpha <= 0.01) continue;

    const size = p.size * (1 + (1 - t) * 0.5) * dpr;
    ctx.beginPath();
    ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
    ctx.fillStyle = `hsla(${p.hue}, 100%, 85%, ${alpha.toFixed(3)})`;
    ctx.fill();
  }
}

function renderFireflies(
  ctx: CanvasRenderingContext2D,
  now: number,
  dtMs: number,
  dpr: number,
): void {
  if (!_canvas) return;
  const dtS = dtMs / 1000;
  const reducedMotion = isReducedMotionActive();

  const count = ecoState.isLowDetailMode
    ? CONFIG.performance.lowDetailFireflyCount
    : CONFIG.idle.fireflyCount;

  const w = _canvas.width;
  const h = _canvas.height;

  for (let i = 0; i < count; i++) {
    const f = fireflies[i];
    if (!f) continue;

    // Gentle wandering physics
    f.wanderAngle += (Math.random() - 0.5) * 0.8 * dtS;
    const speed = reducedMotion ? f.speed * 0.5 : f.speed;

    f.x += Math.cos(f.wanderAngle) * speed * dtS * dpr;
    f.y += Math.sin(f.wanderAngle) * speed * dtS * dpr;

    // Wrap screen edges smoothly
    if (f.x < -20) f.x = w + 20;
    else if (f.x > w + 20) f.x = -20;
    if (f.y < -20) f.y = h + 20;
    else if (f.y > h + 20) f.y = -20;

    // Pulsing luminescence
    let pulseAlpha: number;
    if (reducedMotion) {
      pulseAlpha = 0.4;
    } else {
      pulseAlpha = 0.3 + 0.4 * Math.sin(now * 0.001 * f.pulseSpeed + f.phase);
    }

    if (pulseAlpha <= 0.05) continue;

    const r = f.radius * dpr * fireflyScale;
    const glowR = CONFIG.idle.fireflyGlowRadiusPx * dpr * fireflyScale;

    // Soft outer glow aura
    ctx.beginPath();
    ctx.arc(f.x, f.y, glowR, 0, Math.PI * 2);
    ctx.fillStyle = `hsla(${f.hue}, 90%, 65%, ${(pulseAlpha * 0.22).toFixed(3)})`;
    ctx.fill();

    // Bright central core
    ctx.beginPath();
    ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
    ctx.fillStyle = `hsla(${f.hue}, 100%, 85%, ${(pulseAlpha * 0.9).toFixed(3)})`;
    ctx.fill();
  }
}
