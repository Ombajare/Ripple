/**
 * instruments.ts — Zero-sample Web Audio instrument voices for the Kids Edition.
 *
 * Mallets (xylophone, marimba, glockenspiel, music box), a drum and a kazoo carry the
 * character notes; slide whistle, trombone wah, bike horn, squeak and boing are the
 * silly "surprise" sounds. Everything is built from oscillators and a little noise,
 * so there is nothing to download. Every voice passes through its own low-pass
 * (≤ 4 kHz) before the shared master chain (reverb, master low-pass, limiter).
 */

import type { InstrumentBus } from "./audio.js";
import {
  INSTRUMENT_SPECS,
  SURPRISE_SPECS,
  instrumentFundamental,
  type InstrumentId,
  type SurpriseId,
} from "./logic/instrumentMap.js";

/** Default hard cap on simultaneously sounding instrument voices (Kids ear-safety). */
export const DEFAULT_KIDS_INSTRUMENT_VOICES = 10;
let maxLiveVoices = DEFAULT_KIDS_INSTRUMENT_VOICES;
let liveVoices = 0;

export function setInstrumentMaxVoices(cap: number): void {
  if (!Number.isFinite(cap)) return;
  maxLiveVoices = Math.max(1, Math.min(48, Math.round(cap)));
}

export function getInstrumentMaxVoices(): number {
  return maxLiveVoices;
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();

function getNoise(ctx: AudioContext): AudioBuffer {
  let buf = noiseBuffers.get(ctx);
  if (!buf) {
    buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buf);
  }
  return buf;
}

interface Rig {
  gain(v: number): GainNode;
  osc(type: OscillatorType, freq: number, t0: number, t1: number): OscillatorNode;
  filter(type: BiquadFilterType, freq: number, q?: number): BiquadFilterNode;
  noise(t0: number, t1: number): AudioBufferSourceNode;
  /** Low-pass + dry/reverb routing; returns the node the voice should feed. */
  stage(lowpassHz: number, reverbWet: number): AudioNode;
  /** Release every node once the last source has stopped; returns a cancel callback. */
  seal(onDone?: () => void): () => void;
}

function makeRig(bus: InstrumentBus): Rig {
  const ctx = bus.ctx;
  const nodes: AudioNode[] = [];
  const sources: AudioScheduledSourceNode[] = [];
  const last: { src: AudioScheduledSourceNode | null; end: number } = { src: null, end: 0 };
  let stageOut: GainNode | null = null;
  let sealed = false;
  let cleaned = false;

  const track = <T extends AudioNode>(n: T): T => {
    nodes.push(n);
    return n;
  };
  const note = (src: AudioScheduledSourceNode, end: number): void => {
    sources.push(src);
    if (end >= last.end) {
      last.end = end;
      last.src = src;
    }
  };

  return {
    gain(v: number): GainNode {
      const g = track(ctx.createGain());
      g.gain.value = v;
      return g;
    },
    osc(type: OscillatorType, freq: number, t0: number, t1: number): OscillatorNode {
      const o = track(ctx.createOscillator());
      o.type = type;
      o.frequency.value = freq;
      o.start(t0);
      o.stop(t1);
      note(o, t1);
      return o;
    },
    filter(type: BiquadFilterType, freq: number, q = 0.7): BiquadFilterNode {
      const f = track(ctx.createBiquadFilter());
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      return f;
    },
    noise(t0: number, t1: number): AudioBufferSourceNode {
      const n = track(ctx.createBufferSource());
      n.buffer = getNoise(ctx);
      n.loop = true;
      n.start(t0);
      n.stop(t1);
      note(n, t1);
      return n;
    },
    stage(lowpassHz: number, reverbWet: number): AudioNode {
      const lp = track(ctx.createBiquadFilter());
      lp.type = "lowpass";
      lp.frequency.value = lowpassHz;
      lp.Q.value = 0.6;
      const trim = track(ctx.createGain());
      trim.gain.value = 1;
      stageOut = trim;
      const send = track(ctx.createGain());
      send.gain.value = reverbWet;
      lp.connect(trim);
      trim.connect(bus.out);
      trim.connect(send);
      send.connect(bus.send);
      return lp;
    },
    seal(onDone?: () => void): () => void {
      if (!sealed) {
        sealed = true;
        liveVoices++;
      }
      const done = (): void => {
        if (cleaned) return;
        cleaned = true;
        liveVoices = Math.max(0, liveVoices - 1);
        onDone?.();
        for (const n of nodes) {
          try {
            n.disconnect();
          } catch {
            /* already disconnected */
          }
        }
      };
      if (last.src) {
        last.src.onended = done;
      } else {
        done();
      }
      return (): void => {
        if (cleaned) return;
        const now = ctx.currentTime;
        const fadeS = 0.025;
        if (stageOut) {
          stageOut.gain.cancelScheduledValues?.(now);
          stageOut.gain.setValueAtTime?.(Math.max(0.0001, stageOut.gain.value), now);
          stageOut.gain.linearRampToValueAtTime?.(0.0001, now + fadeS);
        }
        const stopAt = now + fadeS + 0.01;
        for (const s of sources) {
          try {
            s.stop(stopAt);
          } catch {
            /* already stopped */
          }
        }
      };
    },
  };
}

