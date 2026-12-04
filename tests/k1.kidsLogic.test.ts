// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { resolveKidsMode, kidsStartVolume } from "../src/logic/kidsMode.js";
import { createSfxGate } from "../src/logic/sfxGate.js";
import { createSurpriseCounter } from "../src/logic/surprise.js";
import { createHoldGate } from "../src/logic/parentGate.js";
import { createSleepTimer } from "../src/logic/sleepTimer.js";
import {
  sanitizeKidsSettings,
  getDefaultKidsSettings,
  saveKidsSettings,
  loadKidsSettings,
  KIDS_SETTINGS_KEY_V1,
} from "../src/kidsSettings.js";

describe("K1 kids mode flag and volume cap", () => {
  it("is on by default and respects ?kids=0 / ?kids=1", () => {
    expect(resolveKidsMode("", true)).toBe(true);
    expect(resolveKidsMode("?kids=0", true)).toBe(false);
    expect(resolveKidsMode("?kids=false", true)).toBe(false);
    expect(resolveKidsMode("?kids=1", false)).toBe(true);
    expect(resolveKidsMode("?other=1", false)).toBe(false);
  });

  it("never starts louder than the cap and tolerates bad values", () => {
    expect(kidsStartVolume(0.8, 0.6)).toBe(0.6);
    expect(kidsStartVolume(0.3, 0.6)).toBe(0.3);
    expect(kidsStartVolume(-1, 0.6)).toBe(0);
    expect(kidsStartVolume(Number.NaN, 0.6)).toBe(0.6);
  });
});

describe("K2 character sound rate limiter", () => {
  it("allows at most N per second and enforces a minimum gap", () => {
    const gate = createSfxGate(3, 200);
    expect(gate.tryAcquire(0)).toBe(true);
    expect(gate.tryAcquire(100)).toBe(false); // too soon
    expect(gate.tryAcquire(250)).toBe(true);
    expect(gate.tryAcquire(500)).toBe(true);
    expect(gate.tryAcquire(750)).toBe(false); // 3 inside the last second
    expect(gate.tryAcquire(1001)).toBe(true); // first one has aged out
  });

  it("never lets a mashing toddler exceed the limit", () => {
    const gate = createSfxGate(3, 220);
    let granted = 0;
    for (let t = 0; t < 10_000; t += 16) if (gate.tryAcquire(t)) granted++;
    expect(granted).toBeLessThanOrEqual(3 * 10 + 3);
  });
});

describe("K3 surprise counter", () => {
  it("fires every 5–9 taps", () => {
    const counter = createSurpriseCounter(5, 9);
    let gap = 0;
    let fires = 0;
    for (let i = 0; i < 400; i++) {
      gap++;
      if (counter.onTap()) {
        expect(gap).toBeGreaterThanOrEqual(5);
        expect(gap).toBeLessThanOrEqual(9);
        gap = 0;
        fires++;
      }
    }
    expect(fires).toBeGreaterThan(30);
  });

  it("is deterministic with an injected rng", () => {
    const counter = createSurpriseCounter(3, 3, () => 0.5);
    expect([1, 2, 3, 4, 5, 6].map(() => counter.onTap())).toEqual([false, false, true, false, false, true]);
  });
});

describe("K4 parent hold gate", () => {
  it("completes exactly once after the hold time and resets on release", () => {
    const gate = createHoldGate(3000);
    gate.press(1000);
    expect(gate.update(2000)).toBe(false);
    expect(gate.progress(2500)).toBeCloseTo(0.5, 5);
    expect(gate.update(4000)).toBe(true);
    expect(gate.update(4100)).toBe(false);
    gate.release();
    expect(gate.isHolding()).toBe(false);
    expect(gate.progress(5000)).toBe(0);
  });

  it("a short tap never opens it", () => {
    const gate = createHoldGate(3000);
    gate.press(0);
    gate.update(300);
    gate.release();
    expect(gate.update(5000)).toBe(false);
  });
});

describe("K5 bedtime timer", () => {
  it("stays awake when off, counts from the first touch, then dims and sleeps", () => {
    const t = createSleepTimer(25_000);
    expect(t.tick(1e9)).toBe("awake");
    t.setMinutes(10);
    expect(t.tick(0)).toBe("awake"); // not started until the first touch
    t.start(1000);
    expect(t.tick(1000 + 599_000)).toBe("awake");
    expect(t.tick(1000 + 600_000)).toBe("drowsy");
    expect(t.drowsyProgress(1000 + 612_500)).toBeCloseTo(0.5, 2);
    expect(t.tick(1000 + 600_000 + 25_000)).toBe("asleep");
    expect(t.drowsyProgress(1000 + 700_000)).toBe(1);
  });

  it("a parent wake restarts a full period; changing minutes restarts from the next touch", () => {
    const t = createSleepTimer(25_000);
    t.setMinutes(10);
    t.start(0);
    expect(t.tick(700_000)).toBe("asleep");
    t.wake(700_000);
    expect(t.tick(700_001)).toBe("awake");
    expect(t.tick(700_000 + 600_000)).toBe("drowsy");
    t.setMinutes(20);
    expect(t.tick(700_000 + 600_000)).toBe("awake");
  });
});

describe("K6 kids settings storage", () => {
  it("sanitises unknown values and round-trips valid ones", () => {
    expect(sanitizeKidsSettings(null)).toEqual(getDefaultKidsSettings());
    expect(sanitizeKidsSettings({ pond: "lava", sleepMinutes: 7 })).toEqual(getDefaultKidsSettings());
    localStorage.removeItem(KIDS_SETTINGS_KEY_V1);
    saveKidsSettings({ pond: "night", sleepMinutes: 20 });
    expect(loadKidsSettings()).toEqual({ schemaVersion: 1, pond: "night", world: "pond", sleepMinutes: 20 });
    localStorage.setItem(KIDS_SETTINGS_KEY_V1, "{not json");
    expect(loadKidsSettings()).toEqual(getDefaultKidsSettings());
  });
});
