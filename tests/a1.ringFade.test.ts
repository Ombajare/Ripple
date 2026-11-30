import { describe, it, expect } from "vitest";
import { computeLegacyRingFade } from "../src/logic/ring.js";

describe("Task A1 PIN — legacy ring fade drops to 0 at t = 0.25", () => {
  it("evaluates legacy fade(t) at t = 0, 0.05, 0.25, 0.5, 0.9, 1", () => {
    expect(computeLegacyRingFade(0)).toBe(0);
    expect(computeLegacyRingFade(0.05)).toBeCloseTo(0.5584, 3);
    // Bug pinned: alpha vanishes at t = 0.25 and stays <= 0 for the rest of the 4-6s life
    expect(computeLegacyRingFade(0.25)).toBeLessThan(0.005);
    expect(computeLegacyRingFade(0.5)).toBeLessThan(0.005);
    expect(computeLegacyRingFade(0.9)).toBeLessThan(0.005);
    expect(computeLegacyRingFade(1)).toBeCloseTo(0, 10);
  });
});
