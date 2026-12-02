import { describe, it, expect } from "vitest";
import { evaluateRingCrossings, type CrossableRing } from "../src/logic/ring.js";
import { CONFIG } from "../src/config.js";

function makeRateLimitedPlayer(maxPerSec: number) {
  const times: number[] = [];
  return (nowMs: number): boolean => {
    while (times.length > 0 && nowMs - times[0]! > 1000) times.shift();
    if (times.length >= maxPerSec) return false;
    times.push(nowMs);
    return true;
  };
}

describe("Task A9 — ring crossing marks used only on sound and ignores invisible rings", () => {
  it("ignores rings at or below minVisibleAlpha (0.005)", () => {
    const rings: CrossableRing[] = [
      { id: 1, x: 100, y: 100, radius: 50, freq: 440, alpha: 0.005, crossedWith: new Set() },
      { id: 2, x: 120, y: 100, radius: 50, freq: 550, alpha: 0.8, crossedWith: new Set() },
      { id: 3, x: 140, y: 100, radius: 50, freq: 660, alpha: 0.001, crossedWith: new Set() },
    ];

    const chimes = evaluateRingCrossings(rings, CONFIG.renderer.minVisibleAlpha, () => true);
    expect(chimes).toBe(0);
    expect(rings[0]!.crossedWith.size).toBe(0);
    expect(rings[1]!.crossedWith.size).toBe(0);
  });

  it("keeps 4/s limit and does not burn blocked crossings when rate-limited (chime-count comparison)", () => {
    // 4 visible overlapping rings = 6 crossing pairs
    const rings: CrossableRing[] = [
      { id: 1, x: 100, y: 100, radius: 50, freq: 261.6, alpha: 0.7, crossedWith: new Set() },
      { id: 2, x: 120, y: 100, radius: 50, freq: 329.6, alpha: 0.7, crossedWith: new Set() },
      { id: 3, x: 140, y: 100, radius: 50, freq: 392.0, alpha: 0.7, crossedWith: new Set() },
      { id: 4, x: 160, y: 100, radius: 50, freq: 523.3, alpha: 0.7, crossedWith: new Set() },
    ];

    const tryPlay = makeRateLimitedPlayer(CONFIG.interference.maxTriggersPerSecond);

    // Frame at t=0: first 4 pairs chime, remaining 2 pairs are rate-limited -> NOT marked crossed
    const burstChimes = evaluateRingCrossings(rings, CONFIG.renderer.minVisibleAlpha, () => tryPlay(0));
    expect(burstChimes).toBe(4);

    // Frame at t=500ms: still within 1s window -> 0 chimes
    expect(evaluateRingCrossings(rings, CONFIG.renderer.minVisibleAlpha, () => tryPlay(500))).toBe(0);

    // Frame at t=1100ms: 1s window slides open, the 2 un-marked overlapping pairs chime now!
    const recoveryChimes = evaluateRingCrossings(rings, CONFIG.renderer.minVisibleAlpha, () => tryPlay(1100));
    expect(recoveryChimes).toBe(2);

    // Total chimes across scripted scenario: 4 + 2 = 6 (vs 4 in legacy where 2 pairs were burned)
    expect(burstChimes + recoveryChimes).toBe(6);

    // No further chimes on subsequent frame while already crossed
    expect(evaluateRingCrossings(rings, CONFIG.renderer.minVisibleAlpha, () => tryPlay(2500))).toBe(0);
  });

  it("does not mark crossing used if AudioContext is unavailable (soundTriggered === false)", () => {
    const rings: CrossableRing[] = [
      { id: 1, x: 100, y: 100, radius: 40, freq: 440, alpha: 0.5, crossedWith: new Set() },
      { id: 2, x: 130, y: 100, radius: 40, freq: 550, alpha: 0.5, crossedWith: new Set() },
    ];

    expect(evaluateRingCrossings(rings, CONFIG.renderer.minVisibleAlpha, () => false)).toBe(0);
    expect(rings[0]!.crossedWith.size).toBe(0);

    expect(evaluateRingCrossings(rings, CONFIG.renderer.minVisibleAlpha, () => true)).toBe(1);
    expect(rings[0]!.crossedWith.has(2)).toBe(true);
    expect(rings[1]!.crossedWith.has(1)).toBe(true);
  });
});