/** Percussive envelope: instant attack, exponential decay. */
function pluck(g: GainNode, t0: number, peak: number, attack: number, decay: number): void {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
}

/** Sustained envelope: attack, hold, short release. */
function sustain(g: GainNode, t0: number, peak: number, attack: number, hold: number, release: number): void {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
  g.gain.setValueAtTime(Math.max(0.0002, peak), t0 + attack + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + hold + release);
}

export function canPlayInstrument(): boolean {
  return liveVoices < maxLiveVoices;
}

/**
 * Play one character note. `freq` is the scale note for the tap position; the instrument
 * folds it into its own comfortable register. Returns the fundamental that sounded,
 * or null if the voice cap was hit.
 */
export function playInstrument(
  bus: InstrumentBus,
  id: InstrumentId,
  freq: number,
  volume: number,
  reverbWet: number,
  when?: number,
  durationOverrideS?: number,
  cancelRegistry?: Set<() => void>,
): number | null {
  if (!canPlayInstrument()) return null;
  const spec = INSTRUMENT_SPECS[id];
  const f = instrumentFundamental(freq, spec);
  const t0 = Math.max(
    bus.ctx.currentTime,
    when !== undefined && Number.isFinite(when) ? when : bus.startTime,
  );
  const peak = spec.peakGain * Math.max(0.2, Math.min(1, volume));
  const rig = makeRig(bus);
  const out = rig.stage(spec.lowpassHz, reverbWet);
  const durS =
    durationOverrideS !== undefined && Number.isFinite(durationOverrideS) && durationOverrideS > 0.05
      ? Math.min(4.0, durationOverrideS)
      : spec.durationS;
  const end = t0 + durS + 0.1;

  switch (id) {
    case "xylophone": {
      const g1 = rig.gain(1);
      const g2 = rig.gain(0.35);
      rig.osc("sine", f, t0, end).connect(g1);
      rig.osc("sine", f * 3, t0, end).connect(g2);
      pluck(g1, t0, peak, 0.003, 0.8);
      pluck(g2, t0, peak, 0.003, 0.22);
      g1.connect(out);
      g2.connect(out);
      break;
    }
    case "marimba": {
      const g1 = rig.gain(1);
      const g2 = rig.gain(0.25);
      rig.osc("sine", f, t0, end).connect(g1);
      rig.osc("sine", f * 4, t0, end).connect(g2);
      pluck(g1, t0, peak, 0.004, 1.0);
      pluck(g2, t0, peak, 0.004, 0.2);
      g1.connect(out);
      g2.connect(out);
      break;
    }
    case "glockenspiel": {
      const g1 = rig.gain(1);
      const g2 = rig.gain(0.3);
      rig.osc("sine", f, t0, end).connect(g1);
      rig.osc("sine", f * 2.76, t0, end).connect(g2);
      pluck(g1, t0, peak, 0.002, 1.3);
      pluck(g2, t0, peak, 0.002, 0.5);
      g1.connect(out);
      g2.connect(out);
      break;
    }
    case "musicbox": {
      const g1 = rig.gain(1);
      const g2 = rig.gain(0.2);
      rig.osc("sine", f, t0, end).connect(g1);
      rig.osc("sine", f * 3, t0, end).connect(g2);
      pluck(g1, t0, peak, 0.002, 1.1);
      pluck(g2, t0, peak, 0.002, 0.35);
      g1.connect(out);
      g2.connect(out);
      break;
    }
    case "drum": {
      const g = rig.gain(1);
      const o = rig.osc("sine", f, t0, end);
      o.frequency.setValueAtTime(f, t0);
      o.frequency.exponentialRampToValueAtTime(f * 0.45, t0 + 0.18);
      o.connect(g);
      pluck(g, t0, peak, 0.002, 0.4);
      g.connect(out);
      // soft skin "tap"
      const click = rig.gain(1);
      const bp = rig.filter("bandpass", 700, 0.9);
      rig.noise(t0, t0 + 0.04).connect(bp);
      bp.connect(click);
      pluck(click, t0, peak * 0.35, 0.001, 0.03);
      click.connect(out);
      break;
    }
    case "kazoo": {
      const dur = spec.durationS;
      const o = rig.osc("sawtooth", f, t0, t0 + dur + 0.1);
      o.frequency.setValueAtTime(f, t0);
      o.frequency.exponentialRampToValueAtTime(f * 0.96, t0 + dur);
      // vibrato
      const vib = rig.osc("sine", 6.5, t0, t0 + dur + 0.1);
      const vibDepth = rig.gain(14);
      vib.connect(vibDepth);
      vibDepth.connect(o.detune);
      // nasal formant + buzz
      const formant = rig.filter("bandpass", 1100, 2.2);
      const buzz = rig.gain(0.7);
      const buzzLfo = rig.osc("sine", 70, t0, t0 + dur + 0.1);
      const buzzDepth = rig.gain(0.3);
      buzzLfo.connect(buzzDepth);
      buzzDepth.connect(buzz.gain);
      const env = rig.gain(1);
      o.connect(formant);
      formant.connect(buzz);
      buzz.connect(env);
      sustain(env, t0, peak * 1.6, 0.015, dur - 0.14, 0.12);
      env.connect(out);
      break;
    }
  }

  let cancelVoice: () => void = () => {};
  cancelVoice = rig.seal(() => {
    cancelRegistry?.delete(cancelVoice);
  });
  cancelRegistry?.add(cancelVoice);
  return f;
}

