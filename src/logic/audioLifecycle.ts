/**
 * logic/audioLifecycle.ts — Pure audio unlock, resume-decision, and iOS audioSession helpers.
 */

export type AudioStateLike = "suspended" | "running" | "closed" | "interrupted" | (string & {});

export interface ResumableContext {
  state: AudioStateLike;
  resume: () => Promise<void>;
}

export function shouldResumeAudio(
  state: AudioStateLike | null | undefined,
  isHidden = false,
): boolean {
  if (!state || isHidden) return false;
  return state !== "running";
}

export function shouldShowSoundOff(
  hasContext: boolean,
  state: AudioStateLike | null | undefined,
  hasEverRun: boolean,
  graceElapsed: boolean,
): boolean {
  if (!hasContext || !state) return false;
  if (state === "running") return false;
  return hasEverRun || graceElapsed || state === "interrupted";
}

export function configureAudioSession(
  nav: { audioSession?: { type?: string } } | undefined,
  usePlayback: boolean,
): boolean {
  if (!usePlayback || !nav?.audioSession) return false;
  try {
    if (nav.audioSession.type !== "playback") {
      nav.audioSession.type = "playback";
    }
    return true;
  } catch {
    return false;
  }
}

export function createIdempotentResumer(onAfterAttempt?: () => void) {
  let inFlight: Promise<void> | null = null;

  return function resumeIfNeeded(
    ctx: ResumableContext | null,
    isHidden: boolean,
    beforeResume?: () => void,
  ): Promise<void> | null {
    if (!ctx || !shouldResumeAudio(ctx.state, isHidden)) {
      onAfterAttempt?.();
      return null;
    }
    if (inFlight) return inFlight;

    beforeResume?.();
    inFlight = Promise.resolve(ctx.resume())
      .catch(() => {})
      .finally(() => {
        inFlight = null;
        onAfterAttempt?.();
      });
    return inFlight;
  };
}
