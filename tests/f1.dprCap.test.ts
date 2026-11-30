// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { attachInput } from "../src/input.js";

describe("Task F1 PIN — uncapped DPR pointer mapping mismatch", () => {
  let cleanup: (() => void) | null = null;
  const origDpr = window.devicePixelRatio;

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    Object.defineProperty(window, "devicePixelRatio", { value: origDpr, configurable: true });
    document.body.innerHTML = "";
  });

  it("currently ignores canvas.width / rect.width scale and multiplies by raw window.devicePixelRatio (3)", () => {
    Object.defineProperty(window, "devicePixelRatio", { value: 3, configurable: true });

    const canvas = document.createElement("canvas");
    // Suppose canvas buffer were capped at 2x (400 * 2 = 800)
    canvas.width = 800;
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

    // Current bug pinned: maps 200 * 3 = 600 instead of 200 * 2 = 400
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap.mock.calls[0]![0]).toBe(600);
    expect(onTap.mock.calls[0]![1]).toBe(1200);
  });
});
