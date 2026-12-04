/**
 * logic/underwaterEnvironment.ts — Pure Underwater World atmosphere & reactions:
 * layered water depth, sunlight rays, floating particles, coral formations,
 * swaying seaweed, gentle bubble streams, and subtle environmental responses.
 *
 * Pre-allocated, deterministic-friendly, and Eco / Reduced-Motion aware.
 */

export interface CoralFormation {
  id: string;
  xNorm: number;
  yNorm: number;
  scaleFactor: number;
  hue: "coral" | "teal" | "lavender";
  swayEnergy: number;
  glowEnergy: number;
}

export interface SeaweedStalk {
  id: string;
  xNorm: number;
  heightFactor: number;
  phase: number;
  swayEnergy: number;
}

export interface UnderwaterParticle {
  xNorm: number;
  yNorm: number;
  vx: number;
  vy: number;
  sizePx: number;
  alpha: number;
  phase: number;
}

export interface UnderwaterBubble {
  alive: boolean;
  xNorm: number;
  yNorm: number;
  vx: number;
  vy: number;
  radiusPx: number;
  alpha: number;
  ageMs: number;
  lifetimeMs: number;
  tint: "bubble" | "sparkle";
}

const MAX_PARTICLES = 18;
const ECO_MAX_PARTICLES = 6;
const MAX_BUBBLES = 24;
const ECO_MAX_BUBBLES = 8;

