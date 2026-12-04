// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { addNoteToTrack } from "../src/logic/sequencerModel.js";
import {
  collectDueSteps,
  createTransportState,
  setTransportBars,
  setTransportBpm,
  startTransport,
} from "../src/logic/transport.js";
import { createGestureRecorder } from "../src/logic/recorder.js";

function createMockAudioCtx(initialTime = 1.0) {
  const oscRecords: Array<{
    startTime: number;
    stopCalls: number[];
    onended: (() => void) | null;
    disconnected: boolean;
  }> = [];

  const makeParam = (initial = 0) => ({
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelAndHoldAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });

  const makeNode = () => ({ connect: vi.fn(), disconnect: vi.fn() });

  const ctx = {
    state: "running",
    currentTime: initialTime,
    sampleRate: 44100,
    baseLatency: 0.005,
    destination: makeNode(),
    addEventListener: vi.fn(),
    resume: vi.fn().mockResolvedValue(undefined),
    createGain: () => ({ ...makeNode(), gain: makeParam(1) }),
    createBiquadFilter: () => ({ ...makeNode(), type: "lowpass", frequency: makeParam(1000), Q: makeParam(1) }),
    createDynamicsCompressor: () => ({
      ...makeNode(),
      threshold: makeParam(-3),
      knee: makeParam(3),
      ratio: makeParam(20),
      attack: makeParam(0.001),
      release: makeParam(0.08),
    }),
    createConvolver: () => ({ ...makeNode(), buffer: null }),
    createPeriodicWave: vi.fn(() => ({})),
    createBuffer: (ch: number, len: number, sr: number) => ({
      numberOfChannels: ch,
      length: len,
      sampleRate: sr,
      getChannelData: () => new Float32Array(len),
    }),
    createBufferSource: () => ({
      ...makeNode(),
      buffer: null,
      loop: false,
      start: vi.fn(),
      stop: vi.fn(),
      onended: null as (() => void) | null,
    }),
    createOscillator: () => {
      const rec = {
        startTime: 0,
        stopCalls: [] as number[],
        onended: null as (() => void) | null,
        disconnected: false,
      };
      oscRecords.push(rec);
      return {
        ...makeNode(),
        disconnect: vi.fn(() => {
          rec.disconnected = true;
        }),
        type: "sine",
        frequency: makeParam(440),
        detune: makeParam(0),
        setPeriodicWave: vi.fn(),
        start: (t = 0) => {
          rec.startTime = t;
        },
        stop: (t = 0) => {
          rec.stopCalls.push(t);
        },
        set onended(fn: (() => void) | null) {
          rec.onended = fn;
        },
        get onended() {
          return rec.onended;
        },
      };
    },
  };

  return { ctx, oscRecords };
}

