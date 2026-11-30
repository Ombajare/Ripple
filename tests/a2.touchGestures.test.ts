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

  const hud = document.createElement("div");
  hud.id = "hud";
  const hudBtn = document.createElement("button");
  hudBtn.id = "btn-magnetic";
  hud.appendChild(hudBtn);

  const input = document.createElement("input");
  input.id = "ft-tester-id";

  const textarea = document.createElement("textarea");
  textarea.id = "ft-notes";

  document.body.appendChild(canvas);
  document.body.appendChild(hud);
  document.body.appendChild(input);
  document.body.appendChild(textarea);

  return { canvas, hud, hudBtn, input, textarea };
}

describe("Task A2 — touch, gestures, and HUD target filtering", () => {
  let cleanup: (() => void) | null = null;

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    document.body.innerHTML = "";
  });

  it("triggers a single ring tap on touch pointerdown with speed 0", () => {
    const { canvas } = setupDom();
    const onTap = vi.fn();
    cleanup = attachInput(canvas, onTap);

    canvas.dispatchEvent(
      new window.PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "touch",
        clientX: 150,
        clientY: 300,
      }),
    );

    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap.mock.calls[0]![2]).toBe(0);
  });

  it("triggers 3-finger debug gesture exactly once (no double-fire across touchstart + pointerdown)", () => {
    const { canvas } = setupDom();
    const onTap = vi.fn();
    const onThreeFinger = vi.fn();
    cleanup = attachInput(canvas, onTap, undefined, onThreeFinger);

    // Browser touchstart + 3 pointerdown events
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
    // 4th finger while 3 are held does not re-fire
    canvas.dispatchEvent(
      new window.PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        pointerId: 4,
        pointerType: "touch",
        clientX: 140,
        clientY: 200,
      }),
    );

    expect(onThreeFinger).toHaveBeenCalledTimes(1);

    // Release pointers, then a fresh 3-finger gesture can toggle again
    for (let id = 1; id <= 4; id++) {
      canvas.dispatchEvent(
        new window.PointerEvent("pointerup", { bubbles: true, pointerId: id, pointerType: "touch" }),
      );
    }
    for (let id = 5; id <= 7; id++) {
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

    expect(onThreeFinger).toHaveBeenCalledTimes(2);
  });

  it("does not suppress window touchstart/touchmove/wheel on HUD buttons or Feel Test inputs, and spawns no ring", () => {
    const { canvas, hudBtn, input, textarea } = setupDom();
    const onTap = vi.fn();
    cleanup = attachInput(canvas, onTap);

    for (const target of [hudBtn, input, textarea]) {
      const ts = new window.Event("touchstart", { bubbles: true, cancelable: true });
      const tm = new window.Event("touchmove", { bubbles: true, cancelable: true });
      const wh = new window.Event("wheel", { bubbles: true, cancelable: true });
      target.dispatchEvent(ts);
      target.dispatchEvent(tm);
      target.dispatchEvent(wh);
      expect(ts.defaultPrevented).toBe(false);
      expect(tm.defaultPrevented).toBe(false);
      expect(wh.defaultPrevented).toBe(false);

      target.dispatchEvent(
        new window.PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: 10,
          pointerType: "touch",
          clientX: 10,
          clientY: 10,
        }),
      );
    }

    expect(onTap).not.toHaveBeenCalled();

    // Verify form fields can focus
    input.focus();
    expect(document.activeElement).toBe(input);
    textarea.focus();
    expect(document.activeElement).toBe(textarea);
  });

  it("does not trigger debug key shortcut when typing inside Feel Test input or textarea", () => {
    const { canvas, textarea } = setupDom();
    const onThreeFinger = vi.fn();
    cleanup = attachInput(canvas, vi.fn(), undefined, onThreeFinger);

    textarea.dispatchEvent(
      new window.KeyboardEvent("keydown", { bubbles: true, code: "KeyD", shiftKey: true }),
    );
    textarea.dispatchEvent(
      new window.KeyboardEvent("keydown", { bubbles: true, code: "Backquote" }),
    );
    expect(onThreeFinger).not.toHaveBeenCalled();

    // Outside editable targets, shortcut still works
    window.dispatchEvent(
      new window.KeyboardEvent("keydown", { bubbles: true, code: "Backquote" }),
    );
    expect(onThreeFinger).toHaveBeenCalledTimes(1);
  });

  it("suppresses contextmenu on canvas while keeping desktop mouse taps working", () => {
    const { canvas } = setupDom();
    const onTap = vi.fn();
    cleanup = attachInput(canvas, onTap);

    const ctxEvt = new window.Event("contextmenu", { bubbles: true, cancelable: true });
    canvas.dispatchEvent(ctxEvt);
    expect(ctxEvt.defaultPrevented).toBe(true);

    canvas.dispatchEvent(
      new window.PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "mouse",
        clientX: 200,
        clientY: 400,
      }),
    );
    expect(onTap).toHaveBeenCalledTimes(1);
  });
});
