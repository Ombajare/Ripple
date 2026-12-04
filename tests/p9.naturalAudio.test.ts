// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CREATURE_AUDIO_MANIFEST, CREATURE_DEFINITIONS } from "../src/logic/creatureRegistry.js";

function createFakeAudioCtx() {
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
  const bufSources: Array<{ started: boolean; stopped: boolean; onended: (() => void) | null }> = [];
  const ctx = {
    state: "running",
    currentTime: 1.0,
    sampleRate: 44100,
    baseLatency: 0.005,
    destination: makeNode(),
    addEventListener: vi.fn(),
    resume: vi.fn().mockResolvedValue(undefined),
    decodeAudioData: vi.fn(async () => ({ duration: 1.5, sampleRate: 44100, length: 66150, numberOfChannels: 1 })),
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
      const rec = { started: false, stopped: false, onended: null as (() => void) | null };
      bufSources.push(rec);
      return {
        ...makeNode(),
        buffer: null,
        loop: false,
        playbackRate: makeParam(1),
        start: () => { rec.started = true; },
        stop: () => { rec.stopped = true; },
        set onended(fn: (() => void) | null) { rec.onended = fn; },
        get onended() { return rec.onended; },
      };
    },
    createOscillator: () => ({
      ...makeNode(),
      type: "sine",
      frequency: makeParam(440),
      detune: makeParam(0),
      setPeriodicWave: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null,
    }),
  };
  return { ctx, bufSources };
}

describe("Phase 9 Part A — Natural Creature Audio Manifest & Adapter", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("verifies every available asset in CREATURE_AUDIO_MANIFEST exists on disk", () => {
    for (const ref of Object.values(CREATURE_AUDIO_MANIFEST)) {
      if (ref.status === "available") {
        expect(ref.plannedPath).toBeTruthy();
        const diskPath = path.resolve("public", ref.plannedPath!.replace(/^\//, ""));
        expect(fs.existsSync(diskPath)).toBe(true);
        expect(fs.statSync(diskPath).size).toBeGreaterThan(1000);
      } else {
        expect(ref.plannedPath).toBeNull();
      }
    }
  });

  it("plays natural buffer once cached, never fetches missing assets, and cleans up on dispose", async () => {
    const { ctx, bufSources } = createFakeAudioCtx();
    vi.stubGlobal("AudioContext", function FakeAudioContext() {
      return ctx;
    });

    const fetcher = vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(16),
    })) as unknown as (url: string) => Promise<Response>;

    const { createCreatureAudioAdapter } = await import("../src/creatureAudio.js");
    const adapter = createCreatureAudioAdapter({ fetcher, maxConcurrent: 4 });

    const frog = CREATURE_DEFINITIONS.find((d) => d.id === "pond_frog")!;
    const ladybug = CREATURE_DEFINITIONS.find((d) => d.id === "pond_ladybug")!;

    // Missing recording uses synth immediately and never calls fetcher
    expect(adapter.playPrimary(ladybug, 0.5, 0.5, 1000)).toBe("synth");
    expect(fetcher).not.toHaveBeenCalled();

    // First frog tap triggers background fetch & falls back to synth immediately
    expect(adapter.playPrimary(frog, 0.5, 0.5, 1000)).toBe("synth");
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Wait for decode microtasks
    await new Promise((r) => setTimeout(r, 10));
    expect(adapter.hasCachedBuffer(frog.audio.naturalCall.plannedPath!)).toBe(true);

    // Next frog tap after cooldown plays the natural recording without re-fetching
    expect(adapter.playPrimary(frog, 0.5, 0.5, 2000)).toBe("natural");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(bufSources.length).toBe(1);
    expect(bufSources[0]!.started).toBe(true);

    // Dispose stops active natural AudioBufferSourceNode
    adapter.dispose();
    expect(bufSources[0]!.stopped).toBe(true);
    expect(adapter.getActiveCount()).toBe(0);
  });
});
