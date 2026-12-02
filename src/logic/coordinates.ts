/**
 * logic/coordinates.ts — Pure coordinate mapping, DPR capping, and pointer speed calculation.
 */

export interface PointerSample {
  x: number;
  y: number;
  t: number;
}

export function getEffectiveDpr(
  devicePixelRatio: number,
  isEcoMode: boolean,
  maxDpr: number,
  ecoMaxDpr: number,
  capEnabled = true,
): number {
  const raw = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  if (!capEnabled) return raw;
  const cap = isEcoMode ? ecoMaxDpr : maxDpr;
  return Math.min(raw, cap);
}

export function getCanvasScale(
  canvasDim: number,
  rectDim: number,
  fallbackScale = 1,
): number {
  return rectDim > 0 && canvasDim > 0 ? canvasDim / rectDim : fallbackScale;
}

export function mapClientToCanvas(
  clientX: number,
  clientY: number,
  rectLeft: number,
  rectTop: number,
  scaleX: number,
  scaleY: number = scaleX,
): { x: number; y: number } {
  return {
    x: (clientX - rectLeft) * scaleX,
    y: (clientY - rectTop) * scaleY,
  };
}

export function computePointerSpeed(
  samples: readonly PointerSample[] | undefined,
  nowMs: number,
  windowMs: number,
): number {
  if (!samples || samples.length < 2) return 0;

  const recent = samples.filter((s) => nowMs - s.t < windowMs);
  if (recent.length < 2) return 0;

  const first = recent[0]!;
  const last = recent[recent.length - 1]!;
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const dt = last.t - first.t;
  return dt > 0 ? Math.sqrt(dx * dx + dy * dy) / dt : 0;
}

/**
 * Computes pointer velocity in px/s and normalizes by the screen short side,
 * returning dimensionless screen-short-sides per second.
 */
export function computeNormalizedDragVelocity(
  samples: readonly PointerSample[] | undefined,
  nowMs: number,
  windowMs: number,
  screenShortSidePx: number,
): number {
  const pxPerMs = computePointerSpeed(samples, nowMs, windowMs);
  if (pxPerMs <= 0 || screenShortSidePx <= 0) return 0;
  return (pxPerMs * 1000) / screenShortSidePx;
}
