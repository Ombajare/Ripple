/**
 * sfxGate.ts — Rate limiter for character sounds.
 *
 * Toddlers hit the screen with whole hands. Without a limit, character sounds
 * pile into noise. Taps the gate refuses fall back to the soft base note.
 */

export interface SfxGate {
  tryAcquire(nowMs: number): boolean;
  reset(): void;
}

export function createSfxGate(maxPerSecond: number, minGapMs: number): SfxGate {
  const stamps: number[] = [];
  return {
    tryAcquire(nowMs: number): boolean {
      while (stamps.length > 0 && nowMs - stamps[0]! >= 1000) stamps.shift();
      if (stamps.length >= maxPerSecond) return false;
      const last = stamps[stamps.length - 1];
      if (last !== undefined && nowMs - last < minGapMs) return false;
      stamps.push(nowMs);
      return true;
    },
    reset(): void {
      stamps.length = 0;
    },
  };
}
