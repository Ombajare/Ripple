import { describe, it, expect } from "vitest";
import * as renderer from "../src/renderer.js";
import { createEcoState, stepEcoState } from "../src/logic/performanceState.js";
import { CONFIG } from "../src/config.js";

describe("Task A8 — Eco Mode recovery, hysteresis & broken getFrameTimeMetrics removed", () => {
  it("removes broken getFrameTimeMetrics export", () => {
    expect("getFrameTimeMetrics" in renderer).toBe(false);
  });

  it("keeps entry threshold unchanged (>20ms for 2s) and exits on steady 60Hz (16.67ms)", () => {
    const state = createEcoState();
    let now = 0;

    // 1.5s of 33.33ms frames does NOT enter yet
    for (let i = 0; i < 45; i++) {
      now += 33.33;
      stepEcoState(state, 33.33, now, CONFIG.performance);
    }
    expect(state.isLowDetailMode).toBe(false);

    // Another 0.7s of 33.33ms crosses 2000ms -> enters Eco Mode
    for (let i = 0; i < 25; i++) {
      now += 33.33;
      stepEcoState(state, 33.33, now, CONFIG.performance);
    }
    expect(state.isLowDetailMode).toBe(true);

    // Steady 60Hz (16.67ms) frames for 6s -> exits Eco Mode cleanly
    let exited = false;
    for (let i = 0; i < 360; i++) {
      now += 16.67;
      if (stepEcoState(state, 16.67, now, CONFIG.performance)) {
        exited = true;
      }
    }
    expect(exited).toBe(true);
    expect(state.isLowDetailMode).toBe(false);
    expect(state.smoothedFrameTime).toBeCloseTo(16.67, 1);
  });

  it("stays in Eco Mode under steady 30fps (33.33ms) load", () => {
    const state = createEcoState();
    let now = 0;
    for (let i = 0; i < 300; i++) {
      now += 33.33;
      stepEcoState(state, 33.33, now, CONFIG.performance);
    }
    expect(state.isLowDetailMode).toBe(true);
  });

  it("enforces hysteresis cooldown so oscillating/spiky frames cannot flap more than once per cooldown window", () => {
    const state = createEcoState();
    let now = 0;
    const transitionTimes: number[] = [];

    // Oscillating frames around threshold (alternating bursts near 17ms and 24ms)
    for (let sec = 0; sec < 30; sec++) {
      const dt = sec % 6 < 3 ? 25 : 16.67;
      const steps = Math.round(1000 / dt);
      for (let s = 0; s < steps; s++) {
        now += dt;
        if (stepEcoState(state, dt, now, CONFIG.performance)) {
          transitionTimes.push(now);
        }
      }
    }

    for (let i = 1; i < transitionTimes.length; i++) {
      expect(transitionTimes[i]! - transitionTimes[i - 1]!).toBeGreaterThanOrEqual(
        CONFIG.performance.transitionCooldownMs,
      );
    }
  });
});
