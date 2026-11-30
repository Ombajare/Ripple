import { describe, it, expect } from "vitest";
import { computeLegacyRingFade, computeRingAlpha } from "../src/logic/ring.js";
import { speedToVolume, selectVoiceSlot, type VoiceSlotMeta } from "../src/logic/audioMath.js";
import { mapClientToCanvas, computePointerSpeed } from "../src/logic/coordinates.js";
import { CONFIG } from "../src/config.js";

describe("R0 characterization — ring fade/alpha (legacy bug pinned)", () => {
  it("peaks before t = 0.25, hits ~0 at t = 0.25, and stays <= 0 thereafter", () => {
    expect(computeLegacyRingFade(0)).toBe(0);
    expect(computeLegacyRingFade(0.05)).toBeCloseTo(0.95 * Math.sin(Math.PI * 0.2), 6);
    expect(computeLegacyRingFade(0.125)).toBeCloseTo(0.875, 6);

    // At t = 0.25, sin(pi) ~ 1.22e-16 -> effectively 0
    expect(computeLegacyRingFade(0.25)).toBeCloseTo(0, 10);
    expect(computeLegacyRingFade(0.5)).toBeCloseTo(0, 10);
    expect(computeLegacyRingFade(0.9)).toBeCloseTo(0, 10);
    expect(computeLegacyRingFade(1)).toBeCloseTo(0, 10);
  });

  it("applies soft spawn ramp and 0.75 reduced-motion factor in computeRingAlpha", () => {
    const a = computeRingAlpha(0.125, 100, true, true, CONFIG.safety.reducedMotionSoftAttackMs);
    expect(a).toBeCloseTo(0.875 * 0.5 * 0.75, 6);
  });
});

describe("R0 characterization — volume-from-speed mapping", () => {
  const { volumeMin, volumeMax, speedScale } = CONFIG.audio;

  it("maps speed = 0 to volumeMin (0.3) and speed = 175 px/ms to full volume (1.0)", () => {
    expect(speedToVolume(0, volumeMin, volumeMax, speedScale)).toBeCloseTo(0.3, 6);
    expect(speedToVolume(100, volumeMin, volumeMax, speedScale)).toBeCloseTo(0.7, 6);
    expect(speedToVolume(175, volumeMin, volumeMax, speedScale)).toBeCloseTo(1.0, 6);
    expect(speedToVolume(300, volumeMin, volumeMax, speedScale)).toBe(1.0);
  });
});

describe("R0 characterization — voice-pool bookkeeping", () => {
  it("grows until maxVoices (24), reuses dead slots, and evicts oldest bornAt when full", () => {
    const pool: VoiceSlotMeta[] = [];
    expect(selectVoiceSlot(pool, 24)).toEqual({ kind: "grow" });

    for (let i = 0; i < 24; i++) {
      pool.push({ alive: true, bornAt: 1000 + i * 10 });
    }
    // Oldest is index 0 (bornAt = 1000)
    expect(selectVoiceSlot(pool, 24)).toEqual({ kind: "evict", index: 0 });

    // Make index 5 oldest
    pool[5]!.bornAt = 500;
    expect(selectVoiceSlot(pool, 24)).toEqual({ kind: "evict", index: 5 });

    // Free slot at index 12 is reused first
    pool[12]!.alive = false;
    expect(selectVoiceSlot(pool, 24)).toEqual({ kind: "reuse", index: 12 });
  });
});

describe("R0 characterization — coordinate & speed mapping", () => {
  it("maps client coordinates using scale factor", () => {
    expect(mapClientToCanvas(150, 200, 10, 20, 2)).toEqual({ x: 280, y: 360 });
  });

  it("returns speed 0 when fewer than 2 samples exist in window", () => {
    expect(computePointerSpeed(undefined, 1000, 80)).toBe(0);
    expect(computePointerSpeed([{ x: 10, y: 10, t: 990 }], 1000, 80)).toBe(0);
  });
});
