// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CONFIG } from "../src/config.js";

function createFakeAudioContext(initialTime = 1.0) {
  const startedOscs: Array<{ startTime: number; stopTime: number; onended: (() => void) | null; disconnected: boolean }> = [];

  const makeParam = (initial = 0) => ({
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelAndHoldAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });

  const makeNode = () => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
  });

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
    createBufferSource: () => {
      const rec = { startTime: 0, stopTime: 0, onended: null as (() => void) | null, disconnected: false };
      return {
        ...makeNode(),
        buffer: null,
        loop: false,
        start: (t = 0) => { rec.startTime = t; },
        stop: (t = 0) => { rec.stopTime = t; },
        set onended(fn: (() => void) | null) { rec.onended = fn; },
        get onended() { return rec.onended; },
      };
    },
    createOscillator: () => {
      const rec = { startTime: 0, stopTime: 0, onended: null as (() => void) | null, disconnected: false };
      startedOscs.push(rec);
      return {
        ...makeNode(),
        disconnect: vi.fn(() => { rec.disconnected = true; }),
        type: "sine",
        frequency: makeParam(440),
        detune: makeParam(0),
        setPeriodicWave: vi.fn(),
        start: (t = 0) => { rec.startTime = t; },
        stop: (t = 0) => { rec.stopTime = t; },
        set onended(fn: (() => void) | null) { rec.onended = fn; },
        get onended() { return rec.onended; },
      };
    },
  };

  return { ctx, startedOscs };
}

describe("Phase 1B — Explicit audio scheduling & magnetic compatibility", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("bypasses magnetic snapping when playPing is given an explicit `when` time", async () => {
    // Choose a currentTime within 120ms of a 70 BPM grid step (step ~0.42857s)
    // so magnetic timing would snap an unscheduled tap.
    const { ctx, startedOscs } = createFakeAudioContext(0.38);
    vi.stubGlobal("AudioContext", function FakeAudioContext() {
      return ctx;
    });

    const audio = await import("../src/audio.js");
    audio.setMagneticTiming(true);

    // Unscheduled tap snaps forward to the magnetic grid (~0.42857s)
    const snapped = audio.playPing(100, 100, 400, 400, 0, 1.0, false);
    expect(snapped).not.toBeNull();
    expect(snapped!.scheduledTime).toBeGreaterThan(0.38);

    // Explicit future `when` (e.g. 0.405s) must NOT snap to the magnetic grid
    const explicit = audio.playPing(100, 100, 400, 400, 0, 1.0, false, 0.405);
    expect(explicit).not.toBeNull();
    expect(explicit!.scheduledTime).toBeCloseTo(0.405, 6);

    // Scheduling a far-future note (2.0s) must not block an immediate note (0.38s)
    const farFuture = audio.playPing(100, 100, 400, 400, 0, 1.0, false, 2.0);
    expect(farFuture!.scheduledTime).toBeCloseTo(2.0, 6);
    const immediate = audio.playPing(200, 100, 400, 400, 0, 1.0, false, 0.38);
    expect(immediate!.scheduledTime).toBeCloseTo(0.38, 6);
    expect(startedOscs.some((o) => Math.abs(o.startTime - 0.38) < 1e-4)).toBe(true);
  });

  it("supports explicit `when` in getInstrumentBus and playInstrument and cleans up nodes on end", async () => {
    const { ctx, startedOscs } = createFakeAudioContext(0.38);
    vi.stubGlobal("AudioContext", function FakeAudioContext() {
      return ctx;
    });

    const audio = await import("../src/audio.js");
    const instruments = await import("../src/instruments.js");
    audio.setMagneticTiming(true);

    const busSnapped = audio.getInstrumentBus();
    expect(busSnapped).not.toBeNull();
    expect(busSnapped!.startTime).toBeGreaterThan(0.38);

    const explicitTime = 0.41;
    const busExplicit = audio.getInstrumentBus(explicitTime);
    expect(busExplicit).not.toBeNull();
    expect(busExplicit!.startTime).toBeCloseTo(explicitTime, 6);

    const playedFreq = instruments.playInstrument(busExplicit!, "xylophone", 440, 0.8, 0.2, 0.45);
    expect(playedFreq).not.toBeNull();
    expect(startedOscs.some((o) => Math.abs(o.startTime - 0.45) < 1e-4)).toBe(true);

    // Trigger onended on the last started oscillator and verify cleanup
    const lastOsc = startedOscs[startedOscs.length - 1]!;
    lastOsc.onended?.();
    expect(lastOsc.disconnected).toBe(true);
    expect(CONFIG.audio.maxVoices).toBe(24);
  });
});
