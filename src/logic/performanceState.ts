/**
 * logic/performanceState.ts — Adaptive Eco Mode state machine with hysteresis.
 */

export interface EcoConfig {
  frameTimeThresholdMs: number;
  slowDurationThresholdMs: number;
  recoveryFrameTimeThresholdMs: number;
  recoveryDurationThresholdMs: number;
  transitionCooldownMs: number;
}

export interface EcoState {
  isLowDetailMode: boolean;
  smoothedFrameTime: number;
  slowFrameDurationMs: number;
  recoveryDurationMs: number;
  lastTransitionMs: number;
}

export function createEcoState(): EcoState {
  return {
    isLowDetailMode: false,
    smoothedFrameTime: 16.6,
    slowFrameDurationMs: 0,
    recoveryDurationMs: 0,
    lastTransitionMs: -Infinity,
  };
}

/**
 * Advances the adaptive Eco Mode state machine by one frame.
 * Returns true if `isLowDetailMode` transitioned.
 */
export function stepEcoState(
  state: EcoState,
  dtMs: number,
  nowMs: number,
  cfg: EcoConfig,
): boolean {
  state.smoothedFrameTime = state.smoothedFrameTime * 0.9 + dtMs * 0.1;

  const canTransition =
    state.lastTransitionMs === -Infinity ||
    nowMs - state.lastTransitionMs >= cfg.transitionCooldownMs;

  if (!state.isLowDetailMode) {
    if (dtMs > cfg.frameTimeThresholdMs) {
      state.slowFrameDurationMs += dtMs;
      if (state.slowFrameDurationMs >= cfg.slowDurationThresholdMs && canTransition) {
        state.isLowDetailMode = true;
        state.slowFrameDurationMs = 0;
        state.recoveryDurationMs = 0;
        state.lastTransitionMs = nowMs;
        return true;
      }
    } else {
      state.slowFrameDurationMs = Math.max(0, state.slowFrameDurationMs - dtMs * 0.4);
    }
    return false;
  }

  // Currently in Eco Mode: require sustained smooth frames <= recovery threshold to exit
  if (
    state.smoothedFrameTime <= cfg.recoveryFrameTimeThresholdMs &&
    dtMs <= cfg.frameTimeThresholdMs
  ) {
    state.recoveryDurationMs += dtMs;
    if (state.recoveryDurationMs >= cfg.recoveryDurationThresholdMs && canTransition) {
      state.isLowDetailMode = false;
      state.slowFrameDurationMs = 0;
      state.recoveryDurationMs = 0;
      state.lastTransitionMs = nowMs;
      return true;
    }
  } else {
    state.recoveryDurationMs = Math.max(0, state.recoveryDurationMs - dtMs * 0.5);
  }
  return false;
}