/** Play one of the silly surprise sounds. Returns false if the voice cap was hit. */
export function playSurprise(
  bus: InstrumentBus,
  id: SurpriseId,
  freq: number,
  volume: number,
  reverbWet: number,
  when?: number,
  cancelRegistry?: Set<() => void>,
): boolean {
  if (!canPlayInstrument()) return false;
  const spec = SURPRISE_SPECS[id];
  const t0 = Math.max(
    bus.ctx.currentTime,
    when !== undefined && Number.isFinite(when) ? when : bus.startTime,
  );
  const peak = spec.peakGain * Math.max(0.5, Math.min(1, volume + 0.25));
  const rig = makeRig(bus);
  const out = rig.stage(spec.lowpassHz, reverbWet);
  const end = t0 + spec.durationS + 0.1;
  const clampHz = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

  switch (id) {
    case "slideWhistle": {
      const base = clampHz(freq, 350, 750);
      const o = rig.osc("sine", base, t0, end);
      o.frequency.setValueAtTime(base, t0);
      o.frequency.exponentialRampToValueAtTime(Math.min(spec.maxHz, base * 2.2), t0 + 0.45);
      const vib = rig.osc("sine", 7, t0, end);
      const vibDepth = rig.gain(12);
      vib.connect(vibDepth);
      vibDepth.connect(o.detune);
      const env = rig.gain(1);
      o.connect(env);
      sustain(env, t0, peak, 0.03, 0.4, 0.12);
      env.connect(out);
      break;
    }
    case "trombone": {
      const base = clampHz(freq / 2, 110, 220);
      const o = rig.osc("sawtooth", base, t0, end);
      o.frequency.setValueAtTime(base, t0);
      o.frequency.exponentialRampToValueAtTime(base * 0.92, t0 + 0.9);
      const wah = rig.filter("lowpass", 300, 3);
      // two "wah" openings
      wah.frequency.setValueAtTime(300, t0);
      wah.frequency.exponentialRampToValueAtTime(1500, t0 + 0.22);
      wah.frequency.exponentialRampToValueAtTime(350, t0 + 0.45);
      wah.frequency.exponentialRampToValueAtTime(1500, t0 + 0.65);
      wah.frequency.exponentialRampToValueAtTime(300, t0 + 0.95);
      const env = rig.gain(1);
      o.connect(wah);
      wah.connect(env);
      sustain(env, t0, peak, 0.04, 0.75, 0.15);
      env.connect(out);
      break;
    }
    case "bikeHorn": {
      const honk = (start: number, len: number): void => {
        const a = rig.osc("square", 370, start, start + len + 0.05);
        const b = rig.osc("square", 440, start, start + len + 0.05);
        const env = rig.gain(1);
        a.connect(env);
        b.connect(env);
        sustain(env, start, peak * 0.7, 0.01, len - 0.04, 0.03);
        env.connect(out);
      };
      honk(t0, 0.14);
      honk(t0 + 0.2, 0.28);
      break;
    }
    case "squeak": {
      const squeak = (start: number): void => {
        const o = rig.osc("sine", 700, start, start + 0.2);
        o.frequency.setValueAtTime(700, start);
        o.frequency.exponentialRampToValueAtTime(spec.maxHz, start + 0.07);
        o.frequency.exponentialRampToValueAtTime(1100, start + 0.15);
        const env = rig.gain(1);
        o.connect(env);
        pluck(env, start, peak, 0.005, 0.14);
        env.connect(out);
      };
      squeak(t0);
      squeak(t0 + 0.2);
      break;
    }
    case "boing": {
      const o = rig.osc("sine", 420, t0, end);
      o.frequency.setValueAtTime(420, t0);
      o.frequency.exponentialRampToValueAtTime(140, t0 + 0.55);
      const wobble = rig.osc("sine", 18, t0, end);
      const wobbleDepth = rig.gain(70);
      wobbleDepth.gain.setValueAtTime(70, t0);
      wobbleDepth.gain.exponentialRampToValueAtTime(2, t0 + 0.6);
      wobble.connect(wobbleDepth);
      wobbleDepth.connect(o.frequency);
      const env = rig.gain(1);
      o.connect(env);
      pluck(env, t0, peak, 0.005, 0.6);
      env.connect(out);
      break;
    }
  }

  let cancelVoice: () => void = () => {};
  cancelVoice = rig.seal(() => {
    cancelRegistry?.delete(cancelVoice);
  });
  cancelRegistry?.add(cancelVoice);
  return true;
}
