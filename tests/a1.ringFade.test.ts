import { describe, it, expect } from "vitest";
import {
  computeLegacyRingFade,
  computeV2RingFade,
  computeRingAlpha,
  easeOutQuart,
} from "../src/logic/ring.js";
import { CONFIG } from "../src/config.js";

describe("Task A1 — quarter-sine attack v2 ring fade and toggle", () => {
  it("defaults CONFIG.renderer.ringFadeCurve to 'v2'", () => {
    expect(CONFIG.renderer.ringFadeCurve).toBe("v2");
  });

  it("evaluates v2 fade(t) at t = 0, 0.05, 0.25, 0.5, 0.9, 1", () => {
    expect(computeV2RingFade(0)).toBe(0);
    expect(computeV2RingFade(0.05)).toBeCloseTo(0.95 * Math.sin((Math.PI / 2) * 0.2), 6);
    expect(computeV2RingFade(0.25)).toBeCloseTo(0.75, 6);
    expect(computeV2RingFade(0.5)).toBeCloseTo(0.5, 6);
    expect(computeV2RingFade(0.9)).toBeCloseTo(0.1, 6);
    expect(computeV2RingFade(1)).toBe(0);
  });

  it("stays above 0.005 draw threshold across [0.01, 0.99] and peaks below legacy 0.875", () => {
    let v2Peak = 0;
    for (let step = 1; step <= 99; step++) {
      const t = step / 100;
      const a = computeV2RingFade(t);
      expect(a).toBeGreaterThan(0.005);
      if (a > v2Peak) v2Peak = a;
    }
    const legacyPeak = computeLegacyRingFade(0.125);
    expect(v2Peak).toBeGreaterThanOrEqual(0.75);
    expect(v2Peak).toBeLessThanOrEqual(legacyPeak);
  });

  it("preserves legacy curve when curve = 'legacy' and preserves reduced-motion path", () => {
    expect(computeRingAlpha(0.5, 2500, false, false, 200, "legacy")).toBeCloseTo(0, 10);

    const rm = computeRingAlpha(0.25, 100, true, true, 200, "v2");
    // 0.75 (v2 at 0.25) * 0.5 (100/200 soft ramp) * 0.75 (reduced motion)
    expect(rm).toBeCloseTo(0.75 * 0.5 * 0.75, 6);
  });

  it("perf snapshot: computes 150 live rings x 120 frames well under frame budget", () => {
    const start = performance.now();
    let checksum = 0;
    for (let frame = 0; frame < 120; frame++) {
      for (let i = 0; i < CONFIG.renderer.maxRings; i++) {
        const t = ((frame + i) % 100) / 100;
        const r = 300 * easeOutQuart(t);
        const a = computeRingAlpha(t, t * 5000, false, false, 200, "v2");
        checksum += r * a;
      }
    }
    const totalMs = performance.now() - start;
    const perFrameMs = totalMs / 120;
    expect(checksum).toBeGreaterThan(0);
    expect(perFrameMs).toBeLessThan(2);
  });
});
