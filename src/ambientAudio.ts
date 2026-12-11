/**
 * ambientAudio.ts — Pro Ambient Sound Layer (`Off`, `Soft Rain`, `Night Crickets`, `Warm Wind`).
 *
 * Streams `/api/audio/:track` with `X-Ripple-License` when online and cached in R2,
 * falling back gracefully to procedural Web Audio noise/filter synthesis if offline
 * or if the R2 object has not been uploaded yet.
 */

import { getInstrumentBus } from "./audio.js";
import type { AmbientTrackId } from "./entitlements.js";

export interface AmbientControllerOptions {
  getLicenseKey?: () => string | null;
  fetcher?: typeof fetch;
}

const GAIN_SCALE = 0.35;

export function createAmbientController(options: AmbientControllerOptions = {}) {
  const getLicenseKey = options.getLicenseKey ?? (() => null);
  const doFetch = options.fetcher ?? fetch;

  let activeTrack: AmbientTrackId = "off";
  let volume = 0.45;
  let stopCurrent: (() => void) | null = null;
  let gainNode: GainNode | null = null;
  let playSeq = 0;
  let cachedNoiseCtx: AudioContext | null = null;
  let cachedNoiseBuf: AudioBuffer | null = null;

  const bufferCache = new Map<string, AudioBuffer>();
  const failedTracks = new Set<string>();

  function stopNodes(): void {
    if (stopCurrent) {
      stopCurrent();
      stopCurrent = null;
    }
    gainNode = null;
  }

  function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (cachedNoiseCtx === ctx && cachedNoiseBuf) return cachedNoiseBuf;
    const len = Math.max(1, Math.floor(ctx.sampleRate * 2));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.08;
    }
    cachedNoiseCtx = ctx;
    cachedNoiseBuf = buf;
    return buf;
  }

  function startDecodedBuffer(ctx: AudioContext, out: AudioNode, buf: AudioBuffer): void {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const outGain = ctx.createGain();
    outGain.gain.setValueAtTime(volume * GAIN_SCALE, ctx.currentTime);
    gainNode = outGain;

    src.connect(outGain);
    outGain.connect(out);
    src.start();

    stopCurrent = () => {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
      try {
        src.disconnect();
        outGain.disconnect();
      } catch {
        /* already disconnected */
      }
    };
  }

  function startProcedural(track: Exclude<AmbientTrackId, "off">): void {
    const bus = getInstrumentBus();
    if (!bus) return;
    const { ctx, out } = bus;

    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    const outGain = ctx.createGain();
    outGain.gain.setValueAtTime(volume * GAIN_SCALE, ctx.currentTime);
    gainNode = outGain;

    let lfo: OscillatorNode | null = null;
    let lfoGain: GainNode | null = null;

    if (track === "rain") {
      filter.type = "bandpass";
      filter.frequency.value = 1150;
      filter.Q.value = 0.65;
      src.connect(filter);
      filter.connect(outGain);
    } else if (track === "crickets") {
      filter.type = "bandpass";
      filter.frequency.value = 3400;
      filter.Q.value = 5.5;
      const modGain = ctx.createGain();
      modGain.gain.value = 0.5;
      lfo = ctx.createOscillator();
      lfo.frequency.value = 4.2;
      lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.45;
      lfo.connect(lfoGain);
      lfoGain.connect(modGain.gain);
      src.connect(filter);
      filter.connect(modGain);
      modGain.connect(outGain);
      lfo.start();
    } else {
      filter.type = "lowpass";
      filter.frequency.value = 360;
      filter.Q.value = 1.4;
      lfo = ctx.createOscillator();
      lfo.frequency.value = 0.18;
      lfoGain = ctx.createGain();
      lfoGain.gain.value = 160;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      src.connect(filter);
      filter.connect(outGain);
      lfo.start();
    }

    outGain.connect(out);
    src.start();

    stopCurrent = () => {
      try {
        src.stop();
        lfo?.stop();
      } catch {
        /* already stopped */
      }
      try {
        src.disconnect();
        filter.disconnect();
        lfo?.disconnect();
        lfoGain?.disconnect();
        outGain.disconnect();
      } catch {
        /* already disconnected */
      }
    };
  }

  async function startTrack(track: AmbientTrackId): Promise<void> {
    const seq = ++playSeq;
    stopNodes();
    if (track === "off") return;

    const bus = getInstrumentBus();
    if (!bus) return;

    const cached = bufferCache.get(track);
    if (cached) {
      startDecodedBuffer(bus.ctx, bus.out, cached);
      return;
    }

    const licenseKey = getLicenseKey();
    if (licenseKey && !failedTracks.has(track)) {
      try {
        const res = await doFetch(`/api/audio/${track}`, {
          headers: { "X-Ripple-License": licenseKey },
        });
        if (seq !== playSeq) return;
        if (res.ok) {
          const arr = await res.arrayBuffer();
          const decoded = await bus.ctx.decodeAudioData(arr);
          if (seq !== playSeq) return;
          bufferCache.set(track, decoded);
          startDecodedBuffer(bus.ctx, bus.out, decoded);
          return;
        }
        failedTracks.add(track);
      } catch {
        failedTracks.add(track);
      }
    }

    if (seq === playSeq) {
      startProcedural(track);
    }
  }

  return {
    setTrack(track: AmbientTrackId): void {
      activeTrack = track;
      void startTrack(track);
    },
    getTrack(): AmbientTrackId {
      return activeTrack;
    },
    setVolume(next: number): void {
      volume = Math.max(0, Math.min(1, next));
      if (gainNode) {
        const bus = getInstrumentBus();
        if (bus) {
          gainNode.gain.setTargetAtTime(volume * GAIN_SCALE, bus.ctx.currentTime, 0.04);
        }
      }
    },
    getVolume(): number {
      return volume;
    },
    dispose(): void {
      playSeq++;
      activeTrack = "off";
      stopNodes();
      bufferCache.clear();
      cachedNoiseBuf = null;
      cachedNoiseCtx = null;
    },
  };
}
