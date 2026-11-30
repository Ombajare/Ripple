/**
 * input.ts — Pointer Events handler.
 *
 * Uses the Pointer Events API so the same code handles mouse, touch, and
 * stylus. Scroll, zoom, and text-selection on the canvas are handled via
 * CSS (`touch-action: none` on `#canvas` and `overscroll-behavior: none` on
 * `html, body`) so HUD buttons and Feel Test form fields work natively.
 *
 * Multi-touch: detects 3 concurrent active pointers on the canvas once per
 * gesture to toggle the hidden debug panel.
 */

import {
  mapClientToCanvas,
  getCanvasScale,
  computePointerSpeed,
  type PointerSample,
} from "./logic/coordinates.js";
import {
  isThreeFingerCount,
  isDebugKeyShortcut,
  isEditableTarget,
} from "./logic/inputGesture.js";

/** Canvas coordinates are in physical pixels (CSS pixels × effective scale). */
export type TapCallback = (
  x: number,
  y: number,
  speed: number,
  tapTimestampMs: number,
) => void;

export type ActivityCallback = () => void;
export type ThreeFingerTapCallback = () => void;

// ─── Speed tracker ────────────────────────────────────────────────────────────

const SAMPLE_WINDOW_MS = 80;
const moveHistory = new Map<number, PointerSample[]>();

function recordMove(id: number, x: number, y: number): void {
  let buf = moveHistory.get(id);
  if (!buf) {
    buf = [];
    moveHistory.set(id, buf);
  }
  buf.push({ x, y, t: performance.now() });
  if (buf.length > 8) buf.splice(0, buf.length - 8);
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Attach all input listeners to the canvas element.
 *
 * Returns a cleanup function that removes all listeners.
 */
export function attachInput(
  canvas: HTMLCanvasElement,
  onTap: TapCallback,
  onActivity?: ActivityCallback,
  onThreeFingerTap?: ThreeFingerTapCallback,
): () => void {
  const dpr = (): number => window.devicePixelRatio || 1;
  const activePointers = new Set<number>();
  let threeFingerTriggered = false;

  function toCssPx(e: PointerEvent): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    const fallback = dpr();
    const scaleX = getCanvasScale(canvas.width, rect.width, fallback);
    const scaleY = getCanvasScale(canvas.height, rect.height, fallback);
    return mapClientToCanvas(e.clientX, e.clientY, rect.left, rect.top, scaleX, scaleY);
  }

  function handlePointerDown(e: PointerEvent): void {
    if (e.target !== canvas) return;

    e.preventDefault();
    try {
      canvas.setPointerCapture?.(e.pointerId);
    } catch {
      /* synthetic test events may not have an active pointer */
    }

    activePointers.add(e.pointerId);

    // Single trigger for 3-finger gesture per touch sequence
    if (!threeFingerTriggered && isThreeFingerCount(activePointers.size)) {
      threeFingerTriggered = true;
      onThreeFingerTap?.();
    }

    const { x, y } = toCssPx(e);
    const speed = computePointerSpeed(
      moveHistory.get(e.pointerId),
      performance.now(),
      SAMPLE_WINDOW_MS,
    );
    moveHistory.delete(e.pointerId);

    onActivity?.();
    onTap(x, y, speed, performance.now());
  }

  function handlePointerMove(e: PointerEvent): void {
    if (e.target !== canvas) return;
    const { x, y } = toCssPx(e);
    recordMove(e.pointerId, x, y);
    onActivity?.();
  }

  function handlePointerUp(e: PointerEvent): void {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 3) {
      threeFingerTriggered = false;
    }
    moveHistory.delete(e.pointerId);
    onActivity?.();
  }

  function handleKeyDown(e: KeyboardEvent): void {
    if (isEditableTarget(e.target)) return;
    // Desktop convenience shortcut: Backquote (`) or Shift+D toggles debug
    if (isDebugKeyShortcut(e.code, e.shiftKey)) {
      onThreeFingerTap?.();
    }
  }

  function handleContextMenu(e: Event): void {
    e.preventDefault();
  }

  canvas.addEventListener("pointerdown", handlePointerDown);
  canvas.addEventListener("pointermove", handlePointerMove);
  canvas.addEventListener("pointerup", handlePointerUp);
  canvas.addEventListener("pointercancel", handlePointerUp);
  canvas.addEventListener("lostpointercapture", handlePointerUp);
  canvas.addEventListener("contextmenu", handleContextMenu);

  window.addEventListener("keydown", handleKeyDown);

  return function cleanup(): void {
    canvas.removeEventListener("pointerdown", handlePointerDown);
    canvas.removeEventListener("pointermove", handlePointerMove);
    canvas.removeEventListener("pointerup", handlePointerUp);
    canvas.removeEventListener("pointercancel", handlePointerUp);
    canvas.removeEventListener("lostpointercapture", handlePointerUp);
    canvas.removeEventListener("contextmenu", handleContextMenu);
    window.removeEventListener("keydown", handleKeyDown);
    moveHistory.clear();
    activePointers.clear();
    threeFingerTriggered = false;
  };
}
