/**
 * logic/pondEnvironment.ts — Pure environmental elements & reactions for the
 * Living Pond World: lily pads, water-lily flowers, floating leaves, and bubbles.
 *
 * Pre-allocated, deterministic-friendly, and Eco/Reduced-Motion aware.
 */

export interface LilyPad {
  id: string;
  xNorm: number;
  yNorm: number;
  radiusFactor: number;
  rotation: number;
  bobEnergy: number;
  hasFlower: boolean;
  flowerBloom: number;
}

export interface FloatingLeaf {
  xNorm: number;
  yNorm: number;
  vx: number;
  vy: number;
  angle: number;
  sizeFactor: number;
}

export interface PondBubble {
  alive: boolean;
  xNorm: number;
  yNorm: number;
  vy: number;
  radiusPx: number;
  alpha: number;
  ageMs: number;
  lifetimeMs: number;
}

const MAX_BUBBLES = 24;
const ECO_MAX_BUBBLES = 8;

export function createPondEnvironment(rng: () => number = Math.random) {
  const lilyPads: LilyPad[] = [
    { id: "pad-1", xNorm: 0.22, yNorm: 0.62, radiusFactor: 0.068, rotation: 0.4, bobEnergy: 0, hasFlower: true, flowerBloom: 0 },
    { id: "pad-2", xNorm: 0.76, yNorm: 0.56, radiusFactor: 0.072, rotation: 2.1, bobEnergy: 0, hasFlower: true, flowerBloom: 0 },
    { id: "pad-3", xNorm: 0.48, yNorm: 0.76, radiusFactor: 0.062, rotation: 4.0, bobEnergy: 0, hasFlower: false, flowerBloom: 0 },
  ];

  const leaves: FloatingLeaf[] = [
    { xNorm: 0.34, yNorm: 0.38, vx: 0.004, vy: 0.001, angle: 0.5, sizeFactor: 0.022 },
    { xNorm: 0.65, yNorm: 0.32, vx: -0.003, vy: 0.0015, angle: 1.9, sizeFactor: 0.02 },
  ];

  const bubbles: PondBubble[] = Array.from({ length: MAX_BUBBLES }, () => ({
    alive: false,
    xNorm: 0,
    yNorm: 0,
    vy: -0.04,
    radiusPx: 3,
    alpha: 0,
    ageMs: 0,
    lifetimeMs: 900,
  }));
  let bubbleCursor = 0;

  function spawnBubble(xNorm: number, yNorm: number, count: number, isEco: boolean, reducedMotion: boolean): void {
    const cap = isEco ? ECO_MAX_BUBBLES : MAX_BUBBLES;
    const n = reducedMotion ? Math.min(1, count) : isEco ? Math.min(2, count) : count;
    for (let i = 0; i < n; i++) {
      const b = bubbles[bubbleCursor % cap]!;
      bubbleCursor = (bubbleCursor + 1) % cap;
      b.alive = true;
      b.xNorm = Math.max(0.02, Math.min(0.98, xNorm + (rng() - 0.5) * 0.04));
      b.yNorm = Math.max(0.02, Math.min(0.98, yNorm + (rng() - 0.5) * 0.03));
      b.vy = -(0.025 + rng() * 0.03);
      b.radiusPx = 2.2 + rng() * 2.8;
      b.alpha = 0.7;
      b.ageMs = 0;
      b.lifetimeMs = 750 + rng() * 500;
    }
  }

  function reactToDisturbance(xNorm: number, yNorm: number, strength = 1): void {
    for (const pad of lilyPads) {
      const dist = Math.hypot(pad.xNorm - xNorm, pad.yNorm - yNorm);
      if (dist < 0.24) {
        const boost = (1 - dist / 0.24) * strength;
        pad.bobEnergy = Math.min(1, pad.bobEnergy + boost);
      }
    }
    for (const leaf of leaves) {
      const dist = Math.hypot(leaf.xNorm - xNorm, leaf.yNorm - yNorm);
      if (dist < 0.22 && dist > 0.001) {
        leaf.vx += ((leaf.xNorm - xNorm) / dist) * 0.006 * strength;
        leaf.vy += ((leaf.yNorm - yNorm) / dist) * 0.006 * strength;
      }
    }
  }

  function notifyButterflyNear(xNorm: number, yNorm: number): void {
    for (const pad of lilyPads) {
      if (!pad.hasFlower) continue;
      const dist = Math.hypot(pad.xNorm - xNorm, pad.yNorm - yNorm);
      if (dist < 0.22) {
        pad.flowerBloom = Math.min(1, pad.flowerBloom + 0.85);
      }
    }
  }

  function step(dtS: number, reducedMotion: boolean): void {
    const dtMs = dtS * 1000;
    for (const pad of lilyPads) {
      pad.bobEnergy = Math.max(0, pad.bobEnergy - dtS * 0.9);
      pad.flowerBloom = Math.max(0, pad.flowerBloom - dtS * 0.35);
    }

    if (!reducedMotion) {
      for (const leaf of leaves) {
        leaf.xNorm += leaf.vx * dtS;
        leaf.yNorm += leaf.vy * dtS;
        leaf.vx *= 0.985;
        leaf.vy *= 0.985;
        leaf.angle += 0.06 * dtS;
        if (leaf.xNorm < -0.05) leaf.xNorm = 1.05;
        else if (leaf.xNorm > 1.05) leaf.xNorm = -0.05;
        if (leaf.yNorm < 0.1) leaf.yNorm = 0.88;
        else if (leaf.yNorm > 0.9) leaf.yNorm = 0.12;
      }
    }

    for (const b of bubbles) {
      if (!b.alive) continue;
      b.ageMs += dtMs;
      if (b.ageMs >= b.lifetimeMs) {
        b.alive = false;
        continue;
      }
      b.yNorm += b.vy * dtS;
      b.alpha = 0.7 * (1 - b.ageMs / b.lifetimeMs);
    }
  }

  return {
    lilyPads,
    leaves,
    bubbles,
    spawnBubble,
    reactToDisturbance,
    notifyButterflyNear,
    step,
  };
}
