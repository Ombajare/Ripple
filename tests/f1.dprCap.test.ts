// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { attachInput } from "../src/input.js";
import { getEffectiveDpr, getCanvasScale, mapClientToCanvas } from "../src/logic/coordinates.js";
import { CONFIG } from "../src/config.js";

describe("Task F1 — DPR cap (2 standard, 1.5 eco) and coordinate mapping", () => {
  let cleanup: (() => void) | null = null;
  const origDpr = window.devicePixelRatio;

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    Object.defineProperty(window, "devicePixelRatio", { value: origDpr, configurable: true });
    document.body.innerHTML = "";
  });

  it("caps devicePixelRatio at 2 in standard mode and 1.5 in eco mode", () => {
    const { maxDpr, dprCapEnabled } = CONFIG.renderer;
    const { ecoMaxDpr } = CONFIG.performance;

    expect(getEffectiveDpr(1, false, maxDpr, ecoMaxDpr, dprCapEnabled)).toBe(1);
    expect(getEffectiveDpr(1, true, maxDpr, ecoMaxDpr, dprCapEnabled)).toBe(1);
    expect(getEffectiveDpr(2, false, maxDpr, ecoMaxDpr, dprCapEnabled)).toBe(2);
    expect(getEffectiveDpr(2, true, maxDpr, ecoMaxDpr, dprCapEnabled)).toBe(1.5);
    expect(getEffectiveDpr(3, false, maxDpr, ecoMaxDpr, dprCapEnabled)).toBe(2);
    expect(getEffectiveDpr(3, true, maxDpr, ecoMaxDpr, dprCapEnabled)).toBe(1.5);
    expect(getEffectiveDpr(0, false, maxDpr, ecoMaxDpr, dprCapEnabled)).toBe(1);
    expect(getEffectiveDpr(3, false, maxDpr, ecoMaxDpr, false)).toBe(3);
  });

  it("maps pointer coordinates within 1 CSS px across dpr = 1, 2, 3 in standard and eco modes", () => {
    const cssWidth = 393.3;
    const cssHeight = 851.7;
    const tapCssX = 197.2;
    const tapCssY = 612.8;

    for (const rawDpr of [1, 2, 3]) {
      for (const isEco of [false, true]) {
        const effDpr = getEffectiveDpr(rawDpr, isEco, 2, 1.5, true);
        const canvasW = Math.floor(cssWidth * effDpr);
        const canvasH = Math.floor(cssHeight * effDpr);
        const scaleX = getCanvasScale(canvasW, cssWidth, effDpr);
        const scaleY = getCanvasScale(canvasH, cssHeight, effDpr);
        const pt = mapClientToCanvas(tapCssX, tapCssY, 0, 0, scaleX, scaleY);

        const recoveredCssX = (pt.x / canvasW) * cssWidth;
        const recoveredCssY = (pt.y / canvasH) * cssHeight;
        expect(Math.abs(recoveredCssX - tapCssX)).toBeLessThan(1);
        expect(Math.abs(recoveredCssY - tapCssY)).toBeLessThan(1);
      }
    }
  });

  it("maps touch pointerdown accurately on a 3x phone when canvas is capped to 2x or 1.5x", () => {
    Object.defineProperty(window, "devicePixelRatio", { value: 3, configurable: true });

    const canvas = document.createElement("canvas");
    canvas.width = 800; // 400 * 2 (standard DPR cap)
    canvas.height = 1600;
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
        clientX: 200,
        clientY: 400,
      }),
    );

    // Maps to exact center (400, 800) on 2x canvas
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap.mock.calls[0]![0]).toBe(400);
    expect(onTap.mock.calls[0]![1]).toBe(800);

    // Simulate Eco mode resize (1.5x -> 600x1200)
    canvas.width = 600;
    canvas.height = 1200;

    canvas.dispatchEvent(
      new window.PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        pointerId: 2,
        pointerType: "touch",
        clientX: 200,
        clientY: 400,
      }),
    );

    // Maps to exact center (300, 600) on 1.5x eco canvas
    expect(onTap).toHaveBeenCalledTimes(2);
    expect(onTap.mock.calls[1]![0]).toBe(300);
    expect(onTap.mock.calls[1]![1]).toBe(600);
  });
});
