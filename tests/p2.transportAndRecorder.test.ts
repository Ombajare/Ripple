import { describe, it, expect } from "vitest";
import {
  clampBpm,
  collectDueSteps,
  createTransportState,
  getTransportPosition,
  MAX_BPM,
  MIN_BPM,
  pauseTransport,
  resumeTransport,
  setTransportBars,
  setTransportBpm,
  startTransport,
  stepDurationS,
  stepToPosition,
  stopTransport,
  totalStepsForBars,
} from "../src/logic/transport.js";
import { createGestureRecorder, quantizeCapturedEvents } from "../src/logic/recorder.js";

describe("Phase 2 — Musical transport", () => {
  it("clamps BPM to 60..160 and computes 16th-note step durations", () => {
    expect(clampBpm(20)).toBe(MIN_BPM);
    expect(clampBpm(240)).toBe(MAX_BPM);
    expect(clampBpm(120)).toBe(120);
    expect(stepDurationS(120)).toBeCloseTo(0.125, 6); // 4 steps/beat at 2 beats/sec
    expect(stepDurationS(60)).toBeCloseTo(0.25, 6);
  });

  it("supports 1, 2, and 4 bar loops at 16 steps per bar", () => {
    expect(totalStepsForBars(1)).toBe(16);
    expect(totalStepsForBars(2)).toBe(32);
    expect(totalStepsForBars(4)).toBe(64);
    expect(stepToPosition(17, 16, 2)).toEqual({
      bar: 1,
      beat: 0,
      stepInBar: 1,
      stepInBeat: 1,
      loopStepIndex: 17,
      totalSteps: 32,
    });
  });

  it("handles start, pause, resume, and stop cleanly", () => {
    const t = createTransportState({ bpm: 120, bars: 2 }); // 0.125s/step
    startTransport(t, 1.0);
    expect(t.status).toBe("playing");

    // 0.5s later = 4 steps = beat 1, step 4
    expect(getTransportPosition(t, 1.5).loopStepIndex).toBe(4);

    pauseTransport(t, 1.5);
    expect(t.status).toBe("paused");
    expect(t.pausedAtStep).toBeCloseTo(4, 6);

    resumeTransport(t, 10.0);
    expect(t.status).toBe("playing");
    expect(getTransportPosition(t, 10.25).loopStepIndex).toBe(6);

    stopTransport(t);
    expect(t.status).toBe("stopped");
    expect(t.nextScheduleStep).toBe(0);
    expect(getTransportPosition(t, 15.0).loopStepIndex).toBe(0);
  });

  it("schedules via lookahead without duplicate steps, even across tempo changes", () => {
    const t = createTransportState({ bpm: 120, bars: 1 }); // step = 0.125s
    startTransport(t, 0);

    // First lookahead at t=0, window=0.08 -> step 0 (t=0)
    const batch1 = collectDueSteps(t, 0, 0.08);
    expect(batch1.map((s) => s.stepNumber)).toEqual([0]);

    // Overlapping call at t=0.02, window=0.08 -> nothing new yet (step 1 is at 0.125)
    const batch2 = collectDueSteps(t, 0.02, 0.08);
    expect(batch2).toEqual([]);

    // Call at t=0.06, window=0.08 (horizon=0.14) -> step 1 only, never step 0 again
    const batch3 = collectDueSteps(t, 0.06, 0.08);
    expect(batch3.map((s) => s.stepNumber)).toEqual([1]);

    // Live tempo change at t=0.10 to 60 BPM (step = 0.25s) must not re-schedule step 0 or 1
    setTransportBpm(t, 60, 0.10);
    const batch4 = collectDueSteps(t, 0.10, 0.08);
    expect(batch4).toEqual([]);
    const batch5 = collectDueSteps(t, 0.25, 0.08);
    expect(batch5.every((s) => s.stepNumber >= 2)).toBe(true);
    expect(new Set(batch5.map((s) => s.stepNumber)).size).toBe(batch5.length);

    setTransportBars(t, 4);
    expect(t.bars).toBe(4);
  });
});

describe("Phase 2 — Gesture recorder & quantization", () => {
  it("quantizes captured events to 16-step grid, preserves scale, and deduplicates same-slot jitter", () => {
    const rec = createGestureRecorder();
    rec.start(1.0);
    // At 120 BPM, stepDur = 0.125s
    rec.record({
      instrumentId: "marimba",
      xNorm: 0.25,
      yNorm: 0.5,
      freq: 293.66,
      scaleId: "raga_bhoopali",
      velocity: 0.6,
      startAudioTime: 1.13, // ~1 step
    });
    // Jittery duplicate on same instrument/step/pitch with higher velocity
    rec.record({
      instrumentId: "marimba",
      xNorm: 0.252,
      yNorm: 0.5,
      freq: 293.66,
      scaleId: "raga_bhoopali",
      velocity: 0.9,
      startAudioTime: 1.14,
    });
    // Overlapping chord/gesture on different instrument & pitch at the same step
    rec.record({
      instrumentId: "pond_synth",
      xNorm: 0.75,
      yNorm: 0.3,
      freq: 440,
      scaleId: "raga_bhoopali",
      velocity: 0.75,
      startAudioTime: 1.12,
      durationS: 0.26, // ~2 steps
    });

    const raw = rec.stop();
    expect(raw.length).toBe(3);

    const quantized = quantizeCapturedEvents(raw, {
      anchorAudioTime: 1.0,
      bpm: 120,
      bars: 1,
    });
    expect(quantized.length).toBe(2);
    const marimba = quantized.find((e) => e.instrumentId === "marimba")!;
    const synth = quantized.find((e) => e.instrumentId === "pond_synth")!;
    expect(marimba.stepIndex).toBe(1);
    expect(marimba.velocity).toBe(0.9);
    expect(marimba.scaleId).toBe("raga_bhoopali");
    expect(synth.stepIndex).toBe(1);
    expect(synth.gateSteps).toBe(2);

    rec.clear();
    expect(rec.getEvents().length).toBe(0);
  });
});
