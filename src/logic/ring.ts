/**
 * logic/ring.ts — Pure math for ring expansion, alpha fade curves, and crossing evaluation.
 */

export type RingFadeCurve = "legacy" | "v2";

export interface CrossableRing {
  id: number;
  x: number;
  y: number;
  radius: number;
  freq: number;
  alpha: number;
  crossedWith: Set<number>;
}

export function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - t, 4);
}

/**
 * Legacy ring fade curve: (1 - t) * sin(pi * min(4t, 1)).
 * Hits ~0 at t = 0.25 and stays <= 0 thereafter.
 */
export function computeLegacyRingFade(t: number): number {
  return (1 - t) * Math.sin(Math.PI * Math.min(t * 4, 1));
}

/**
 * V2 ring fade curve: quarter-sine attack (t = 0 -> 0.25) followed by
 * linear decay to 0 at t = 1.0, keeping rings visible across their full 4-6s life.
 */
export function computeV2RingFade(t: number): number {
  if (t <= 0 || t >= 1) return 0;
  return (1 - t) * Math.sin((Math.PI / 2) * Math.min(t * 4, 1));
}

export function computeRingAlpha(
  t: number,
  elapsedMs: number,
  isSoftSpawn: boolean,
  reducedMotion: boolean,
  softAttackMs: number,
  curve: RingFadeCurve = "legacy",
): number {
  let alpha = curve === "v2" ? computeV2RingFade(t) : computeLegacyRingFade(t);

  if (isSoftSpawn) {
    const softRamp = Math.min(1, elapsedMs / softAttackMs);
    alpha *= softRamp;
    if (reducedMotion) alpha *= 0.75;
  }

  return alpha;
}

/**
 * Evaluates crossings between visible rings. Only marks a pair as crossed
 * when `tryPlayCrossing` returns true (the sound actually played).
 */
export function evaluateRingCrossings<T extends CrossableRing>(
  rings: readonly T[],
  minVisibleAlpha: number,
  tryPlayCrossing: (rA: T, rB: T, dist: number, dx: number, dy: number) => boolean,
): number {
  let triggeredCount = 0;
  const count = rings.length;

  for (let i = 0; i < count; i++) {
    const rA = rings[i]!;
    if (rA.alpha <= minVisibleAlpha) continue;

    for (let j = i + 1; j < count; j++) {
      const rB = rings[j]!;
      if (rB.alpha <= minVisibleAlpha) continue;
      if (rA.crossedWith.has(rB.id)) continue;

      const dx = rA.x - rB.x;
      const dy = rA.y - rB.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 0.001) continue;

      if (dist <= rA.radius + rB.radius && dist >= Math.abs(rA.radius - rB.radius)) {
        if (tryPlayCrossing(rA, rB, dist, dx, dy)) {
          rA.crossedWith.add(rB.id);
          rB.crossedWith.add(rA.id);
          triggeredCount++;
        }
      }
    }
  }

  return triggeredCount;
}
