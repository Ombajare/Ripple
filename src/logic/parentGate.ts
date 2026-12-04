/**
 * parentGate.ts — Press-and-hold gate that keeps settings away from small hands.
 * `update()` returns true exactly once per press, when the hold time is reached.
 */

export interface HoldGate {
  press(nowMs: number): void;
  release(): void;
  isHolding(): boolean;
  /** 0..1 progress of the current hold. */
  progress(nowMs: number): number;
  /** Call every frame while held; true once when the hold completes. */
  update(nowMs: number): boolean;
}

export function createHoldGate(holdMs: number): HoldGate {
  let startedAt: number | null = null;
  let fired = false;

  return {
    press(nowMs: number): void {
      startedAt = nowMs;
      fired = false;
    },
    release(): void {
      startedAt = null;
      fired = false;
    },
    isHolding(): boolean {
      return startedAt !== null;
    },
    progress(nowMs: number): number {
      if (startedAt === null) return 0;
      return Math.max(0, Math.min(1, (nowMs - startedAt) / holdMs));
    },
    update(nowMs: number): boolean {
      if (startedAt === null || fired) return false;
      if (nowMs - startedAt >= holdMs) {
        fired = true;
        return true;
      }
      return false;
    },
  };
}
