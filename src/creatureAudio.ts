/**
 * creatureAudio.ts — Reusable Web Audio adapter for Living World creatures.
 *
 * • Plays authentic natural recordings (decoded AudioBuffers) when `status === "available"`.
 * • Caches decoded buffers and failed URLs so audio is never repeatedly fetched.
 * • Never requests `missing` assets (zero 404s); falls back seamlessly to Web Audio synthesis.
 * • Keeps playful synthesized variations conceptually separate from natural calls.
 * • Enforces per-creature cooldowns, global overlap limits, Kids volume ceiling, and cleanup.
 */

import { getFrequencyForX, getInstrumentBus, getMasterVolume, setMasterVolume } from "./audio.js";
import { CONFIG } from "./config.js";
import { playInstrument, playSurprise } from "./instruments.js";
import type { CreatureDefinition } from "./logic/creatureTypes.js";

export interface CreatureAudioAdapterOptions {
  respectKidsCeiling?: boolean;
  maxConcurrent?: number;
  fetcher?: (url: string) => Promise<Response>;
}

export function createCreatureAudioAdapter(options: CreatureAudioAdapterOptions = {}) {
  const respectKidsCeiling = options.respectKidsCeiling ?? true;
  const maxConcurrent = Math.max(1, options.maxConcurrent ?? 6);
  const fetcher = options.fetcher ?? ((url: string) => fetch(url));

  const lastPlayedAt = new Map<string, number>();
  const activeCancels = new Set<() => void>();
  const bufferCache = new Map<string, AudioBuffer>();
  const loadingUrls = new Map<string, Promise<AudioBuffer | null>>();
  const failedUrls = new Set<string>();
  let disposed = false;

  function canPlay(def: CreatureDefinition, nowMs: number): boolean {
    if (disposed) return false;
    if (activeCancels.size >= maxConcurrent) return false;
    const prev = lastPlayedAt.get(def.id) ?? -Infinity;
    return nowMs - prev >= def.audio.minIntervalMs;
  }

  function ensureLoaded(ctx: AudioContext, def: CreatureDefinition): Promise<AudioBuffer | null> | null {
    const ref = def.audio.naturalCall;
    if (ref.status !== "available" || !ref.plannedPath) return null;
    const url = ref.plannedPath;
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

  function playNaturalBuffer(
    ctx: AudioContext,
    out: AudioNode,
    send: AudioNode,
    buf: AudioBuffer,
    yNorm: number,
    rng: () => number,
  ): boolean {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // Gentle organic pitch variation (0.96..1.04)
    const rate = 0.96 + rng() * 0.08;
    src.playbackRate.value = rate;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = CONFIG.kids.masterLpHz;
    lp.Q.value = 0.5;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    const playDur = Math.max(0.1, (buf.duration || 1.5) / rate);
    const fadeOutStart = now + Math.max(0.04, playDur - 0.08);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.55, now + 0.03);
    gain.gain.setValueAtTime(0.55, fadeOutStart);
    gain.gain.linearRampToValueAtTime(0.0001, now + playDur);

    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 0.08 + (1 - Math.max(0, Math.min(1, yNorm))) * 0.25;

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
    src.start(now);
    return true;
  }

  return {
    preload(defs: readonly CreatureDefinition[]): void {
      const bus = getInstrumentBus();
      if (!bus) return;
      for (const d of defs) {
        void ensureLoaded(bus.ctx, d);
      }
    },

    hasCachedBuffer(url: string): boolean {
      return bufferCache.has(url);
    },

    playPrimary(
      def: CreatureDefinition,
      xNorm: number,
      yNorm: number,
      nowMs: number,
      rng: () => number = Math.random,
    ): "natural" | "synth" | null {
      if (!canPlay(def, nowMs)) return null;

      if (respectKidsCeiling && getMasterVolume() > CONFIG.kids.maxStartVolume) {
        setMasterVolume(CONFIG.kids.maxStartVolume);
      }

      const bus = getInstrumentBus();
      if (!bus) return null;

      lastPlayedAt.set(def.id, nowMs);

      const ref = def.audio.naturalCall;
      if (ref.status === "available" && ref.plannedPath) {
        const cached = bufferCache.get(ref.plannedPath);
        if (cached) {
          playNaturalBuffer(bus.ctx, bus.out, bus.send, cached, yNorm, rng);
          return "natural";
        }
        // Trigger background decode for next interaction, fall back to synth now
        void ensureLoaded(bus.ctx, def);
      }

      const freq = getFrequencyForX(xNorm);
      const reverbWet = 0.08 + (1 - Math.max(0, Math.min(1, yNorm))) * 0.35;
      const played = playInstrument(
        bus,
        def.audio.synthInstrument,
        freq,
        0.78,
        reverbWet,
        undefined,
        undefined,
        activeCancels,
      );
      return played !== null ? "synth" : null;
    },

    playVariation(
      def: CreatureDefinition,
      xNorm: number,
      yNorm: number,
      nowMs: number,
      rng: () => number = Math.random,
    ): boolean {
      if (!canPlay(def, nowMs)) return false;
      const variations = def.audio.playfulVariations;
      if (variations.length === 0) {
        return this.playPrimary(def, xNorm, yNorm, nowMs, rng) !== null;
      }

      const bus = getInstrumentBus();
      if (!bus) return false;

      lastPlayedAt.set(def.id, nowMs);
      const chosen = variations[Math.min(variations.length - 1, Math.floor(rng() * variations.length))]!;
      const freq = getFrequencyForX(xNorm);
      const reverbWet = 0.08 + (1 - Math.max(0, Math.min(1, yNorm))) * 0.35;
      return playSurprise(bus, chosen, freq, 0.72, reverbWet, undefined, activeCancels);
    },

    getActiveCount(): number {
      return activeCancels.size;
    },

    dispose(): void {
      disposed = true;
      for (const cancel of Array.from(activeCancels)) {
        cancel();
      }
      activeCancels.clear();
      lastPlayedAt.clear();
      bufferCache.clear();
      loadingUrls.clear();
      failedUrls.clear();
    },
  };
}
