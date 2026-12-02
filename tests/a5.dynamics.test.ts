// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { speedToVolume } from "../src/logic/audioMath.js";
import { attachInput } from "../src/input.js";
import { CONFIG } from "../src/config.js";

describe("Task A5 PIN — H4 30% tap floor and missing drag velocity dynamics", () => {
  let cleanup: (() => void) | null = null;

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    document.body.innerHTML = "";
  });

  it("pins touch taps to the 30% floor (0.3) and emits no drag notes on pointermove", () => {
    // 1. speed=0 maps to 0.3 floor
    expect(
      speedToVolume(0, CONFIG.audio.volumeMin, CONFIG.audio.volumeMax, CONFIG.audio.speedScale),
    ).toBeCloseTo(0.3, 6);

    // 2. Dragging while pointer is down emits nothing beyond initial pointerdown
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 800;
    canvas.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 400, height: 800, right: 400, bottom: 800, x: 0, y: 0, toJSON: () => {} }) as DOMRect;
    if (!canvas.setPointerCapture) canvas.setPointerCapture = vi.fn();
    document.body.appendChild(canvas);

    const onTap = vi.fn();
    cleanup = attachInput(canvas, onTap);

    canvas.dispatchEvent(
      new window.PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "touch",
        clientX: 50,
        clientY: 200,
      }),
    );

    canvas.dispatchEvent(
      new window.PointerEvent("pointermove", {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "touch",
        clientX: 300,
        clientY: 200,
      }),
    );

    // Bug pinned: tap reported speed=0 (30% floor) and drag move emitted no dynamic events
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap.mock.calls[0]![2]).toBe(0);
    expect("volumeDefault" in CONFIG.audio).toBe(false);
    expect("masterGainDefault" in CONFIG.audio).toBe(false);
  });
});
