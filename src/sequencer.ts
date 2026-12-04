/**
 * sequencer.ts — AudioContext-clocked multi-track lookahead sequencer for Ripple Studio.
 *
 * Audio scheduling uses `AudioContext.currentTime` + a short lookahead window (80 ms).
 * Visual playhead/ring callbacks are decoupled via rAF / step-time checks so Canvas
 * frame rate never affects musical timing.
 */

import {
  clearScheduledNotes,
  getAudioTime,
  getFrequencyForX,
  getInstrumentBus,
  playPing,
  stopTaggedVoices,
} from "./audio.js";
import { playInstrument } from "./instruments.js";
import {
  collectDueSteps,
  createTransportState,
  getTransportPosition,
  pauseTransport,
  resumeTransport,
  setTransportBars,
  setTransportBpm,
  startTransport,
  stepDurationS,
  stopTransport,
  type LoopBars,
  type TransportPosition,
  type TransportState,
} from "./logic/transport.js";
import {
  createDefaultStudioTracks,
  getAudibleNotesForStep,
  type SequencerTrack,
} from "./logic/sequencerModel.js";

import type { StudioVoiceId } from "./logic/recorder.js";

export interface SequencerVisualEvent {
  xNorm: number;
  yNorm: number;
  freq: number;
  velocity: number;
  instrumentId: StudioVoiceId;
}

export interface SequencerCallbacks {
  getCanvasSize: () => { width: number; height: number };
  onNoteTriggered?: (ev: SequencerVisualEvent) => void;
  onPlayheadUpdate?: (pos: TransportPosition, state: TransportState) => void;
}

const LOOKAHEAD_S = 0.08;
const SCHEDULER_INTERVAL_MS = 25;

export function createSequencer(callbacks: SequencerCallbacks) {
  const transport = createTransportState();
  const tracks: SequencerTrack[] = createDefaultStudioTracks();

  let timerId: number | null = null;
  let rafId = 0;
  let lastReportedStep = -1;
  const activeVoiceCancels = new Set<() => void>();
  const pendingVisualTimeouts = new Set<number>();

  function cancelActiveVoices(): void {
    for (const tid of pendingVisualTimeouts) {
      window.clearTimeout(tid);
    }
    pendingVisualTimeouts.clear();

    for (const cancel of Array.from(activeVoiceCancels)) {
      cancel();
    }
    activeVoiceCancels.clear();
    stopTaggedVoices("sequencer");
    clearScheduledNotes();
  }

  function scheduleNoteAt(
    track: SequencerTrack,
    xNorm: number,
    yNorm: number,
    velocity: number,
    gateSteps: number,
    when: number,
    epoch: number,
  ): void {
    const vol = Math.max(0.05, Math.min(1, velocity * track.gain));
    const freq = getFrequencyForX(xNorm);
    const { width, height } = callbacks.getCanvasSize();

    if (track.instrumentId === "pond_synth") {
      playPing(xNorm * width, yNorm * height, width, height, null, vol, false, when, "sequencer");
    } else {
      const bus = getInstrumentBus(when);
      if (bus) {
        const reverbWet = 0.08 + (1 - yNorm) * 0.35;
        const durS = gateSteps * stepDurationS(transport.bpm);
        playInstrument(bus, track.instrumentId, freq, vol, reverbWet, when, durS, activeVoiceCancels);
      }
    }

    // Visual feedback decoupled from audio clock: fire near the note's audio timestamp
    const delayMs = Math.max(0, (when - getAudioTime()) * 1000);
    const tid = window.setTimeout(() => {
      pendingVisualTimeouts.delete(tid);
      if (transport.status !== "playing" || transport.epoch !== epoch) return;
      callbacks.onNoteTriggered?.({
        xNorm,
        yNorm,
        freq,
        velocity: vol,
        instrumentId: track.instrumentId,
      });
    }, delayMs);
    pendingVisualTimeouts.add(tid);
  }

  function tickScheduler(): void {
    if (transport.status !== "playing") return;
    const now = getAudioTime();
    const due = collectDueSteps(transport, now, LOOKAHEAD_S);
    for (const slot of due) {
      if (slot.epoch !== transport.epoch) continue;
      const items = getAudibleNotesForStep(tracks, slot.loopStepIndex);
      for (const { track, note } of items) {
        scheduleNoteAt(
          track,
          note.xNorm,
          note.yNorm,
          note.velocity,
          note.gateSteps,
          slot.audioTime,
          slot.epoch,
        );
      }
    }
  }

  function startVisualLoop(): void {
    if (rafId) return;
    const frame = () => {
      if (transport.status !== "playing") {
        rafId = 0;
        return;
      }
      const pos = getTransportPosition(transport, getAudioTime());
      if (pos.loopStepIndex !== lastReportedStep) {
        lastReportedStep = pos.loopStepIndex;
        callbacks.onPlayheadUpdate?.(pos, transport);
      }
      rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);
  }

  function stopLoops(): void {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  return {
    transport,
    tracks,

    play(): void {
      // Ensure AudioContext exists before anchoring transport
      getInstrumentBus();
      const now = getAudioTime();
      if (transport.status === "paused") {
        resumeTransport(transport, now);
      } else {
        startTransport(transport, now);
      }
      lastReportedStep = -1;
      tickScheduler();
      if (timerId === null) {
        timerId = window.setInterval(tickScheduler, SCHEDULER_INTERVAL_MS);
      }
      startVisualLoop();
      callbacks.onPlayheadUpdate?.(getTransportPosition(transport, now), transport);
    },

    pause(): void {
      const now = getAudioTime();
      pauseTransport(transport, now);
      cancelActiveVoices();
      stopLoops();
      callbacks.onPlayheadUpdate?.(getTransportPosition(transport, now), transport);
    },

    stop(): void {
      stopTransport(transport);
      cancelActiveVoices();
      stopLoops();
      lastReportedStep = -1;
      callbacks.onPlayheadUpdate?.(getTransportPosition(transport, 0), transport);
    },

    setBpm(bpm: number): void {
      setTransportBpm(transport, bpm, getAudioTime());
      clearScheduledNotes();
    },

    setBars(bars: LoopBars): void {
      setTransportBars(transport, bars);
    },

    dispose(): void {
      this.stop();
    },
  };
}