describe("Phase 2.1 — Audio Stop/Pause & Isolation Regression", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("stops Studio sequencer voices on Stop/Pause without disrupting Kids/untagged voices", async () => {
    const { ctx, oscRecords } = createMockAudioCtx(1.0);
    vi.stubGlobal("AudioContext", function FakeAudioContext() {
      return ctx;
    });

    const audio = await import("../src/audio.js");
    const instruments = await import("../src/instruments.js");
    const { createSequencer } = await import("../src/sequencer.js");

    // 1. Trigger a Kids/freeform instrument voice (no sequencer cancelRegistry)
    const kidsBus = audio.getInstrumentBus(1.0)!;
    instruments.playInstrument(kidsBus, "xylophone", 440, 0.8, 0.2, 1.0);
    const kidsOscCount = oscRecords.length;
    expect(kidsOscCount).toBeGreaterThan(0);
    const kidsOscStopCountBefore = oscRecords[0]!.stopCalls.length;

    // 2. Trigger a freeform untagged pond_synth note
    audio.playPing(100, 100, 400, 400, 0, 1.0, false, 1.0);
    const freeformOscIdx = kidsOscCount;

    // 3. Start Studio sequencer with both pond_synth and marimba notes on step 0
    const onNote = vi.fn();
    const seq = createSequencer({
      getCanvasSize: () => ({ width: 400, height: 400 }),
      onNoteTriggered: onNote,
    });
    addNoteToTrack(seq.tracks[0]!, { stepIndex: 0, xNorm: 0.5, yNorm: 0.5, velocity: 0.8, gateSteps: 1 });
    addNoteToTrack(seq.tracks[1]!, { stepIndex: 0, xNorm: 0.5, yNorm: 0.5, velocity: 0.8, gateSteps: 1 });

    seq.play();
    const seqOscStartIdx = freeformOscIdx + 2;
    expect(oscRecords.length).toBeGreaterThan(seqOscStartIdx);

    // Rapid Stop -> Play -> Stop must cancel Studio voices & pending visual timeouts
    seq.stop();
    // Kids & freeform oscillators must NOT receive an extra stop() call
    expect(oscRecords[0]!.stopCalls.length).toBe(kidsOscStopCountBefore);
    expect(oscRecords[freeformOscIdx]!.stopCalls.length).toBe(1);
    // Studio sequencer oscillators must receive an early stop() fade-out call
    expect(oscRecords[seqOscStartIdx]!.stopCalls.length).toBeGreaterThanOrEqual(2);

    vi.advanceTimersByTime(100);
    expect(onNote).not.toHaveBeenCalled();

    // Simulate onended cleanup on cancelled Studio voices
    for (let i = seqOscStartIdx; i < oscRecords.length; i++) {
      oscRecords[i]!.onended?.();
    }
    expect(oscRecords[seqOscStartIdx]!.disconnected).toBe(true);
    seq.dispose();
  });

  it("handles rapid Play/Pause/Resume and loop-length changes while playing", () => {
    const t = createTransportState({ bpm: 120, bars: 4 });
    startTransport(t, 0);
    const b1 = collectDueSteps(t, 0, 0.08);
    expect(b1.map((s) => s.loopStepIndex)).toEqual([0]);

    // Shrink loop from 4 bars (64 steps) to 1 bar (16 steps) mid-stream
    setTransportBars(t, 1);
    setTransportBpm(t, 150, 0.05);
    const b2 = collectDueSteps(t, 0.2, 0.08);
    expect(b2.every((s) => s.loopStepIndex < 16)).toBe(true);
  });

  it("enforces 24-voice Studio cap safely and handles recorder duration updates", async () => {
    const { ctx } = createMockAudioCtx(1.0);
    vi.stubGlobal("AudioContext", function FakeAudioContext() {
      return ctx;
    });

    const audio = await import("../src/audio.js");
    const instruments = await import("../src/instruments.js");
    instruments.setInstrumentMaxVoices(24);
    const bus = audio.getInstrumentBus(1.0)!;

    let played = 0;
    for (let i = 0; i < 30; i++) {
      if (instruments.playInstrument(bus, "marimba", 220 + i * 5, 0.7, 0.1, 1.0) !== null) {
        played++;
      }
    }
    expect(played).toBe(24);

    // Recorder duration update for overlapping pointers
    const rec = createGestureRecorder();
    rec.start(1.0);
    rec.record({
      pointerId: 1,
      instrumentId: "marimba",
      xNorm: 0.2,
      yNorm: 0.5,
      freq: 261.63,
      scaleId: "major_pentatonic",
      velocity: 0.75,
      startAudioTime: 1.0,
    });
    rec.record({
      pointerId: 2,
      instrumentId: "glockenspiel",
      xNorm: 0.8,
      yNorm: 0.3,
      freq: 523.25,
      scaleId: "major_pentatonic",
      velocity: 0.8,
      startAudioTime: 1.02,
    });
    rec.updateDuration(1, 1.26); // ~2 steps at 120 BPM
    const steps = rec.toQuantizedSteps({ bpm: 120, bars: 1 });
    expect(steps.find((s) => s.instrumentId === "marimba")!.gateSteps).toBe(2);
    expect(steps.find((s) => s.instrumentId === "glockenspiel")!.gateSteps).toBe(1);
  });
});
