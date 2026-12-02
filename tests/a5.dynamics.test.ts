// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { velocityToVolume, calculateLoudnessBudget } from "../src/logic/audioMath.js";
import { computeNormalizedDragVelocity } from "../src/logic/coordinates.js";
import { attachInput } from "../src/input.js";
import { getMasterVolume, setMasterVolume } from "../src/audio.js";
import { CONFIG } from "../src/config.js";

describe("Task A5 — H4 normalized drag velocity, tap default, master gain & loudness budget", () => {
  let cleanup: (() => void) | null = null;

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    setMasterVolume(CONFIG.audio.masterGainDefault);
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("exposes volume floor, default, ceiling and maps taps and drag velocities at boundary and typical values", () => {
    const { volumeMin, volumeDefault, volumeMax, dragSpeedFloor, dragSpeedCeiling } = CONFIG.audio;

    expect(volumeMin).toBe(0.25);
    expect(volumeDefault).toBe(0.75);
    expect(volumeMax).toBe(1.0);

    // Taps always use fixed default (no longer pinned to 30% floor)
    expect(velocityToVolume(0, false, volumeMin, volumeDefault, volumeMax, dragSpeedFloor, dragSpeedCeiling)).toBe(0.75);
    expect(velocityToVolume(null, false, volumeMin, volumeDefault, volumeMax, dragSpeedFloor, dragSpeedCeiling)).toBe(0.75);

    // Drag boundaries & midpoint
    expect(velocityToVolume(0, true, volumeMin, volumeDefault, volumeMax, dragSpeedFloor, dragSpeedCeiling)).toBe(volumeMin);
    expect(velocityToVolume(dragSpeedFloor, true, volumeMin, volumeDefault, volumeMax, dragSpeedFloor, dragSpeedCeiling)).toBe(volumeMin);
    const midSpeed = (dragSpeedFloor + dragSpeedCeiling) / 2;
    expect(velocityToVolume(midSpeed, true, volumeMin, volumeDefault, volumeMax, dragSpeedFloor, dragSpeedCeiling)).toBeCloseTo((volumeMin + volumeMax) / 2, 6);
    expect(velocityToVolume(dragSpeedCeiling, true, volumeMin, volumeDefault, volumeMax, dragSpeedFloor, dragSpeedCeiling)).toBe(volumeMax);
    expect(velocityToVolume(10, true, volumeMin, volumeDefault, volumeMax, dragSpeedFloor, dragSpeedCeiling)).toBe(volumeMax);
  });

  it("normalizes drag velocity in px/s to screen short side across different screen sizes", () => {
    const phoneSamples = [
      { x: 0, y: 0, t: 1000 },
      { x: 10, y: 0, t: 1050 }, // 200 px/s on 400px screen = 0.50 screens/s
    ];
    const tabletSamples = [
      { x: 0, y: 0, t: 1000 },
      { x: 20, y: 0, t: 1050 }, // 400 px/s on 800px screen = 0.50 screens/s
    ];
    expect(computeNormalizedDragVelocity(phoneSamples, 1050, 80, 400)).toBeCloseTo(0.5, 6);
    expect(computeNormalizedDragVelocity(tabletSamples, 1050, 80, 800)).toBeCloseTo(0.5, 6);
  });

  it("distinguishes discrete tap, slow drag, and fast drag in input.ts", () => {
    let fakeNow = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => fakeNow);

    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 800;
    canvas.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 400, height: 800, right: 400, bottom: 800, x: 0, y: 0, toJSON: () => {} }) as DOMRect;
    if (!canvas.setPointerCapture) canvas.setPointerCapture = vi.fn();
    document.body.appendChild(canvas);

    const onTap = vi.fn();
    cleanup = attachInput(canvas, onTap);

    // 1. Tap -> isDrag = false
    canvas.dispatchEvent(
      new window.PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "touch",
        clientX: 40,
        clientY: 200,
      }),
    );
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap.mock.calls[0]![4]).toBe(false);

    // 2. Slow drag: +20px in 200ms = 100 px/s -> 0.25 screens/s
    fakeNow = 1200;
    canvas.dispatchEvent(
      new window.PointerEvent("pointermove", {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "touch",
        clientX: 60,
        clientY: 200,
      }),
    );
    expect(onTap).toHaveBeenCalledTimes(2);
    expect(onTap.mock.calls[1]![4]).toBe(true);
    const slowSpeed = onTap.mock.calls[1]![2] as number;

    // 3. Fast drag: step +120px in 40ms after 100ms wait (>95ms throttle)
    fakeNow = 1270;
    canvas.dispatchEvent(
      new window.PointerEvent("pointermove", {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "touch",
        clientX: 65,
        clientY: 200,
      }),
    );
    fakeNow = 1310;
    canvas.dispatchEvent(
      new window.PointerEvent("pointermove", {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "touch",
        clientX: 185,
        clientY: 200,
      }),
    );
    expect(onTap).toHaveBeenCalledTimes(3);
    expect(onTap.mock.calls[2]![4]).toBe(true);
    const fastSpeed = onTap.mock.calls[2]![2] as number;

    expect(fastSpeed).toBeGreaterThan(slowSpeed * 4);
    const slowVol = velocityToVolume(
      slowSpeed,
      true,
      CONFIG.audio.volumeMin,
      CONFIG.audio.volumeDefault,
      CONFIG.audio.volumeMax,
      CONFIG.audio.dragSpeedFloor,
      CONFIG.audio.dragSpeedCeiling,
    );
    const fastVol = velocityToVolume(
      fastSpeed,
      true,
      CONFIG.audio.volumeMin,
      CONFIG.audio.volumeDefault,
      CONFIG.audio.volumeMax,
      CONFIG.audio.dragSpeedFloor,
      CONFIG.audio.dragSpeedCeiling,
    );
    expect(slowVol).toBeLessThan(0.4);
    expect(fastVol).toBe(1.0);
  });

  it("keeps 24 simultaneous max voices below limiter threshold in loudness-budget calculation", () => {
    const budget = calculateLoudnessBudget(CONFIG.audio);

    expect(budget.twentyFourMaxRmsDb).toBeLessThan(budget.limiterThresholdDb);
    expect(budget.headroomBelowLimiterDb).toBeGreaterThan(0);
    // Single tap peak is significantly louder than old 30% floor (0.32 * 0.3 * 1.12 = 0.1075)
    expect(budget.singleTapPeakLinear).toBeGreaterThan(0.14);
    expect(budget.fastDragPeakDb - budget.slowDragPeakDb).toBeGreaterThan(10);
  });

  it("provides clamped master volume getter/setter API", () => {
    expect(getMasterVolume()).toBe(CONFIG.audio.masterGainDefault);
    expect(setMasterVolume(0.5)).toBe(0.5);
    expect(getMasterVolume()).toBe(0.5);
    expect(setMasterVolume(1.5)).toBe(1);
    expect(setMasterVolume(-0.2)).toBe(0);
  });
});
