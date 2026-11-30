// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { attachInput } from "../src/input.js";

function setupDom() {
  const canvas = document.createElement("canvas");
  canvas.id = "canvas";
  canvas.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 400, height: 800, right: 400, bottom: 800, x: 0, y: 0, toJSON: () => {} }) as DOMRect;
  if (!canvas.setPointerCapture) {
    canvas.setPointerCapture = vi.fn();
  }

  const hudBtn = document.createElement("button");
  hudBtn.id = "btn-magnetic";

  const textarea = document.createElement("textarea");
  textarea.id = "ft-notes";

  document.body.appendChild(canvas);
  document.body.appendChild(hudBtn);
  document.body.appendChild(textarea);

  return { canvas, hudBtn, textarea };
}

describe("Task A2 PIN — current buggy touch & gesture behaviour", () => {
  let cleanup: (() => void) | null = null;

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    document.body.innerHTML = "";
  });

  it("double-fires onThreeFingerTap when 3-finger touchstart and pointerdown both fire", () => {
    const { canvas } = setupDom();
    const onTap = vi.fn();
    const onThreeFinger = vi.fn();
    cleanup = attachInput(canvas, onTap, undefined, onThreeFinger);

    // Simulate browser firing touchstart(3 touches) + 3 pointerdown events
    const touchEvt = new window.Event("touchstart", { bubbles: true, cancelable: true }) as unknown as TouchEvent;
    Object.defineProperty(touchEvt, "touches", { value: [{}, {}, {}] });
    canvas.dispatchEvent(touchEvt);

    for (let id = 1; id <= 3; id++) {
      canvas.dispatchEvent(
        new window.PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: id,
          pointerType: "touch",
          clientX: 100 + id * 10,
          clientY: 200,
        }),
      );
    }

    // Bug pinned: triggers twice (once from touchstart, once from 3rd pointerdown)
    expect(onThreeFinger).toHaveBeenCalledTimes(2);
  });

  it("calls preventDefault on window touchstart even when target is a HUD button or Feel Test textarea", () => {
    const { canvas, hudBtn, textarea } = setupDom();
    cleanup = attachInput(canvas, vi.fn());

    const btnTouch = new window.Event("touchstart", { bubbles: true, cancelable: true });
    hudBtn.dispatchEvent(btnTouch);
    expect(btnTouch.defaultPrevented).toBe(true);

    const taTouch = new window.Event("touchstart", { bubbles: true, cancelable: true });
    textarea.dispatchEvent(taTouch);
    expect(taTouch.defaultPrevented).toBe(true);
  });
});
