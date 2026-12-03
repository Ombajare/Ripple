// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { attachInput } from "../src/input.js";

function makeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 400;
  canvas.height = 800;
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 400, height: 800, right: 400, bottom: 800, x: 0, y: 0, toJSON: () => {} }) as DOMRect;
  if (!canvas.setPointerCapture) canvas.setPointerCapture = vi.fn();
  document.body.appendChild(canvas);
  return canvas;
}

function down(canvas: HTMLCanvasElement, id: number, x = 100, y = 100): void {
  canvas.dispatchEvent(
    new window.PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: id, pointerType: "touch", clientX: x, clientY: y }),
  );
}

describe("K11 toddler-proof input", () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => {
    cleanup?.();
    cleanup = null;
    document.body.innerHTML = "";
  });

  it("a three-finger palm opens the debug panel in the original build…", () => {
    const canvas = makeCanvas();
    const onThree = vi.fn();
    cleanup = attachInput(canvas, vi.fn(), undefined, onThree);
    down(canvas, 1);
    down(canvas, 2);
    down(canvas, 3);
    expect(onThree).toHaveBeenCalledTimes(1);
  });

  it("…but never in kids mode, and keyboard shortcuts are off too", () => {
    const canvas = makeCanvas();
    const onThree = vi.fn();
    const onTap = vi.fn();
    cleanup = attachInput(canvas, onTap, undefined, onThree, { debugGestures: false });
    down(canvas, 1);
    down(canvas, 2);
    down(canvas, 3);
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Backquote" }));
    expect(onThree).not.toHaveBeenCalled();
    expect(onTap).toHaveBeenCalledTimes(3); // every finger still makes a ripple
  });

  it("drags keep working with several fingers down when multiPointerDrag is on", () => {
    const canvas = makeCanvas();
    const onTap = vi.fn();
    cleanup = attachInput(canvas, onTap, undefined, undefined, { debugGestures: false, multiPointerDrag: true });
    down(canvas, 1, 50, 50);
    down(canvas, 2, 300, 300);
    onTap.mockClear();
    vi.spyOn(performance, "now").mockReturnValue(10_000);
    canvas.dispatchEvent(
      new window.PointerEvent("pointermove", { bubbles: true, pointerId: 1, pointerType: "touch", clientX: 250, clientY: 50 }),
    );
    expect(onTap.mock.calls.some((c) => c[4] === true)).toBe(true);
    vi.restoreAllMocks();
  });
});
