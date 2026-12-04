// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  getCreaturesForEnvironment,
  validateCreatureDefinition,
} from "../src/logic/creatureTypes.js";
import {
  CREATURE_AUDIO_MANIFEST,
  CREATURE_DEFINITIONS,
  WORLD_ENVIRONMENTS,
} from "../src/logic/creatureRegistry.js";
import {
  createWorldPopulationManager,
  PERSONALITY_PROFILES,
  stepCreatureBehaviour,
  transitionCreatureState,
} from "../src/logic/creatureState.js";
import {
  hitTestCreatures,
  interactWithCreature,
} from "../src/logic/creatureInteraction.js";
import { computeCreaturePose } from "../src/creatureRenderer.js";
import { CONFIG } from "../src/config.js";

function makeDeterministicRng(values: number[]): () => number {
  let idx = 0;
  return () => {
    const v = values[idx % values.length]!;
    idx++;
    return v;
  };
}

describe("Phase 7 — Living World Creature Engine", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("validates creature definitions, environments, and honest audio asset manifest", () => {
    expect(WORLD_ENVIRONMENTS.pond.id).toBe("pond");
    expect(WORLD_ENVIRONMENTS.sky.id).toBe("sky");
    expect(WORLD_ENVIRONMENTS.underwater.id).toBe("underwater");

    const pondCreatures = getCreaturesForEnvironment(CREATURE_DEFINITIONS, "pond");
    expect(pondCreatures.length).toBe(6);
    for (const def of pondCreatures) {
      expect(validateCreatureDefinition(def)).toBe(true);
      expect(["available", "missing"]).toContain(def.audio.naturalCall.status);
      expect(CREATURE_AUDIO_MANIFEST[def.audio.naturalCall.assetKey]).toBeDefined();
    }

    // Invalid definition rejected
    const broken = { ...pondCreatures[0]!, id: "" };
    expect(validateCreatureDefinition(broken)).toBe(false);
    expect(getCreaturesForEnvironment(CREATURE_DEFINITIONS, "sky").length).toBe(4);
    expect(getCreaturesForEnvironment(CREATURE_DEFINITIONS, "underwater").length).toBe(5);
  });

  it("drives deterministic startup, natural entry, departure, and Eco Mode caps", () => {
    const rng = makeDeterministicRng([0.3, 0.7, 0.5, 0.2, 0.8]);
    const pop = createWorldPopulationManager("pond", CREATURE_DEFINITIONS, rng);

    const startup = pop.initStartup(0);
    // Frog, Duck, and Butterfly have onStartup: true
    expect(startup.length).toBe(3);
    expect(pop.getMaxSimultaneous()).toBe(WORLD_ENVIRONMENTS.pond.maxCreatures);

    pop.setEcoMode(true);
    expect(pop.getMaxSimultaneous()).toBe(WORLD_ENVIRONMENTS.pond.ecoMaxCreatures);

    // Event-triggered appearance respects capacity
    pop.setEcoMode(false);
    const spawned = pop.triggerEventAppearance("pond_turtle", 1000);
    expect(spawned).not.toBeNull();
    expect(spawned!.state).toBe("enter");

    // Step forward past ENTER_FADE_MS (600ms) -> enters idle
    pop.step(1700, 0.1);
    expect(spawned!.state).toBe("idle");
    expect(spawned!.alpha).toBe(1);

    // Non-interruptible leave transition
    expect(transitionCreatureState(spawned!, CREATURE_DEFINITIONS[3]!, "leave", 2000, rng)).toBe(true);
    expect(transitionCreatureState(spawned!, CREATURE_DEFINITIONS[3]!, "react", 2100, rng)).toBe(false);
    stepCreatureBehaviour(spawned!, CREATURE_DEFINITIONS[3]!, 2700, 0.1, rng);
    expect(spawned!.alive).toBe(false);
  });

  it("handles pointer hit-testing, overlapping targets, cooldowns, and contextual nearby reactions", () => {
    expect(PERSONALITY_PROFILES.shy.shyRetreatChance).toBeGreaterThan(0);
    expect(PERSONALITY_PROFILES.calm.restBias).toBeGreaterThan(PERSONALITY_PROFILES.playful.restBias);

    const rng = makeDeterministicRng([0.1, 0.2, 0.9, 0.1]);
    const pop = createWorldPopulationManager("pond", CREATURE_DEFINITIONS, rng);
    const list = pop.initStartup(0);

    // Place frog and duck close together; hit-test picks closest center
    list[0]!.xNorm = 0.5;
    list[0]!.yNorm = 0.5;
    list[1]!.xNorm = 0.56;
    list[1]!.yNorm = 0.5;
    list[2]!.xNorm = 0.95; // far away butterfly should NOT react
    list[2]!.yNorm = 0.1;

    const hit = hitTestCreatures(list, CREATURE_DEFINITIONS, 0.51, 0.5, 400, 400);
    expect(hit?.instanceId).toBe(list[0]!.instanceId);

    const res1 = interactWithCreature(list, CREATURE_DEFINITIONS, list[0]!.instanceId, 1000, rng);
    expect(res1.handled).toBe(true);
    expect(res1.nearbyReactors.some((r) => r.instance.instanceId === list[1]!.instanceId)).toBe(true);
    expect(res1.nearbyReactors.some((r) => r.instance.instanceId === list[2]!.instanceId)).toBe(false);

    // Immediate repeat within cooldownMs (450ms) is rejected cleanly
    const resCooldown = interactWithCreature(list, CREATURE_DEFINITIONS, list[0]!.instanceId, 1100, rng);
    expect(resCooldown.handled).toBe(false);
  });

  it("respects reduced motion in creature visual poses", () => {
    const full = computeCreaturePose("interact", 225, false);
    const reduced = computeCreaturePose("interact", 225, true);
    expect(full.dyFactor).toBeLessThan(0);
    expect(reduced.dyFactor).toBe(0);
    expect(reduced.rotationRad).toBe(0);
  });

  it("enforces Kids volume ceiling, cooldowns, and cleanup in CreatureAudioAdapter", async () => {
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
    const oscs: Array<{ stopCalls: number[]; onended: (() => void) | null }> = [];
    const ctx = {
      state: "running",
      currentTime: 1.0,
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
      createBufferSource: () => ({ ...makeNode(), buffer: null, loop: false, start: vi.fn(), stop: vi.fn(), onended: null }),
      createOscillator: () => {
        const rec = { stopCalls: [] as number[], onended: null as (() => void) | null };
        oscs.push(rec);
        return {
          ...makeNode(),
          type: "sine",
          frequency: makeParam(440),
          detune: makeParam(0),
          setPeriodicWave: vi.fn(),
          start: vi.fn(),
          stop: (t = 0) => rec.stopCalls.push(t),
          set onended(fn: (() => void) | null) { rec.onended = fn; },
          get onended() { return rec.onended; },
        };
      },
    };
    vi.stubGlobal("AudioContext", function FakeAudioContext() {
      return ctx;
    });

    const audio = await import("../src/audio.js");
    const { createCreatureAudioAdapter } = await import("../src/creatureAudio.js");

    audio.setMasterVolume(1.0);
    const adapter = createCreatureAudioAdapter({
      respectKidsCeiling: true,
      maxConcurrent: 4,
      fetcher: async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }) as Response,
    });
    const frog = CREATURE_DEFINITIONS[0]!;

    expect(adapter.playPrimary(frog, 0.5, 0.5, 1000)).toBe("synth");
    expect(audio.getMasterVolume()).toBeLessThanOrEqual(CONFIG.kids.maxStartVolume);
    expect(adapter.getActiveCount()).toBe(1);

    // Cooldown prevents immediate repeat
    expect(adapter.playPrimary(frog, 0.5, 0.5, 1050)).toBeNull();

    // Dispose stops active voices cleanly
    adapter.dispose();
    expect(adapter.getActiveCount()).toBe(0);
    expect(oscs[0]!.stopCalls.length).toBeGreaterThanOrEqual(2);
  });
});
