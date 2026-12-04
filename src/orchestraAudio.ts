/**
 * orchestraAudio.ts — AudioContext-clocked playback & lookahead scheduler for
 * My Pond Orchestra.
 *
 * • Decodes & caches natural recordings once (zero repeated fetches, zero 404s for missing).
 * • Schedules both Natural (AudioBuffer) and Musical (Web Audio synth) events using
 *   `AudioContext.currentTime` + 80 ms lookahead (never setTimeout for musical timing).
 * • Bypasses creature-interaction tap cooldowns for intentional Free Play & composition playback.
 * • Enforces Kids volume ceiling, overlap cap, and immediate cancellation on pause/stop/dispose.
 */

import {
  clearScheduledNotes,
  getAudioTime,
  getFrequencyForX,
  getInstrumentBus,
  getMasterVolume,
  setMasterVolume,
} from "./audio.js";
import { CONFIG } from "./config.js";
import { playInstrument } from "./instruments.js";
import type { OrchestraCompositionV1, AudibleOrchestraEvent } from "./logic/orchestraModel.js";
import { getAudibleEventsForStep } from "./logic/orchestraModel.js";
import {
  getOrchestraSound,
  resolvePlaybackMode,
  type OrchestraSoundEntry,
  type OrchestraSoundMode,
} from "./logic/soundCatalog.js";
import {
  collectDueSteps,
  createTransportState,
  getTransportPosition,
  pauseTransport,
  resumeTransport,
  setTransportBpm,
  startTransport,
  stopTransport,
  type LoopBars,
  type TransportPosition,
  type TransportState,
} from "./logic/transport.js";

const LOOKAHEAD_S = 0.08;
const SCHEDULER_INTERVAL_MS = 25;
const MAX_CONCURRENT_VOICES = 12;

export interface OrchestraSchedulerCallbacks {
  getComposition: () => OrchestraCompositionV1;
  onStepEvents?: (stepIndex: number, events: AudibleOrchestraEvent[]) => void;
  onPlayheadUpdate?: (pos: TransportPosition, state: TransportState) => void;
}

export interface OrchestraAudioEngineOptions {
  fetcher?: (url: string) => Promise<Response>;
  respectVolumeCeiling?: boolean;
}

