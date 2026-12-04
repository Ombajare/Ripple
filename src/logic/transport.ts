/**
 * logic/transport.ts — Pure AudioContext-clocked musical transport & lookahead scheduler math.
 *
 * Timing is anchored strictly to AudioContext seconds (never setTimeout/rAF counts).
 * A monotonically advancing `nextScheduleStep` cursor guarantees zero duplicate step
 * scheduling across lookahead ticks and live tempo changes.
 */

export const MIN_BPM = 60;
export const MAX_BPM = 160;
export const DEFAULT_STUDIO_BPM = 90;
export const STEPS_PER_BAR = 16;
export const SUPPORTED_LOOP_BARS = [1, 2, 4] as const;

export type LoopBars = (typeof SUPPORTED_LOOP_BARS)[number];
export type TransportStatus = "stopped" | "playing" | "paused";

export interface TransportState {
  status: TransportStatus;
  bpm: number;
  bars: LoopBars;
  stepsPerBar: number;
  swingRatio: number;
  epoch: number;
  anchorAudioTime: number;
  anchorStep: number;
  nextScheduleStep: number;
  pausedAtStep: number;
}

export interface ScheduledStepSlot {
  stepNumber: number;
  loopStepIndex: number;
  audioTime: number;
  epoch: number;
}

export interface TransportPosition {
  bar: number;
  beat: number;
  stepInBar: number;
  stepInBeat: number;
  loopStepIndex: number;
  totalSteps: number;
}

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return DEFAULT_STUDIO_BPM;
  return Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(bpm)));
}

export function normalizeLoopBars(bars: number): LoopBars {
  if (bars === 1 || bars === 2 || bars === 4) return bars;
  return 2;
}

/** Duration of one 16th-note step in seconds (4 steps per beat). */
export function stepDurationS(bpm: number): number {
  return 60 / clampBpm(bpm) / 4;
}

export function totalStepsForBars(bars: LoopBars, stepsPerBar = STEPS_PER_BAR): number {
  return bars * stepsPerBar;
}

export function stepToPosition(
  loopStepIndex: number,
  stepsPerBar = STEPS_PER_BAR,
  bars: LoopBars = 1,
): TransportPosition {
  const totalSteps = totalStepsForBars(bars, stepsPerBar);
  const wrapped = ((Math.floor(loopStepIndex) % totalSteps) + totalSteps) % totalSteps;
  const bar = Math.floor(wrapped / stepsPerBar);
  const stepInBar = wrapped % stepsPerBar;
  const beat = Math.floor(stepInBar / 4);
  const stepInBeat = stepInBar % 4;
  return {
    bar,
    beat,
    stepInBar,
    stepInBeat,
    loopStepIndex: wrapped,
    totalSteps,
  };
}

export function createTransportState(options?: {
  bpm?: number;
  bars?: LoopBars;
  swingRatio?: number;
}): TransportState {
  return {
    status: "stopped",
    bpm: clampBpm(options?.bpm ?? DEFAULT_STUDIO_BPM),
    bars: normalizeLoopBars(options?.bars ?? 2),
    stepsPerBar: STEPS_PER_BAR,
    swingRatio: Math.max(0, Math.min(0.25, options?.swingRatio ?? 0)),
    epoch: 0,
    anchorAudioTime: 0,
    anchorStep: 0,
    nextScheduleStep: 0,
    pausedAtStep: 0,
  };
}

export function getCurrentStepFloat(state: TransportState, audioTime: number): number {
  if (state.status === "stopped") return 0;
  if (state.status === "paused") return state.pausedAtStep;
  const elapsed = Math.max(0, audioTime - state.anchorAudioTime);
  return state.anchorStep + elapsed / stepDurationS(state.bpm);
}

export function getTransportPosition(state: TransportState, audioTime: number): TransportPosition {
  const stepFloat = getCurrentStepFloat(state, audioTime);
  return stepToPosition(Math.floor(stepFloat), state.stepsPerBar, state.bars);
}

export function startTransport(state: TransportState, audioTime: number): void {
  state.epoch++;
  state.status = "playing";
  state.anchorAudioTime = audioTime;
  state.anchorStep = 0;
  state.nextScheduleStep = 0;
  state.pausedAtStep = 0;
}

export function pauseTransport(state: TransportState, audioTime: number): void {
  if (state.status !== "playing") return;
  state.pausedAtStep = getCurrentStepFloat(state, audioTime);
  state.status = "paused";
  state.epoch++;
}

export function resumeTransport(state: TransportState, audioTime: number): void {
  if (state.status === "playing") return;
  if (state.status === "stopped") {
    startTransport(state, audioTime);
    return;
  }
  state.epoch++;
  state.status = "playing";
  state.anchorAudioTime = audioTime;
  state.anchorStep = state.pausedAtStep;
  state.nextScheduleStep = Math.ceil(state.pausedAtStep);
}

export function stopTransport(state: TransportState): void {
  state.epoch++;
  state.status = "stopped";
  state.anchorAudioTime = 0;
  state.anchorStep = 0;
  state.nextScheduleStep = 0;
  state.pausedAtStep = 0;
}

export function setTransportBpm(state: TransportState, nextBpm: number, audioTime: number): void {
  const clamped = clampBpm(nextBpm);
  if (clamped === state.bpm) return;
  if (state.status === "playing") {
    // Re-anchor at current musical position so tempo changes smoothly without duplicate steps.
    const currentStep = getCurrentStepFloat(state, audioTime);
    state.anchorStep = currentStep;
    state.anchorAudioTime = audioTime;
    state.epoch++;
  }
  state.bpm = clamped;
}

export function setTransportBars(state: TransportState, bars: LoopBars): void {
  state.bars = normalizeLoopBars(bars);
  const total = totalStepsForBars(state.bars, state.stepsPerBar);
  if (state.pausedAtStep >= total) {
    state.pausedAtStep = state.pausedAtStep % total;
  }
}

/**
 * Computes the AudioContext timestamp for `stepNumber` from the current anchor.
 */
export function stepNumberToAudioTime(state: TransportState, stepNumber: number): number {
  const dur = stepDurationS(state.bpm);
  const isOdd = stepNumber % 2 !== 0;
  const swingOffset = isOdd ? state.swingRatio * dur : 0;
  return state.anchorAudioTime + (stepNumber - state.anchorStep) * dur + swingOffset;
}

/**
 * Collects all unscheduled steps falling within `[audioTime, audioTime + lookaheadS]`
 * and advances `nextScheduleStep` so no step can ever be scheduled twice.
 */
export function collectDueSteps(
  state: TransportState,
  audioTime: number,
  lookaheadS: number,
): ScheduledStepSlot[] {
  if (state.status !== "playing") return [];

  const horizon = audioTime + Math.max(0, lookaheadS);
  const total = totalStepsForBars(state.bars, state.stepsPerBar);
  const due: ScheduledStepSlot[] = [];

  // Safety guard prevents runaway loops if audioTime jumps far ahead after tab sleep.
  let guard = 0;
  while (guard++ < 64) {
    const stepNumber = state.nextScheduleStep;
    const targetTime = stepNumberToAudioTime(state, stepNumber);
    if (targetTime > horizon) break;

    state.nextScheduleStep = stepNumber + 1;
    // Skip steps that fell significantly in the past (e.g. backgrounded tab)
    if (targetTime < audioTime - 0.05) continue;

    due.push({
      stepNumber,
      loopStepIndex: ((stepNumber % total) + total) % total,
      audioTime: Math.max(audioTime, targetTime),
      epoch: state.epoch,
    });
  }

  return due;
}
