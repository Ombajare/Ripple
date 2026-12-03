/**
 * characterPool.ts — Fixed-size pool of on-screen cartoon characters plus their
 * pure animation curves. No DOM or canvas access, so it is fully unit-testable.
 */

import type { CharacterId } from "./instrumentMap.js";

export type CharacterAnim = "pop" | "surprise" | "peek";

export interface CharacterSprite {
  alive: boolean;
  /** True once the sprite has been told to leave early (it fades out quickly). */
  leaving: boolean;
  seq: number;
  kind: CharacterId;
  anim: CharacterAnim;
  x: number;
  y: number;
  bornAt: number;
  lifetimeMs: number;
  /** Size multiplier on top of the base sprite size. */
  scale: number;
  /** +1 or -1: mirror horizontally for variety. */
  flip: 1 | -1;
}

export interface CharacterPose {
  scale: number;
  alpha: number;
  /** Rotation in radians. */
  rotation: number;
  /** Vertical offset as a fraction of sprite size (negative = up). */
  dy: number;
}

export const LIFETIME_MS: Readonly<Record<CharacterAnim, number>> = {
  pop: 2600,
  surprise: 3200,
  peek: 3400,
};

/** Extra slots so characters that are leaving can finish fading while new ones appear. */
const SPARE_SLOTS = 3;
const LEAVE_FADE_MS = 260;
const FADE_OUT_MS = 450;

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = t - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Pure animation curve. With `reduced` motion there is no overshoot, wobble or flip:
 * the character simply fades and grows in gently and fades out.
 */
export function characterPose(
  elapsedMs: number,
  lifetimeMs: number,
  anim: CharacterAnim,
  reduced: boolean,
): CharacterPose {
  const remaining = lifetimeMs - elapsedMs;
  const fadeOut = clamp01(remaining / (anim === "pop" ? FADE_OUT_MS : FADE_OUT_MS + 150));
  const fadeIn = clamp01(elapsedMs / 140);
  const alpha = Math.min(fadeIn, fadeOut);

  if (reduced) {
    const grow = clamp01(elapsedMs / 300);
    return { scale: 0.85 + 0.15 * grow, alpha, rotation: 0, dy: 0 };
  }

  if (anim === "surprise") {
    const t = clamp01(elapsedMs / 750);
    const rotation = Math.PI * 2 * easeInOut(t);
    const hop = Math.sin(Math.PI * t);
    const settle = 1 + 0.03 * Math.sin(elapsedMs * 0.006) * (t >= 1 ? 1 : 0);
    return { scale: (0.7 + 0.3 * easeOutBack(clamp01(elapsedMs / 380)) + 0.3 * hop) * settle, alpha, rotation, dy: -0.35 * hop };
  }

  if (anim === "peek") {
    const rise = easeOutBack(clamp01(elapsedMs / 520));
    return {
      scale: 0.9,
      alpha,
      rotation: Math.sin(elapsedMs * 0.008) * 0.18 * clamp01(elapsedMs / 520),
      dy: 0.5 * (1 - rise),
    };
  }

  // pop
  const grow = easeOutBack(clamp01(elapsedMs / 380));
  const wobbleDecay = Math.max(0, 1 - elapsedMs / 1500);
  return {
    scale: Math.max(0.01, grow) * (1 + 0.03 * Math.sin(elapsedMs * 0.006)),
    alpha,
    rotation: Math.sin(elapsedMs * 0.012) * 0.09 * wobbleDecay,
    dy: 0,
  };
}

export interface SpawnParams {
  kind: CharacterId;
  anim: CharacterAnim;
  x: number;
  y: number;
  scale?: number;
  flip?: 1 | -1;
}

export interface CharacterPool {
  spawn(p: SpawnParams, nowMs: number): CharacterSprite;
  /** Mark finished sprites dead. Call once per frame before drawing. */
  update(nowMs: number): void;
  forEachAlive(fn: (s: CharacterSprite) => void): void;
  /** Characters that are not already leaving. */
  liveCount(): number;
  setCapacity(n: number): void;
  clear(): void;
}

export function createCharacterPool(initialCapacity: number): CharacterPool {
  let capacity = Math.max(1, Math.floor(initialCapacity));
  const sprites: CharacterSprite[] = [];
  let seq = 0;

  function blank(): CharacterSprite {
    return {
      alive: false,
      leaving: false,
      seq: 0,
      kind: "frog",
      anim: "pop",
      x: 0,
      y: 0,
      bornAt: 0,
      lifetimeMs: 0,
      scale: 1,
      flip: 1,
    };
  }

  function acquire(): CharacterSprite {
    // 1. Free slot
    for (const s of sprites) if (!s.alive) return s;
    // 2. Grow while under the hard ceiling (capacity + spare slots)
    if (sprites.length < capacity + SPARE_SLOTS) {
      const s = blank();
      sprites.push(s);
      return s;
    }
    // 3. Recycle the oldest sprite (rare: all slots busy)
    let oldest = sprites[0]!;
    for (const s of sprites) if (s.bornAt < oldest.bornAt) oldest = s;
    return oldest;
  }

  function liveCount(): number {
    let n = 0;
    for (const s of sprites) if (s.alive && !s.leaving) n++;
    return n;
  }

  return {
    spawn(p: SpawnParams, nowMs: number): CharacterSprite {
      // Over capacity: ask the oldest non-leaving sprite to fade out quickly.
      while (liveCount() >= capacity) {
        let oldest: CharacterSprite | null = null;
        for (const s of sprites) {
          if (s.alive && !s.leaving && (oldest === null || s.bornAt < oldest.bornAt)) oldest = s;
        }
        if (!oldest) break;
        oldest.leaving = true;
        oldest.lifetimeMs = nowMs - oldest.bornAt + LEAVE_FADE_MS;
      }
      const s = acquire();
      s.alive = true;
      s.leaving = false;
      s.seq = ++seq;
      s.kind = p.kind;
      s.anim = p.anim;
      s.x = p.x;
      s.y = p.y;
      s.bornAt = nowMs;
      s.lifetimeMs = LIFETIME_MS[p.anim];
      s.scale = p.scale ?? 1;
      s.flip = p.flip ?? 1;
      return s;
    },
    update(nowMs: number): void {
      for (const s of sprites) {
        if (s.alive && nowMs - s.bornAt >= s.lifetimeMs) s.alive = false;
      }
    },
    forEachAlive(fn: (s: CharacterSprite) => void): void {
      for (const s of sprites) if (s.alive) fn(s);
    },
    liveCount,
    setCapacity(n: number): void {
      capacity = Math.max(1, Math.floor(n));
    },
    clear(): void {
      for (const s of sprites) {
        s.alive = false;
        s.leaving = false;
      }
    },
  };
}
