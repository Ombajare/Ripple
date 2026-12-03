/**
 * sleepTimer.ts — Parent-set bedtime timer: awake → drowsy (gentle dim-down) → asleep.
 * Counting starts at the first touch, not at page load.
 */

export type SleepPhase = "awake" | "drowsy" | "asleep";

export interface SleepTimer {
  setMinutes(minutes: number): void;
  getMinutes(): number;
  /** Start counting (no-op if already started or the timer is off). */
  start(nowMs: number): void;
  tick(nowMs: number): SleepPhase;
  /** 0..1 progress through the drowsy phase (1 once asleep, 0 while awake). */
  drowsyProgress(nowMs: number): number;
  /** Parent wake-up: restarts a full period. */
  wake(nowMs: number): void;
}

export function createSleepTimer(drowsyMs: number): SleepTimer {
  let minutes = 0;
  let startedAt: number | null = null;

  const limitMs = (): number => minutes * 60_000;

  return {
    setMinutes(m: number): void {
      minutes = Number.isFinite(m) && m > 0 ? m : 0;
      if (startedAt !== null) startedAt = null; // restart from the next touch
    },
    getMinutes(): number {
      return minutes;
    },
    start(nowMs: number): void {
      if (minutes > 0 && startedAt === null) startedAt = nowMs;
    },
    tick(nowMs: number): SleepPhase {
      if (minutes <= 0 || startedAt === null) return "awake";
      const elapsed = nowMs - startedAt;
      if (elapsed < limitMs()) return "awake";
      if (elapsed < limitMs() + drowsyMs) return "drowsy";
      return "asleep";
    },
    drowsyProgress(nowMs: number): number {
      if (minutes <= 0 || startedAt === null) return 0;
      const into = nowMs - startedAt - limitMs();
      if (into <= 0) return 0;
      return Math.min(1, into / drowsyMs);
    },
    wake(nowMs: number): void {
      startedAt = minutes > 0 ? nowMs : null;
    },
  };
}
