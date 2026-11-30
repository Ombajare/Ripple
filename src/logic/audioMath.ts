/**
 * logic/audioMath.ts — Pure functions for audio gain mapping and voice-pool bookkeeping.
 */

export interface VoiceSlotMeta {
  alive: boolean;
  bornAt: number;
}

export type VoiceAcquireDecision =
  | { kind: "reuse"; index: number }
  | { kind: "grow" }
  | { kind: "evict"; index: number };

export function speedToVolume(
  speed: number,
  volumeMin: number,
  volumeMax: number,
  speedScale: number,
): number {
  const v = volumeMin + speed * speedScale;
  return v < volumeMin ? volumeMin : v > volumeMax ? volumeMax : v;
}

export function selectVoiceSlot(
  pool: readonly VoiceSlotMeta[],
  maxVoices: number,
): VoiceAcquireDecision {
  for (let i = 0; i < pool.length; i++) {
    if (!pool[i]!.alive) {
      return { kind: "reuse", index: i };
    }
  }

  if (pool.length < maxVoices) {
    return { kind: "grow" };
  }

  let oldestIdx = 0;
  for (let i = 1; i < pool.length; i++) {
    if (pool[i]!.bornAt < pool[oldestIdx]!.bornAt) {
      oldestIdx = i;
    }
  }
  return { kind: "evict", index: oldestIdx };
}
