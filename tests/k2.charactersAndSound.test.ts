import { describe, it, expect } from "vitest";
import {
  CHARACTER_IDS,
  CHARACTER_INSTRUMENT,
  INSTRUMENT_SPECS,
  SURPRISE_IDS,
  SURPRISE_SPECS,
  SAFE_LOWPASS_HZ,
  SAFE_PARTIAL_HZ,
  foldIntoRange,
  instrumentFundamental,
  pickCharacter,
  pickSurprise,
} from "../src/logic/instrumentMap.js";
import { SCALES } from "../src/scales.js";
import { createCharacterPool, characterPose, LIFETIME_MS } from "../src/logic/characterPool.js";

function allScaleFrequencies(): number[] {
  const out: number[] = [];
  for (const scale of SCALES) {
    for (let oct = 0; oct < scale.octaves; oct++) {
      for (const semi of scale.semitones) {
        out.push(440 * Math.pow(2, (scale.rootMidi + oct * 12 + semi - 69) / 12));
      }
    }
  }
  return out;
}

describe("K7 character ↔ instrument mapping", () => {
  it("gives every character exactly one instrument, all distinct", () => {
    const instruments = CHARACTER_IDS.map((c) => CHARACTER_INSTRUMENT[c]);
    expect(new Set(instruments).size).toBe(CHARACTER_IDS.length);
    for (const inst of instruments) expect(INSTRUMENT_SPECS[inst]).toBeDefined();
  });

  it("never picks the same surprise or a recent character twice in a row", () => {
    let last = null as (typeof SURPRISE_IDS)[number] | null;
    for (let i = 0; i < 200; i++) {
      const next = pickSurprise(Math.random, last);
      expect(next).not.toBe(last);
      last = next;
    }
    for (let i = 0; i < 200; i++) {
      const next = pickCharacter(Math.random, ["frog", "duck"]);
      expect(["frog", "duck"]).not.toContain(next);
    }
  });
});

describe("K8 ear-safety invariants for every scale and instrument", () => {
  it("keeps every fundamental and partial under the safe ceiling", () => {
    const freqs = allScaleFrequencies();
    for (const id of Object.keys(INSTRUMENT_SPECS) as Array<keyof typeof INSTRUMENT_SPECS>) {
      const spec = INSTRUMENT_SPECS[id];
      expect(spec.lowpassHz).toBeLessThanOrEqual(SAFE_LOWPASS_HZ);
      for (const f of freqs) {
        const fund = instrumentFundamental(f, spec);
        expect(fund).toBeGreaterThanOrEqual(spec.minHz);
        expect(fund).toBeLessThanOrEqual(spec.maxHz);
        expect(fund * spec.maxPartialRatio).toBeLessThanOrEqual(SAFE_PARTIAL_HZ);
      }
    }
  });

  it("keeps surprise sounds soft and below the safe ceiling", () => {
    for (const id of SURPRISE_IDS) {
      const spec = SURPRISE_SPECS[id];
      expect(spec.lowpassHz).toBeLessThanOrEqual(SAFE_LOWPASS_HZ);
      expect(spec.maxHz).toBeLessThanOrEqual(SAFE_PARTIAL_HZ);
      expect(spec.peakGain).toBeLessThanOrEqual(0.35);
    }
  });

  it("folds frequencies by whole octaves and survives garbage input", () => {
    expect(foldIntoRange(100, 260, 1300)).toBeCloseTo(400, 5);
    expect(foldIntoRange(3000, 260, 1300)).toBeCloseTo(750, 5);
    expect(foldIntoRange(Number.NaN, 260, 1300)).toBe(260);
    expect(foldIntoRange(-5, 260, 1300)).toBe(260);
  });
});

describe("K9 character pool", () => {
  it("never shows more than the capacity and fades the oldest out early", () => {
    const pool = createCharacterPool(3);
    for (let i = 0; i < 12; i++) {
      pool.spawn({ kind: "frog", anim: "pop", x: i, y: i }, i * 100);
      expect(pool.liveCount()).toBeLessThanOrEqual(3);
    }
    let alive = 0;
    pool.forEachAlive(() => alive++);
    expect(alive).toBeLessThanOrEqual(3 + 3); // capacity + spare slots for ones still fading
  });

  it("retires sprites after their lifetime", () => {
    const pool = createCharacterPool(5);
    pool.spawn({ kind: "duck", anim: "pop", x: 1, y: 1 }, 0);
    pool.update(LIFETIME_MS.pop - 1);
    expect(pool.liveCount()).toBe(1);
    pool.update(LIFETIME_MS.pop + 1);
    expect(pool.liveCount()).toBe(0);
  });

  it("follows capacity changes (eco mode)", () => {
    const pool = createCharacterPool(5);
    for (let i = 0; i < 5; i++) pool.spawn({ kind: "fish", anim: "pop", x: i, y: i }, i);
    pool.setCapacity(2);
    pool.spawn({ kind: "fish", anim: "pop", x: 9, y: 9 }, 10);
    expect(pool.liveCount()).toBeLessThanOrEqual(2);
  });
});

describe("K10 character animation curves", () => {
  it("fades in, grows, and fades out by the end of life", () => {
    const life = LIFETIME_MS.pop;
    expect(characterPose(0, life, "pop", false).alpha).toBe(0);
    expect(characterPose(400, life, "pop", false).alpha).toBe(1);
    expect(characterPose(life, life, "pop", false).alpha).toBe(0);
    expect(characterPose(380, life, "pop", false).scale).toBeGreaterThan(0.9);
  });

  it("surprise does a full flip, but reduced motion never rotates or hops", () => {
    const life = LIFETIME_MS.surprise;
    expect(characterPose(750, life, "surprise", false).rotation).toBeCloseTo(Math.PI * 2, 5);
    for (const anim of ["pop", "surprise", "peek"] as const) {
      for (let t = 0; t <= LIFETIME_MS[anim]; t += 50) {
        const pose = characterPose(t, LIFETIME_MS[anim], anim, true);
        expect(pose.rotation).toBe(0);
        expect(pose.dy).toBe(0);
        expect(pose.scale).toBeLessThanOrEqual(1);
      }
    }
  });
});
