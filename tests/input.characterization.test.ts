// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { attachInput } from "../src/input.js";

describe("R0 characterization — touch pointerdown input", () => {
  let cleanup: (() => void) | null = null;

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    document.body.innerHTML = "";
  });

  it("reports speed 0 on touch pointerdown", () => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 800;
    canvas.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 400, height: 800, right: 400, bottom: 800, x: 0, y: 0, toJSON: () => {} }) as DOMRect;
    if (!canvas.setPointerCapture) {
      canvas.setPointerCapture = vi.fn();
    }
    document.body.appendChild(canvas);

    const onTap = vi.fn();
    cleanup = attachInput(canvas, onTap);

    const evt = new window.PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: "touch",
      clientX: 120,
      clientY: 240,
    });
    canvas.dispatchEvent(evt);

    expect(onTap).toHaveBeenCalledTimes(1);
    const [x, y, speed] = onTap.mock.calls[0]!;
    expect(x).toBe(120);
    expect(y).toBe(240);
    expect(speed).toBe(0);
  });
});