export function createOrchestraAudioEngine(
  callbacks: OrchestraSchedulerCallbacks,
  options: OrchestraAudioEngineOptions = {},
) {
  const fetcher = options.fetcher ?? ((url: string) => fetch(url));
  const respectVolumeCeiling = options.respectVolumeCeiling ?? true;

  const bufferCache = new Map<string, AudioBuffer>();
  const loadingUrls = new Map<string, Promise<AudioBuffer | null>>();
  const failedUrls = new Set<string>();
  const activeCancels = new Set<() => void>();
  const pendingVisualTimeouts = new Set<number>();

  const transport = createTransportState({ bpm: callbacks.getComposition().bpm, bars: 1 });
  let schedulerTimerId: number | null = null;
  let rafId = 0;
  let lastReportedStep = -1;
  let disposed = false;

  function enforceCeiling(): void {
    if (respectVolumeCeiling && getMasterVolume() > CONFIG.kids.maxStartVolume) {
      setMasterVolume(CONFIG.kids.maxStartVolume);
    }
  }

  function ensureLoaded(ctx: AudioContext, entry: OrchestraSoundEntry): Promise<AudioBuffer | null> | null {
    if (!entry.naturalAvailable || !entry.naturalAudioPath) return null;
    const url = entry.naturalAudioPath;
    if (bufferCache.has(url) || failedUrls.has(url)) return null;
    const existing = loadingUrls.get(url);
    if (existing) return existing;

    const p = fetcher(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((arr) => ctx.decodeAudioData(arr))
      .then((buf) => {
        if (!disposed) bufferCache.set(url, buf);
        loadingUrls.delete(url);
        return buf;
      })
      .catch(() => {
        failedUrls.add(url);
        loadingUrls.delete(url);
        return null;
      });
    loadingUrls.set(url, p);
    return p;
  }

  function scheduleNaturalBuffer(
    ctx: AudioContext,
    out: AudioNode,
    send: AudioNode,
    buf: AudioBuffer,
    volume: number,
    when: number,
  ): boolean {
    if (activeCancels.size >= MAX_CONCURRENT_VOICES) {
      const oldest = activeCancels.values().next().value;
      if (oldest) oldest();
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = CONFIG.kids.masterLpHz;
    lp.Q.value = 0.5;

    const gain = ctx.createGain();
    const startAt = Math.max(ctx.currentTime, when);
    const dur = Math.max(0.12, Math.min(2.2, buf.duration || 1.5));
    const peak = Math.max(0.05, Math.min(0.65, volume * 0.6));
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(peak, startAt + 0.025);
    gain.gain.setValueAtTime(peak, startAt + Math.max(0.04, dur - 0.08));
    gain.gain.linearRampToValueAtTime(0.0001, startAt + dur);

    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 0.14;

    src.connect(lp);
    lp.connect(gain);
    gain.connect(out);
    gain.connect(reverbSend);
    reverbSend.connect(send);

    let cleaned = false;
    const cancel = () => {
      if (cleaned) return;
      cleaned = true;
      activeCancels.delete(cancel);
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
      try {
        src.disconnect();
        lp.disconnect();
        gain.disconnect();
        reverbSend.disconnect();
      } catch {
        /* already disconnected */
      }
    };

    src.onended = cancel;
    activeCancels.add(cancel);
    src.start(startAt);
    return true;
  }

  function triggerEntry(
    entry: OrchestraSoundEntry,
    requestedMode: OrchestraSoundMode,
    pitchNorm: number,
    volume: number,
    when?: number,
  ): "natural" | "musical" | null {
    if (disposed) return null;
    enforceCeiling();
    const bus = getInstrumentBus();
    if (!bus) return null;

    const effective = resolvePlaybackMode(entry, requestedMode);
    if (effective === "natural" && entry.naturalAudioPath) {
      const cached = bufferCache.get(entry.naturalAudioPath);
      if (cached) {
        scheduleNaturalBuffer(bus.ctx, bus.out, bus.send, cached, volume, when ?? bus.startTime);
        return "natural";
      }
      void ensureLoaded(bus.ctx, entry);
    }

    const freq = getFrequencyForX(pitchNorm);
    const played = playInstrument(
      bus,
      entry.musicalInstrument,
      freq,
      volume,
      0.18,
      when,
      undefined,
      activeCancels,
    );
    return played !== null ? "musical" : null;
  }

  function cancelAllVoices(): void {
    for (const tid of pendingVisualTimeouts) {
      window.clearTimeout(tid);
    }
    pendingVisualTimeouts.clear();
    for (const cancel of Array.from(activeCancels)) {
      cancel();
    }
    activeCancels.clear();
    clearScheduledNotes();
  }

  function schedulerTick(): void {
    if (disposed || transport.status !== "playing") return;
    const nowAudio = getAudioTime();
    if (nowAudio === null) return;

    const comp = callbacks.getComposition();
    transport.bars = (comp.bars === 1 || comp.bars === 2 || comp.bars === 4 ? comp.bars : 1) as LoopBars;
    setTransportBpm(transport, comp.bpm, nowAudio);

    const slots = collectDueSteps(transport, nowAudio, LOOKAHEAD_S);
    for (const slot of slots) {
      const audible = getAudibleEventsForStep(comp, slot.loopStepIndex);
      for (const item of audible) {
        const entry = getOrchestraSound(item.layer.soundId);
        if (!entry) continue;
        const vol = Math.max(0.05, Math.min(1, item.layer.volume * item.event.velocity));
        triggerEntry(entry, item.effectiveMode, item.event.pitchNorm, vol, slot.audioTime);
      }

      if (callbacks.onStepEvents) {
        const delayMs = Math.max(0, (slot.audioTime - nowAudio) * 1000);
        const epoch = slot.epoch;
        const tid = window.setTimeout(() => {
          pendingVisualTimeouts.delete(tid);
          if (disposed || transport.status !== "playing" || transport.epoch !== epoch) return;
          callbacks.onStepEvents?.(slot.loopStepIndex, audible);
        }, delayMs);
        pendingVisualTimeouts.add(tid);
      }
    }
  }

  function visualLoop(): void {
    rafId = 0;
    if (disposed || transport.status !== "playing") return;
    const nowAudio = getAudioTime();
    if (nowAudio !== null) {
      const pos = getTransportPosition(transport, nowAudio);
      if (pos.loopStepIndex !== lastReportedStep) {
        lastReportedStep = pos.loopStepIndex;
        callbacks.onPlayheadUpdate?.(pos, transport);
      }
    }
    rafId = requestAnimationFrame(visualLoop);
  }

  function startLoops(): void {
    if (schedulerTimerId === null) {
      schedulerTimerId = window.setInterval(schedulerTick, SCHEDULER_INTERVAL_MS);
    }
    schedulerTick();
    if (!rafId) {
      rafId = requestAnimationFrame(visualLoop);
    }
  }

  function stopLoops(): void {
    if (schedulerTimerId !== null) {
      window.clearInterval(schedulerTimerId);
      schedulerTimerId = null;
    }
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  return {
    preload(entries: readonly OrchestraSoundEntry[]): void {
      const bus = getInstrumentBus();
      if (!bus) return;
      for (const entry of entries) {
        void ensureLoaded(bus.ctx, entry);
      }
    },

    hasCachedBuffer(url: string): boolean {
      return bufferCache.has(url);
    },

    playFreeSound(
      entry: OrchestraSoundEntry,
      mode: OrchestraSoundMode,
      pitchNorm = entry.defaultPitchNorm,
      volume = 0.82,
    ): "natural" | "musical" | null {
      return triggerEntry(entry, mode, pitchNorm, volume);
    },

    play(): void {
      if (disposed) return;
      getInstrumentBus();
      const nowAudio = getAudioTime() ?? 0;
      const comp = callbacks.getComposition();
      setTransportBpm(transport, comp.bpm, nowAudio);
      if (transport.status === "paused") {
        resumeTransport(transport, nowAudio);
      } else {
        startTransport(transport, nowAudio);
      }
      lastReportedStep = -1;
      startLoops();
    },

    pause(): void {
      const nowAudio = getAudioTime() ?? 0;
      pauseTransport(transport, nowAudio);
      stopLoops();
      cancelAllVoices();
      const pos = getTransportPosition(transport, nowAudio);
      callbacks.onPlayheadUpdate?.(pos, transport);
    },

    stop(): void {
      stopTransport(transport);
      stopLoops();
      cancelAllVoices();
      lastReportedStep = -1;
      callbacks.onPlayheadUpdate?.(
        { bar: 0, beat: 0, stepInBar: 0, stepInBeat: 0, loopStepIndex: 0, totalSteps: transport.bars * transport.stepsPerBar },
        transport,
      );
    },

    getStatus() {
      return transport.status;
    },

    getActiveVoiceCount(): number {
      return activeCancels.size;
    },

    dispose(): void {
      disposed = true;
      stopLoops();
      cancelAllVoices();
      bufferCache.clear();
      loadingUrls.clear();
      failedUrls.clear();
    },
  };
}
