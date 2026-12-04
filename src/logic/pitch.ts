/**
 * logic/pitch.ts — Pure musical scale quantization and MIDI/frequency conversion.
 */

import type { ScalePreset } from "../scales.js";

/**
 * Converts a MIDI note number (69 = A4 = 440 Hz) to frequency in Hz.
 */
export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Expands a scale preset across its configured octaves into an ordered list of MIDI notes.
 */
export function getScaleMidiNotes(scale: ScalePreset): number[] {
  const notes: number[] = [];
  for (let oct = 0; oct < scale.octaves; oct++) {
    for (const semi of scale.semitones) {
      notes.push(scale.rootMidi + oct * 12 + semi);
    }
  }
  return notes;
}

/**
 * Maps a normalized horizontal coordinate (0..1) to the nearest quantized frequency in `scale`.
 */
export function xToFreq(xNorm: number, scale: ScalePreset): number {
  const notes = getScaleMidiNotes(scale);
  if (notes.length === 0) return midiToFreq(scale.rootMidi);
  const clamped = Number.isFinite(xNorm) ? Math.max(0, Math.min(1, xNorm)) : 0;
  const idx = Math.max(0, Math.min(notes.length - 1, Math.round(clamped * (notes.length - 1))));
  return midiToFreq(notes[idx]!);
}

/**
 * Maps a MIDI note number to the nearest normalized horizontal coordinate (0..1) in `scale`.
 */
export function noteToXNorm(midi: number, scale: ScalePreset): number {
  const notes = getScaleMidiNotes(scale);
  if (notes.length <= 1) return 0;
  if (!Number.isFinite(midi)) return 0;

  let bestIdx = 0;
  let bestDist = Math.abs(notes[0]! - midi);
  for (let i = 1; i < notes.length; i++) {
    const dist = Math.abs(notes[i]! - midi);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx / (notes.length - 1);
}