export function createUnderwaterEnvironment(rng: () => number = Math.random) {
  const corals: CoralFormation[] = [
    { id: "coral-left", xNorm: 0.14, yNorm: 0.89, scaleFactor: 0.085, hue: "coral", swayEnergy: 0, glowEnergy: 0 },
    { id: "coral-mid", xNorm: 0.52, yNorm: 0.91, scaleFactor: 0.072, hue: "teal", swayEnergy: 0, glowEnergy: 0 },
    { id: "coral-right", xNorm: 0.84, yNorm: 0.88, scaleFactor: 0.09, hue: "lavender", swayEnergy: 0, glowEnergy: 0 },
  ];

  const seaweeds: SeaweedStalk[] = [
    { id: "weed-1", xNorm: 0.08, heightFactor: 0.24, phase: 0.3, swayEnergy: 0 },
    { id: "weed-2", xNorm: 0.26, heightFactor: 0.18, phase: 1.7, swayEnergy: 0 },
    { id: "weed-3", xNorm: 0.72, heightFactor: 0.21, phase: 3.1, swayEnergy: 0 },
    { id: "weed-4", xNorm: 0.92, heightFactor: 0.26, phase: 4.4, swayEnergy: 0 },
  ];

  const particles: UnderwaterParticle[] = Array.from({ length: MAX_PARTICLES }, () => ({
    xNorm: rng(),
    yNorm: 0.08 + rng() * 0.8,
    vx: (rng() - 0.5) * 0.008,
    vy: -(0.002 + rng() * 0.005),
    sizePx: 1.4 + rng() * 1.8,
    alpha: 0.25 + rng() * 0.3,
    phase: rng() * Math.PI * 2,
  }));

  const bubbles: UnderwaterBubble[] = Array.from({ length: MAX_BUBBLES }, () => ({
    alive: false,
    xNorm: 0,
    yNorm: 0,
    vx: 0,
    vy: -0.05,
    radiusPx: 3,
    alpha: 0,
    ageMs: 0,
    lifetimeMs: 1200,
    tint: "bubble",
  }));
  let bubbleCursor = 0;
  let currentPulse = 0;

  function spawnBubble(
    xNorm: number,
    yNorm: number,
    count: number,
    isEco: boolean,
    reducedMotion: boolean,
    tint: "bubble" | "sparkle" = "bubble",
  ): void {
    const cap = isEco ? ECO_MAX_BUBBLES : MAX_BUBBLES;
    const n = reducedMotion ? Math.min(1, count) : isEco ? Math.min(2, count) : count;
    for (let i = 0; i < n; i++) {
      const b = bubbles[bubbleCursor % cap]!;
      bubbleCursor = (bubbleCursor + 1) % cap;
      b.alive = true;
      b.xNorm = Math.max(0.02, Math.min(0.98, xNorm + (rng() - 0.5) * 0.045));
      b.yNorm = Math.max(0.04, Math.min(0.96, yNorm + (rng() - 0.5) * 0.03));
      b.vx = (rng() - 0.5) * 0.012;
      b.vy = -(0.035 + rng() * 0.04);
      b.radiusPx = tint === "sparkle" ? 3.2 + rng() * 3.4 : 2.0 + rng() * 3.2;
      b.alpha = tint === "sparkle" ? 0.85 : 0.68;
      b.ageMs = 0;
      b.lifetimeMs = 900 + rng() * 700;
      b.tint = tint;
    }
  }

  function disturbWater(xNorm: number, yNorm: number, strength = 1): void {
    currentPulse = Math.min(1.4, currentPulse + 0.35 * strength);
    for (const c of corals) {
      const dist = Math.hypot(c.xNorm - xNorm, c.yNorm - yNorm);
      if (dist < 0.32) {
        const boost = (1 - dist / 0.32) * strength;
        c.swayEnergy = Math.min(1, c.swayEnergy + boost * 0.85);
        c.glowEnergy = Math.min(1, c.glowEnergy + boost * 0.9);
      }
    }
    for (const s of seaweeds) {
      const dist = Math.abs(s.xNorm - xNorm);
      if (dist < 0.25) {
        s.swayEnergy = Math.min(1, s.swayEnergy + (1 - dist / 0.25) * strength * 0.9);
      }
    }
    for (const p of particles) {
      const dist = Math.hypot(p.xNorm - xNorm, p.yNorm - yNorm);
      if (dist < 0.24 && dist > 0.001) {
        p.vx += ((p.xNorm - xNorm) / dist) * 0.012 * strength;
        p.vy += ((p.yNorm - yNorm) / dist) * 0.012 * strength;
      }
    }
  }

  function step(dtS: number, isEco: boolean, reducedMotion: boolean): void {
    const dtMs = dtS * 1000;
    currentPulse = Math.max(0, currentPulse - dtS * 0.6);

    for (const c of corals) {
      c.swayEnergy = Math.max(0, c.swayEnergy - dtS * 0.85);
      c.glowEnergy = Math.max(0, c.glowEnergy - dtS * 0.45);
    }
    for (const s of seaweeds) {
      s.swayEnergy = Math.max(0, s.swayEnergy - dtS * 0.75);
    }

    if (!reducedMotion) {
      const pCap = isEco ? ECO_MAX_PARTICLES : MAX_PARTICLES;
      for (let i = 0; i < pCap; i++) {
        const p = particles[i]!;
        p.xNorm += (p.vx + Math.sin(p.phase + p.yNorm * 6) * 0.003) * dtS;
        p.yNorm += p.vy * dtS;
        p.vx *= 0.985;
        if (p.yNorm < 0.04) {
          p.yNorm = 0.92;
          p.xNorm = rng();
        }
        if (p.xNorm < -0.02) p.xNorm = 1.02;
        else if (p.xNorm > 1.02) p.xNorm = -0.02;
      }
    }

    for (const b of bubbles) {
      if (!b.alive) continue;
      b.ageMs += dtMs;
      if (b.ageMs >= b.lifetimeMs) {
        b.alive = false;
        continue;
      }
      if (!reducedMotion) {
        b.xNorm += b.vx * dtS;
        b.yNorm += b.vy * dtS;
      }
      const baseAlpha = b.tint === "sparkle" ? 0.85 : 0.68;
      b.alpha = baseAlpha * (1 - b.ageMs / b.lifetimeMs);
    }
  }

  return {
    corals,
    seaweeds,
    particles,
    bubbles,
    getMaxParticles: (isEco: boolean) => (isEco ? ECO_MAX_PARTICLES : MAX_PARTICLES),
    getMaxBubbles: (isEco: boolean) => (isEco ? ECO_MAX_BUBBLES : MAX_BUBBLES),
    getCurrentPulse: () => currentPulse,
    spawnBubble,
    disturbWater,
    step,
  };
}
