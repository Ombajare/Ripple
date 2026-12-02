import { describe, it, expect } from "vitest";
import * as renderer from "../src/renderer.js";

describe("Task A8 PIN — legacy Eco Mode lock-in at 60Hz and broken getFrameTimeMetrics", () => {
  it("pins that legacy <16ms exit never triggers on 16.67ms 60Hz frames and getFrameTimeMetrics exists", () => {
    let isLowDetailMode = false;
    let smoothed = 16.6;
    let slowDur = 0;

    // 2.5s of 33.33ms frames enters eco mode
    for (let t = 0; t < 2500; t += 33.33) {
      const dt = 33.33;
      smoothed = smoothed * 0.9 + dt * 0.1;
      if (dt > 20) {
        slowDur += dt;
        if (slowDur >= 2000) isLowDetailMode = true;
      }
    }
    expect(isLowDetailMode).toBe(true);

    // 10 seconds of steady 60Hz (16.67ms) frames NEVER exits because smoothed >= 16ms
    for (let t = 0; t < 10_000; t += 16.67) {
      const dt = 16.67;
      smoothed = smoothed * 0.9 + dt * 0.1;
      slowDur = Math.max(0, slowDur - dt * 0.4);
      if (slowDur === 0 && smoothed < 16) isLowDetailMode = false;
    }
    expect(isLowDetailMode).toBe(true);
    expect(typeof (renderer as Record<string, unknown>).getFrameTimeMetrics).toBe("function");
  });
});
