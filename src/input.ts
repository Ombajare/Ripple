/**
 * input.ts — Pointer Events handler.
 *
 * Uses the Pointer Events API so the same code handles mouse, touch, and
 * stylus. Scroll, zoom, and text-selection on the canvas are handled via
 * CSS (`touch-action: none` on `#canvas` and `overscroll-behavior: none` on
 * `html, body`) so HUD buttons and Feel Test form fields work natively.
 *
 * Dynamics: discrete taps report no drag velocity (isDrag = false), using the
 * fixed default volume. Continuous single-pointer drags measure velocity in px/s
 * normalized to screen short side and emit throttled drag ripples/notes.
 *
 * Multi-touch: detects 3 concurrent active pointers on the canvas once per
 * gesture to toggle the hidden debug panel.
 */

import { CONFIG } from "./config.js";
import {
  mapClientToCanvas,
  getCanvasScale,
  computeNormalizedDragVelocity,
  type PointerSample,
} from "./logic/coordinates.js";
import {
  isThreeFingerCount,
  isDebugKeyShortcut,
  isEditableTarget,
} from "./logic/inputGesture.js";

/**
 * Canvas coordinates are in physical pixels (CSS pixels × effective scale).
 * For taps (isDrag = false), speed is 0. For drags (isDrag = true), speed is
 * velocity in screen-short-sides per second.
 */
export type TapCallback = (
  x: number,
  y: number,
  speed: number,
  tapTimestampMs: number,
  isDrag?: boolean,
) => void;

export type ActivityCallback = () => void;
export type ThreeFingerTapCallback = () => void;

export interface InputOptions {
  /** 3-finger tap and keyboard shortcuts toggle the debug panel (default true). */
  debugGestures?: boolean;
  /** Drags keep spawning while several fingers are down (default false). */
  multiPointerDrag?: boolean;
}

// ─── Speed tracker ────────────────────────────────────────────────────────────

const moveHistory = new Map<number, PointerSample[]>();
const lastDragSpawn = new Map<number, PointerSample>();

function recordMove(id: number, x: number, y: number, t: number): void {
  let buf = moveHistory.get(id);
  if (!buf) {
    buf = [];
    moveHistory.set(id, buf);
  }
  buf.push({ x, y, t });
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
  options: InputOptions = {},
): () => void {
  const debugGestures = options.debugGestures ?? true;
  const multiPointerDrag = options.multiPointerDrag ?? false;
  const dpr = (): number => window.devicePixelRatio || 1;
  const activePointers = new Set<number>();
  let threeFingerTriggered = false;

  function toCssPx(e: PointerEvent): { x: number; y: number; shortSide: number } {
    const rect = canvas.getBoundingClientRect();
    const fallback = dpr();
    const scaleX = getCanvasScale(canvas.width, rect.width, fallback);
    const scaleY = getCanvasScale(canvas.height, rect.height, fallback);
    const pt = mapClientToCanvas(e.clientX, e.clientY, rect.left, rect.top, scaleX, scaleY);
    const shortSide = Math.min(canvas.width || rect.width * fallback, canvas.height || rect.height * fallback);
    return { x: pt.x, y: pt.y, shortSide };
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
    if (debugGestures && !threeFingerTriggered && isThreeFingerCount(activePointers.size)) {
      threeFingerTriggered = true;
      onThreeFingerTap?.();
    }

    const now = performance.now();
    const { x, y } = toCssPx(e);
    moveHistory.set(e.pointerId, [{ x, y, t: now }]);
    lastDragSpawn.set(e.pointerId, { x, y, t: now });

    onActivity?.();
    onTap(x, y, 0, now, false);
  }

  function handlePointerMove(e: PointerEvent): void {
    if (e.target !== canvas) return;
    onActivity?.();

    if (
      !activePointers.has(e.pointerId) ||
      (!multiPointerDrag && activePointers.size !== 1) ||
      threeFingerTriggered
    ) {
      return;
    }

    const now = performance.now();
    const { x, y, shortSide } = toCssPx(e);
    recordMove(e.pointerId, x, y, now);

    const lastSpawn = lastDragSpawn.get(e.pointerId);
    if (!lastSpawn) return;

    const minDist = shortSide * CONFIG.input.dragSpawnMinDistanceRatio;
    const dx = x - lastSpawn.x;
    const dy = y - lastSpawn.y;

    if (
      dx * dx + dy * dy >= minDist * minDist &&
      now - lastSpawn.t >= CONFIG.input.dragSpawnIntervalMs
    ) {
      const normSpeed = computeNormalizedDragVelocity(
        moveHistory.get(e.pointerId),
        now,
        CONFIG.input.sampleWindowMs,
        shortSide,
      );
      lastDragSpawn.set(e.pointerId, { x, y, t: now });
      onTap(x, y, normSpeed, now, true);
    }
  }

  function handlePointerUp(e: PointerEvent): void {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 3) {
      threeFingerTriggered = false;
    }
    moveHistory.delete(e.pointerId);
    lastDragSpawn.delete(e.pointerId);
    onActivity?.();
  }

  function handleKeyDown(e: KeyboardEvent): void {
    if (!debugGestures || isEditableTarget(e.target)) return;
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
    lastDragSpawn.clear();
    activePointers.clear();
    threeFingerTriggered = false;
  };
}
