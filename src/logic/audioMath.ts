/**
 * logic/audioMath.ts — Pure functions for audio gain mapping, loudness budget, and voice-pool bookkeeping.
 */

export interface VoiceSlotMeta {
  alive: boolean;
  bornAt: number;
}

export interface ManagedVoiceSlot<TNodes = unknown> extends VoiceSlotMeta {
  generation: number;
  nodes: TNodes | null;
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

export function velocityToVolume(
  normalizedSpeed: number | null,
  isDrag: boolean,
  volumeMin: number,
  volumeDefault: number,
  volumeMax: number,
  dragSpeedFloor: number,
  dragSpeedCeiling: number,
): number {
  if (!isDrag || normalizedSpeed === null || !Number.isFinite(normalizedSpeed)) {
    return volumeDefault;
  }
  const span = dragSpeedCeiling - dragSpeedFloor;
  const t = span > 0 ? Math.max(0, Math.min(1, (normalizedSpeed - dragSpeedFloor) / span)) : 0;
  return volumeMin + t * (volumeMax - volumeMin);
}

export interface LoudnessBudget {
  singleTapPeakLinear: number;
  singleTapPeakDb: number;
  slowDragPeakDb: number;
  fastDragPeakDb: number;
  twentyFourMaxRmsLinear: number;
  twentyFourMaxRmsDb: number;
  limiterThresholdDb: number;
  headroomBelowLimiterDb: number;
}

export function calculateLoudnessBudget(params: {
  maxVoices: number;
  peakGain: number;
  osc2TriangleAtten: number;
  masterGainDefault: number;
  volumeMin: number;
  volumeDefault: number;
  volumeMax: number;
  limiterThresholdDb: number;
}): LoudnessBudget {
  const oscPeak = 1 + params.osc2TriangleAtten;
  const oscRms = Math.sqrt(0.5 + (params.osc2TriangleAtten * params.osc2TriangleAtten) / 3);
  const toDb = (x: number) => 20 * Math.log10(Math.max(1e-9, x));

  const singleTapPeakLinear =
    oscPeak * params.peakGain * params.volumeDefault * params.masterGainDefault;
  const slowDragPeakLinear =
    oscPeak * params.peakGain * params.volumeMin * params.masterGainDefault;
  const fastDragPeakLinear =
    oscPeak * params.peakGain * params.volumeMax * params.masterGainDefault;
  const twentyFourMaxRmsLinear =
    Math.sqrt(params.maxVoices) *
    oscRms *
    params.peakGain *
    params.volumeMax *
    params.masterGainDefault;
  const twentyFourMaxRmsDb = toDb(twentyFourMaxRmsLinear);

  return {
    singleTapPeakLinear,
    singleTapPeakDb: toDb(singleTapPeakLinear),
    slowDragPeakDb: toDb(slowDragPeakLinear),
    fastDragPeakDb: toDb(fastDragPeakLinear),
    twentyFourMaxRmsLinear,
    twentyFourMaxRmsDb,
    limiterThresholdDb: params.limiterThresholdDb,
    headroomBelowLimiterDb: params.limiterThresholdDb - twentyFourMaxRmsDb,
  };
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

export function activateVoiceSlot<TNodes>(
  slot: ManagedVoiceSlot<TNodes>,
  nodes: TNodes,
  bornAt: number,
): number {
  slot.generation += 1;
  slot.nodes = nodes;
  slot.alive = true;
  slot.bornAt = bornAt;
  return slot.generation;
}

export function releaseVoiceSlot<TNodes>(
  slot: ManagedVoiceSlot<TNodes>,
  expectedNodes: TNodes,
  expectedGeneration: number,
): boolean {
  if (slot.generation !== expectedGeneration || slot.nodes !== expectedNodes) {
    return false;
  }
  slot.alive = false;
  slot.nodes = null;
  return true;
}
