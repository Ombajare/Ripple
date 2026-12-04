// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { CONFIG } from "../src/config";
import { buildScaledTriangleWaveCoeffs, fillReverbChannelRecurrence } from "../src/logic/reverbIr";
import { initAudio, playPing, setAudioEcoMode } from "../src/audio";

describe("F4 deferred recurrence IR, 5-node voice & eco IR", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("fillReverbChannelRecurrence generates bounded decaying noise without Math.pow", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../src/logic/reverbIr.ts"), "utf8");
    expect(src).not.toContain("Math.pow(");

    const buf = new Float32Array(4800);
    fillReverbChannelRecurrence(buf, 2.3, () => 0.75);
    expect(Math.abs(buf[100]!)).toBeGreaterThan(Math.abs(buf[4700]!));
    expect(Math.abs(buf[4700]!)).toBeLessThan(0.1);
  });

  it("buildScaledTriangleWaveCoeffs scales odd harmonics by atten", () => {
    const { real, imag } = buildScaledTriangleWaveCoeffs(0.12);
    expect(real.every((v) => v === 0)).toBe(true);
    expect(imag[1]).toBeCloseTo((8 / (Math.PI * Math.PI)) * 0.12, 5);
    expect(imag[2]).toBe(0);
    expect(imag[3]).toBeCloseTo((-8 / (Math.PI * Math.PI * 9)) * 0.12, 5);
  });

  it("defers IR off first-tap critical path, uses <=5 nodes per voice, and swaps to lighter eco IR", () => {
    const createdBuffers: number[] = [];
    let perVoiceNodesCreated = 0;
    let masterBuilt = false;
    let lastConvolver: { buffer: unknown } | null = null;

    const makeGain = () => ({
      gain: {
        value: 1,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
        cancelAndHoldAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
    });

    const mockCtx = {
      state: "running",
      sampleRate: 48000,
      currentTime: 1,
      destination: {},
      addEventListener: vi.fn(),
      resume: vi.fn().mockResolvedValue(undefined),
      createPeriodicWave: vi.fn(() => ({})),
      createConvolver: vi.fn(() => {
        lastConvolver = { buffer: null };
        return { ...lastConvolver, connect: vi.fn(), set buffer(v: unknown) { lastConvolver!.buffer = v; }, get buffer() { return lastConvolver!.buffer; } };
      }),
      createBuffer: vi.fn((_ch: number, len: number) => {
        createdBuffers.push(len);
        return { getChannelData: () => new Float32Array(Math.min(len, 128)) };
      }),
      createDynamicsCompressor: vi.fn(() => {
        masterBuilt = true;
        return {
          threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 },
          connect: vi.fn(),
        };
      }),
      createOscillator: vi.fn(() => {
        if (masterBuilt) perVoiceNodesCreated++;
        return { type: "sine", frequency: { value: 0 }, detune: { value: 0 }, setPeriodicWave: vi.fn(), connect: vi.fn(), start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(), onended: null };
      }),
      createGain: vi.fn(() => {
        if (masterBuilt) perVoiceNodesCreated++;
        return makeGain();
      }),
      createBiquadFilter: vi.fn(() => {
        if (masterBuilt) perVoiceNodesCreated++;
        return { type: "lowpass", frequency: { value: 0 }, Q: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() };
      }),
    };

    vi.stubGlobal("AudioContext", function () { return mockCtx; });
    initAudio();

    // First tap: builds master graph WITHOUT synchronous createBuffer IR generation
    playPing(200, 300, 400, 600, null);
    expect(createdBuffers.length).toBe(0);

    // Deferred IR runs on next tick
    vi.advanceTimersByTime(30);
    expect(createdBuffers).toEqual([Math.floor(48000 * CONFIG.audio.irDurationS)]);
    // Scheduler fired 1 voice: <= 5 AudioNodes created
    expect(perVoiceNodesCreated).toBe(5);

    // Eco mode swaps to lighter ecoIrDurationS
    setAudioEcoMode(true);
    expect(createdBuffers).toContain(Math.floor(48000 * CONFIG.audio.ecoIrDurationS));
  });
});
