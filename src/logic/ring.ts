/**
 * logic/ring.ts — Pure math for ring expansion and alpha fade curves.
 */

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

export function computeRingAlpha(
  t: number,
  elapsedMs: number,
  isSoftSpawn: boolean,
  reducedMotion: boolean,
  softAttackMs: number,
): number {
  let alpha = computeLegacyRingFade(t);

  if (isSoftSpawn) {
    const softRamp = Math.min(1, elapsedMs / softAttackMs);
    alpha *= softRamp;
    if (reducedMotion) alpha *= 0.75;
  }

  return alpha;
}
