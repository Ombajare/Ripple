import { describe, it, expect } from "vitest";

interface LegacyRing {
  id: number;
  x: number;
  y: number;
  radius: number;
  alpha: number;
  crossedWith: Set<number>;
}

describe("Task A9 PIN — premature crossedWith burn and invisible ring crossing", () => {
  it("pins legacy crossing loop burning pairs when rate-limited and crossing invisible rings", () => {
    // 4 overlapping rings = 6 pairs; 4/s rate limit blocks pairs 5 and 6
    const rings: LegacyRing[] = [
      { id: 1, x: 100, y: 100, radius: 50, alpha: 0.001, crossedWith: new Set() }, // invisible!
      { id: 2, x: 120, y: 100, radius: 50, alpha: 0.6, crossedWith: new Set() },
      { id: 3, x: 140, y: 100, radius: 50, alpha: 0.6, crossedWith: new Set() },
      { id: 4, x: 160, y: 100, radius: 50, alpha: 0.6, crossedWith: new Set() },
    ];

    const triggerTimes: number[] = [];
    const tryPlay = (nowMs: number) => {
      while (triggerTimes.length > 0 && nowMs - triggerTimes[0]! > 1000) triggerTimes.shift();
      if (triggerTimes.length >= 4) return false;
      triggerTimes.push(nowMs);
      return true;
    };

    const legacyStep = (nowMs: number) => {
      let chimes = 0;
      for (let i = 0; i < rings.length; i++) {
        for (let j = i + 1; j < rings.length; j++) {
          const rA = rings[i]!;
          const rB = rings[j]!;
          if (rA.crossedWith.has(rB.id)) continue;
          const dist = Math.hypot(rA.x - rB.x, rA.y - rB.y);
          if (dist <= rA.radius + rB.radius && dist >= Math.abs(rA.radius - rB.radius)) {
            // Bug 1: marks crossedWith BEFORE checking soundTriggered
            rA.crossedWith.add(rB.id);
            rB.crossedWith.add(rA.id);
            // Bug 2: does not ignore alpha <= 0.005 (ring 1)
            if (tryPlay(nowMs)) chimes++;
          }
        }
      }
      return chimes;
    };

    const burstChimes = legacyStep(0);
    const laterChimes = legacyStep(1100); // window opened, rings still overlapping

    expect(burstChimes).toBe(4);
    // Bug pinned: 0 later chimes because pairs 5 & 6 were already burned, and ring 1 (alpha 0.001) consumed chimes!
    expect(laterChimes).toBe(0);
  });
});
