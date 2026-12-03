/**
 * surprise.ts — Counts character taps and says when a bigger "surprise" moment is due
 * (every `minTaps`..`maxTaps` taps, chosen at random each time).
 */

export interface SurpriseCounter {
  /** Register one character tap; returns true when a surprise should happen now. */
  onTap(): boolean;
  reset(): void;
}

export function createSurpriseCounter(
  minTaps: number,
  maxTaps: number,
  rng: () => number = Math.random,
): SurpriseCounter {
  const lo = Math.max(1, Math.floor(minTaps));
  const hi = Math.max(lo, Math.floor(maxTaps));
  const nextThreshold = (): number => lo + Math.floor(rng() * (hi - lo + 1));

  let count = 0;
  let threshold = nextThreshold();

  return {
    onTap(): boolean {
      count++;
      if (count >= threshold) {
        count = 0;
        threshold = nextThreshold();
        return true;
      }
      return false;
    },
    reset(): void {
      count = 0;
      threshold = nextThreshold();
    },
  };
}
