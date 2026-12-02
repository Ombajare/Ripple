// @vitest-environment happy-dom
import { describe, it, expect } from "vitest";
import { getActiveScaleId, setScale, isMagneticTimingEnabled, setMagneticTiming } from "../src/audio.js";
import { DEFAULT_SCALE_ID } from "../src/scales.js";
import { CONFIG } from "../src/config.js";

describe("Task B3 PIN — settings currently do not persist across storage", () => {
  it("writes nothing to localStorage when scale or magnetic grid changes", () => {
    localStorage.clear();
    setScale("hirajoshi");
    setMagneticTiming(false);
    expect(getActiveScaleId()).toBe("hirajoshi");
    expect(isMagneticTimingEnabled()).toBe(false);
    expect(localStorage.getItem("ripple_settings_v1")).toBeNull();

    // Restore defaults
    setScale(DEFAULT_SCALE_ID);
    setMagneticTiming(CONFIG.timing.magneticEnabledDefault);
  });
});
