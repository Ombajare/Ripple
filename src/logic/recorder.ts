/**
 * logic/recorder.ts — Gesture capture & 16-step grid quantization for Ripple Studio.
 *
 * Limitations of live pointer interaction data:
 * - Pond taps trigger sound immediately on `pointerdown`, so note duration (`durationS`)
 *   is not always available at attack time unless updated on `pointerup` or omitted.
 * - Drag gestures emit throttled events every ~95 ms; rapid drags across the same
 *   quantized grid slot & pitch are deduplicated to keep loops clean and musical.
 */

import type { InstrumentId } from "./instrumentMap.js";
import { stepDurationS, STEPS_PER_BAR, totalStepsForBars, type LoopBars } from "./transport.js";

export type StudioVoiceId = InstrumentId | "pond_synth";

export interface CapturedGestureEvent {
  id: number;
  pointerId?: number;
  instrumentId: StudioVoiceId;
  xNorm: number;
  yNorm: number;
  freq: number;
  scaleId: string;
  velocity: number;
  startAudioTime: number;
  durationS?: number;
}

export interface QuantizedStepEvent {
  stepIndex: number;
  instrumentId: StudioVoiceId;
  xNorm: number;
  yNorm: number;
  freq: number;
  scaleId: string;
  velocity: number;
  gateSteps: number;
}

export interface QuantizeOptions {
  anchorAudioTime: number;
  bpm: number;
  bars: LoopBars;
  stepsPerBar?: number;
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5);

/**
 * Quantizes raw captured gesture events onto the 16-step loop grid.
 * Deduplicates collisions on the same `(instrumentId, stepIndex, xNormBucket)`
 * while preserving overlapping gestures on different instruments, pitches, or steps.
 */
export function quantizeCapturedEvents(
  events: readonly CapturedGestureEvent[],
  options: QuantizeOptions,
): QuantizedStepEvent[] {
  const stepsPerBar = options.stepsPerBar ?? STEPS_PER_BAR;
  const totalSteps = totalStepsForBars(options.bars, stepsPerBar);
  const stepDur = stepDurationS(options.bpm);

  const deduped = new Map<string, QuantizedStepEvent>();

  for (const ev of events) {
    const offsetS = Math.max(0, ev.startAudioTime - options.anchorAudioTime);
    const rawStep = Math.round(offsetS / stepDur);
    const stepIndex = ((rawStep % totalSteps) + totalSteps) % totalSteps;
    const xNorm = clamp01(ev.xNorm);
    const yNorm = clamp01(ev.yNorm);
    const gateSteps =
      ev.durationS !== undefined && Number.isFinite(ev.durationS) && ev.durationS > 0
        ? Math.max(1, Math.min(totalSteps, Math.round(ev.durationS / stepDur)))
        : 1;

    // Bucket xNorm to ~1% resolution so overlapping chords/different notes survive
    // while jittery drag duplicates on the same note & step collapse cleanly.
    const pitchBucket = Math.round(xNorm * 100);
    const key = `${ev.instrumentId}:${stepIndex}:${pitchBucket}`;

    const existing = deduped.get(key);
    const nextVelocity = clamp01(ev.velocity);
    if (!existing || nextVelocity >= existing.velocity) {
      deduped.set(key, {
        stepIndex,
        instrumentId: ev.instrumentId,
        xNorm,
        yNorm,
        freq: ev.freq,
        scaleId: ev.scaleId,
        velocity: nextVelocity,
        gateSteps,
      });
    }
  }

  return Array.from(deduped.values()).sort((a, b) => a.stepIndex - b.stepIndex);
}

export function createGestureRecorder() {
  let recording = false;
  let startAudioTime = 0;
  let seq = 0;
  const events: CapturedGestureEvent[] = [];

  return {
    isRecording(): boolean {
      return recording;
    },

    getStartAudioTime(): number {
      return startAudioTime;
    },

    start(audioTime: number): void {
      recording = true;
      startAudioTime = audioTime;
      events.length = 0;
    },

    stop(): readonly CapturedGestureEvent[] {
      recording = false;
      return events.slice();
    },

    clear(): void {
      events.length = 0;
    },

    getEvents(): readonly CapturedGestureEvent[] {
      return events.slice();
    },

    record(input: Omit<CapturedGestureEvent, "id">): CapturedGestureEvent | null {
      if (!recording) return null;
      const ev: CapturedGestureEvent = { ...input, id: ++seq };
      events.push(ev);
      return ev;
    },

    updateDuration(pointerId: number, endAudioTime: number): void {
      for (let i = events.length - 1; i >= 0; i--) {
        const ev = events[i]!;
        if (ev.pointerId === pointerId && ev.durationS === undefined) {
          ev.durationS = Math.max(0.02, endAudioTime - ev.startAudioTime);
          break;
        }
      }
    },

    toQuantizedSteps(options: Omit<QuantizeOptions, "anchorAudioTime">): QuantizedStepEvent[] {
      return quantizeCapturedEvents(events, {
        ...options,
        anchorAudioTime: startAudioTime,
      });
    },
  };
}
