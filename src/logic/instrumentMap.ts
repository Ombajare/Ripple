/**
 * instrumentMap.ts — Character ↔ instrument mapping and ear-safety invariants.
 *
 * Each cartoon character always plays the same instrument (consistency helps toddlers
 * learn the association). Every instrument has a fundamental range and a low-pass
 * ceiling so no partial lands in the shrill region above ~4.2 kHz.
 */

export type CharacterId = "frog" | "duck" | "fish" | "turtle" | "ladybug" | "butterfly";
export type InstrumentId =
  | "xylophone"
  | "kazoo"
  | "marimba"
  | "drum"
  | "glockenspiel"
  | "musicbox";
export type SurpriseId = "slideWhistle" | "trombone" | "bikeHorn" | "squeak" | "boing";

export const CHARACTER_IDS: readonly CharacterId[] = [
  "frog",
  "duck",
  "fish",
  "turtle",
  "ladybug",
  "butterfly",
];

export const SURPRISE_IDS: readonly SurpriseId[] = [
  "slideWhistle",
  "trombone",
  "bikeHorn",
  "squeak",
  "boing",
];

export const CHARACTER_INSTRUMENT: Readonly<Record<CharacterId, InstrumentId>> = {
  frog: "xylophone",
  duck: "kazoo",
  fish: "marimba",
  turtle: "drum",
  ladybug: "glockenspiel",
  butterfly: "musicbox",
};

export interface InstrumentSpec {
  /** Octaves to shift the scale note before folding into [minHz, maxHz]. */
  octaveShift: number;
  minHz: number;
  maxHz: number;
  /** Per-voice low-pass ceiling in Hz (always ≤ SAFE_LOWPASS_HZ). */
  lowpassHz: number;
  /** Peak gain before the master limiter (0..1). */
  peakGain: number;
  /** Highest partial as a multiple of the fundamental that the recipe uses. */
  maxPartialRatio: number;
  /** Approximate sounding length in seconds. */
  durationS: number;
}

/** No fundamental or partial should sit above this frequency. */
export const SAFE_PARTIAL_HZ = 4200;
export const SAFE_LOWPASS_HZ = 4000;

export const INSTRUMENT_SPECS: Readonly<Record<InstrumentId, InstrumentSpec>> = {
  xylophone: { octaveShift: 0, minHz: 260, maxHz: 1300, lowpassHz: 3800, peakGain: 0.3, maxPartialRatio: 3, durationS: 0.9 },
  kazoo: { octaveShift: 0, minHz: 220, maxHz: 700, lowpassHz: 3000, peakGain: 0.16, maxPartialRatio: 5, durationS: 0.42 },
  marimba: { octaveShift: -1, minHz: 110, maxHz: 500, lowpassHz: 2500, peakGain: 0.26, maxPartialRatio: 4, durationS: 1.1 },
  drum: { octaveShift: -2, minHz: 70, maxHz: 190, lowpassHz: 1800, peakGain: 0.45, maxPartialRatio: 1, durationS: 0.5 },
  glockenspiel: { octaveShift: 1, minHz: 520, maxHz: 1000, lowpassHz: 3800, peakGain: 0.22, maxPartialRatio: 2.76, durationS: 1.4 },
  musicbox: { octaveShift: 1, minHz: 520, maxHz: 1300, lowpassHz: 3800, peakGain: 0.22, maxPartialRatio: 3, durationS: 1.2 },
};

export interface SurpriseSpec {
  lowpassHz: number;
  peakGain: number;
  /** Highest frequency the recipe sweeps to. */
  maxHz: number;
  durationS: number;
}

export const SURPRISE_SPECS: Readonly<Record<SurpriseId, SurpriseSpec>> = {
  slideWhistle: { lowpassHz: 3500, peakGain: 0.22, maxHz: 1650, durationS: 0.65 },
  trombone: { lowpassHz: 1800, peakGain: 0.2, maxHz: 440, durationS: 1.0 },
  bikeHorn: { lowpassHz: 2200, peakGain: 0.14, maxHz: 500, durationS: 0.6 },
  squeak: { lowpassHz: 3800, peakGain: 0.22, maxHz: 1600, durationS: 0.5 },
  boing: { lowpassHz: 2600, peakGain: 0.32, maxHz: 450, durationS: 0.7 },
};

/** Shift a frequency by whole octaves until it sits inside [minHz, maxHz]. */
export function foldIntoRange(freq: number, minHz: number, maxHz: number): number {
  if (!Number.isFinite(freq) || freq <= 0) return minHz;
  let f = freq;
  let guard = 0;
  while (f < minHz && guard++ < 16) f *= 2;
  while (f > maxHz && guard++ < 32) f /= 2;
  return Math.max(minHz, Math.min(maxHz, f));
}

export function instrumentFundamental(freq: number, spec: InstrumentSpec): number {
  return foldIntoRange(freq * Math.pow(2, spec.octaveShift), spec.minHz, spec.maxHz);
}

/** Pick a surprise sound at random, never the same one twice in a row. */
export function pickSurprise(rng: () => number, last: SurpriseId | null): SurpriseId {
  const pool = SURPRISE_IDS.filter((id) => id !== last);
  return pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))]!;
}

/** Pick a character at random, avoiding the most recent ones so variety stays high. */
export function pickCharacter(
  rng: () => number,
  recent: readonly CharacterId[],
): CharacterId {
  const pool = CHARACTER_IDS.filter((id) => !recent.includes(id));
  const source = pool.length > 0 ? pool : CHARACTER_IDS;
  return source[Math.min(source.length - 1, Math.floor(rng() * source.length))]!;
}
