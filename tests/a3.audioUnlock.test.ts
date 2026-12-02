// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { CONFIG } from "../src/config.js";
import {
  shouldResumeAudio,
  shouldShowSoundOff,
  configureAudioSession,
  createIdempotentResumer,
} from "../src/logic/audioLifecycle.js";
import { initAudio } from "../src/audio.js";

describe("Task A3 — audio unlock, iOS interrupted recovery & audioSession", () => {
  const origAudioCtx = (globalThis as Record<string, unknown>).AudioContext;

  afterEach(() => {
    if (origAudioCtx === undefined) {
      delete (globalThis as Record<string, unknown>).AudioContext;
    } else {
      (globalThis as Record<string, unknown>).AudioContext = origAudioCtx;
    }
    vi.restoreAllMocks();
  });

  it("treats any state other than 'running' as needing resume when visible", () => {
    expect(shouldResumeAudio("suspended", false)).toBe(true);
    expect(shouldResumeAudio("interrupted", false)).toBe(true);
    expect(shouldResumeAudio("closed", false)).toBe(true);
    expect(shouldResumeAudio("running", false)).toBe(false);
    expect(shouldResumeAudio(null, false)).toBe(false);
    expect(shouldResumeAudio("suspended", true)).toBe(false);
    expect(shouldResumeAudio("interrupted", true)).toBe(false);
  });

  it("configures navigator.audioSession.type = 'playback' when supported and toggled on, without throwing otherwise", () => {
    expect(CONFIG.audio.useAudioSessionPlayback).toBe(true);

    const navSupported = { audioSession: { type: "auto" } };
    expect(configureAudioSession(navSupported, false)).toBe(false);
    expect(navSupported.audioSession.type).toBe("auto");

    expect(configureAudioSession(navSupported, true)).toBe(true);
    expect(navSupported.audioSession.type).toBe("playback");

    // Browsers without audioSession
    expect(configureAudioSession({}, true)).toBe(false);
    expect(configureAudioSession(undefined, true)).toBe(false);

    // Read-only / throwing audioSession setter
    const navThrowing = {
      audioSession: {
        get type() {
          return "auto";
        },
        set type(_v: string) {
          throw new Error("not allowed");
        },
      },
    };
    expect(configureAudioSession(navThrowing, true)).toBe(false);
  });

  it("makes concurrent resume calls idempotent while a resume promise is in flight", async () => {
    let resolveResume!: () => void;
    const resumeSpy = vi.fn(
      () =>
        new Promise<void>((res) => {
          resolveResume = res;
        }),
    );
    const mockCtx = { state: "interrupted", resume: resumeSpy };
    const afterSpy = vi.fn();
    const resumer = createIdempotentResumer(afterSpy);

    const p1 = resumer(mockCtx, false);
    const p2 = resumer(mockCtx, false);
    const p3 = resumer(mockCtx, false);

    expect(resumeSpy).toHaveBeenCalledTimes(1);
    expect(p1).toBe(p2);
    expect(p2).toBe(p3);

    mockCtx.state = "running";
    resolveResume();
    await p1;

    expect(afterSpy).toHaveBeenCalledTimes(1);
    // Already running -> does not call resume again
    expect(resumer(mockCtx, false)).toBeNull();
    expect(resumeSpy).toHaveBeenCalledTimes(1);
  });

  it("computes sound-off indicator visibility accurately", () => {
    expect(shouldShowSoundOff(false, "uninitialized", false, false)).toBe(false);
    expect(shouldShowSoundOff(true, "running", true, true)).toBe(false);
    expect(shouldShowSoundOff(true, "interrupted", true, false)).toBe(true);
    expect(shouldShowSoundOff(true, "suspended", true, false)).toBe(true);
    expect(shouldShowSoundOff(true, "suspended", false, true)).toBe(true);
    expect(shouldShowSoundOff(true, "suspended", false, false)).toBe(false);
  });

  it("wires one shared lifecycle handler across pointerup, click, and visibilitychange", async () => {
    let currentState = "suspended";
    const stateListeners: Array<() => void> = [];
    const resumeSpy = vi.fn(async () => {
      currentState = "running";
      stateListeners.forEach((fn) => fn());
    });

    const noopNode = () => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      frequency: { value: 0 },
      Q: { value: 0 },
      threshold: { value: 0 },
      knee: { value: 0 },
      ratio: { value: 0 },
      attack: { value: 0 },
      release: { value: 0 },
      type: "",
      buffer: null,
    });

    class MockAudioContext {
      get state() {
        return currentState;
      }
      sampleRate = 48000;
      currentTime = 0;
      destination = {};
      resume = resumeSpy;
      createConvolver = noopNode;
      createGain = noopNode;
      createBiquadFilter = noopNode;
      createDynamicsCompressor = noopNode;
      createBuffer = () => ({ getChannelData: () => new Float32Array(128) });
      addEventListener(ev: string, cb: () => void) {
        if (ev === "statechange") stateListeners.push(cb);
      }
    }

    (globalThis as Record<string, unknown>).AudioContext = MockAudioContext;

    const states: boolean[] = [];
    const cleanup = initAudio((showOff) => states.push(showOff));

    // First pointerup unlocks & creates context cleanly
    window.dispatchEvent(new window.Event("pointerup", { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(resumeSpy).toHaveBeenCalledTimes(1);
    expect(states[states.length - 1]).toBe(false);

    // Simulate iOS phone call / lock screen interrupting context
    currentState = "interrupted";
    stateListeners.forEach((fn) => fn());
    expect(states[states.length - 1]).toBe(true);

    // Returning to visible triggers resume from the shared visibilitychange handler
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
    document.dispatchEvent(new window.Event("visibilitychange"));
    await Promise.resolve();
    await Promise.resolve();
    expect(resumeSpy).toHaveBeenCalledTimes(2);
    expect(states[states.length - 1]).toBe(false);

    cleanup();
  });
});
