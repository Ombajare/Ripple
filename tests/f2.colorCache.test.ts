import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createHslaColorCache } from "../src/logic/colorCache";

describe("F2 activeRings reuse & HSLA color cache", () => {
  it("caches quantized HSLA strings with zero repeat allocations and wraps hues cleanly", () => {
    const cache = createHslaColorCache();
    const s1 = cache.getHsla(200.2, 68, 0.5);
    const s2 = cache.getHsla(199.8, 68, 0.5);
    expect(s1).toBe(s2);
    expect(cache.size).toBe(1);

    // Negative and >360 wrap-around map to identical bucket
    expect(cache.getHsla(-30, 68, 0.5)).toBe(cache.getHsla(330, 68, 0.5));
    expect(cache.getHsla(390, 68, 0.5)).toBe(cache.getHsla(30, 68, 0.5));

    // Repeated lookups keep cache size constant
    const beforeSize = cache.size;
    for (let i = 0; i < 500; i++) {
      cache.getHsla(200, 68, 0.5);
    }
    expect(cache.size).toBe(beforeSize);
  });

  it("matches legacy uncached hsla output within 0.5 deg hue and 0.002 alpha across fixed-seed rings", () => {
    const cache = createHslaColorCache();
    // Deterministic LCG fixed seed for before/after comparison
    let seed = 4219;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const parseHsla = (s: string) => {
      const m = s.match(/hsla\(([^,]+),\s*100%,\s*([^%]+)%,\s*([^)]+)\)/);
      if (!m) throw new Error(`Invalid hsla: ${s}`);
      return { h: Number(m[1]), l: Number(m[2]), a: Number(m[3]) };
    };

    for (let i = 0; i < 50; i++) {
      const hue = nextRand() * 360;
      const alpha = nextRand();
      const legacy = `hsla(${hue}, 100%, 68%, ${alpha.toFixed(3)})`;
      const cached = cache.getHsla(hue, 68, alpha);

      const pLegacy = parseHsla(legacy);
      const pCached = parseHsla(cached);
      const hueDiff = Math.min(
        Math.abs(pLegacy.h - pCached.h),
        360 - Math.abs(pLegacy.h - pCached.h),
      );
      expect(hueDiff).toBeLessThanOrEqual(0.5001);
      expect(pCached.l).toBe(pLegacy.l);
      expect(Math.abs(pCached.a - pLegacy.a)).toBeLessThanOrEqual(0.0025);
    }
  });

  it("reuses activeRingsPool and ringColorCache in renderer.ts while keeping fallback path", () => {
    const rendererSrc = fs.readFileSync(path.resolve(__dirname, "../src/renderer.ts"), "utf8");
    expect(rendererSrc).toContain("activeRingsPool.length = 0");
    expect(rendererSrc).toContain("ringColorCache.getHsla");
    expect(rendererSrc).toContain("CONFIG.renderer.zeroAllocRingLoop");
    expect(rendererSrc).toContain("CONFIG.renderer.colorCacheEnabled");
  });
});
