/**
 * audio.ts — Web Audio API synthesis engine for Ripple.
 *
 * Features:
 * • User-gesture unlocked AudioContext (iOS Safari compliant).
 * • Soft synth voice (sine + detuned quiet triangle, soft envelope, low-pass filter).
 * • Voice pool of up to 24 simultaneous voices with graceful 50ms crossfade eviction.
 * • Synthesised convolution reverb impulse response (no external audio files).
 * • Master limiter (DynamicsCompressor) and gentle low-pass filter.
 * • Magnetic timing: eighth-note grid at 70 BPM with light swing and lookahead scheduler.
 * • Interference reward: plays a soft harmonic fifth above the lower note (max 4/sec).
 * • Centralised tunable constants in config.ts.
 */

import { CONFIG } from "./config.js";
import { SCALES, DEFAULT_SCALE_ID } from "./scales.js";
import type { ScalePreset } from "./scales.js";
import {
  velocityToVolume,
  selectVoiceSlot,
  activateVoiceSlot,
  releaseVoiceSlot,
  type ManagedVoiceSlot,
} from "./logic/audioMath.js";
import {
  shouldResumeAudio,
  shouldShowSoundOff,
  configureAudioSession,
  createIdempotentResumer,
} from "./logic/audioLifecycle.js";
import {
  buildScaledTriangleWaveCoeffs,
  fillReverbChannelRecurrence,
} from "./logic/reverbIr.js";
import { xToFreq } from "./logic/pitch.js";

// ─── Types ────────────────────────────────────────────────────────────────────

interface VoiceNodes {
  osc1: OscillatorNode;
  osc2: OscillatorNode;
  envGain: GainNode;
  voiceLP: BiquadFilterNode;
  sendGain: GainNode;
  osc2Atten?: GainNode;
  mixGain?: GainNode;
  dryGain?: GainNode;
  isSoftSineOnly?: boolean;
  tag?: string;
}

type Voice = ManagedVoiceSlot<VoiceNodes>;

interface QueuedNote {
  freq: number;
  cutoff: number;
  reverbWet: number;
  volume: number;
  time: number;
  attackS: number;
  releaseS: number;
  isSoftSineOnly?: boolean;
  tag?: string;
}

// ─── Module State ─────────────────────────────────────────────────────────────

let ctx: AudioContext | null = null;

let masterBus: GainNode | null = null;
let masterLP: BiquadFilterNode | null = null;
let masterGain: GainNode | null = null;
let limiter: DynamicsCompressorNode | null = null;
let reverb: ConvolverNode | null = null;
let reverbReturn: GainNode | null = null;
let scaledTriangleWave: PeriodicWave | null = null;
let fullIrBuffer: AudioBuffer | null = null;
let ecoIrBuffer: AudioBuffer | null = null;
let audioEcoMode = false;
let irTimer: number | null = null;
let currentMasterVolume: number = CONFIG.audio.masterGainDefault;
let masterLpHz: number = CONFIG.audio.masterLpFreq;

const pool: Voice[] = [];
const noteQueue: QueuedNote[] = [];
let schedulerTimer: number | null = null;
let voiceBirthSeq = 0;

let activeScale: ScalePreset =
  SCALES.find((s) => s.id === DEFAULT_SCALE_ID) ?? SCALES[0]!;

let magneticTimingEnabled: boolean = CONFIG.timing.magneticEnabledDefault;

// Rate-limiting timestamps for interference reward
const interferenceTimestamps: number[] = [];

export type AudioStateListener = (isSoundOffVisible: boolean, state: string) => void;

let audioStateListener: AudioStateListener | null = null;
let hasEverRun = false;
let unlockGraceElapsed = false;
let unlockGraceTimer: number | null = null;
let lifecycleCleanup: (() => void) | null = null;

const resumeIfNeeded = createIdempotentResumer(() => {
  notifyAudioState();
});

export interface PingResult {
  freq: number;
  scheduledTime: number;
  schedulingDelayMs: number;
  baseLatencyMs: number;
  outputLatencyMs: number;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Returns the number of currently active synthesizer voices.
 */
export function getLiveVoiceCount(): number {
  let count = 0;
  for (let i = 0; i < pool.length; i++) {
    if (pool[i]!.alive) count++;
  }
  return count;
}

/**
 * Returns current Web Audio hardware & output latency estimates in ms.
 */
export function getAudioLatencies(): { baseLatencyMs: number; outputLatencyMs: number } {
  if (!ctx) return { baseLatencyMs: 0, outputLatencyMs: 0 };
  const base = (ctx.baseLatency || 0) * 1000;
  const output = ((ctx as unknown as { outputLatency?: number }).outputLatency || 0) * 1000;
  return {
    baseLatencyMs: Math.round(base * 10) / 10,
    outputLatencyMs: Math.round(output * 10) / 10,
  };
}

/**
 * Initializes the shared audio lifecycle listeners (pointerup, click, visibilitychange)
 * and iOS audioSession where supported. Does not create AudioContext before a user gesture.
 */
export function initAudio(onStateChange?: AudioStateListener): () => void {
  audioStateListener = onStateChange ?? null;
  applyPlaybackAudioSession();

  if (lifecycleCleanup) {
    return lifecycleCleanup;
  }

  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  window.addEventListener("pointerup", handleAudioLifecycleEvent, true);
  window.addEventListener("click", handleAudioLifecycleEvent, true);
  document.addEventListener("visibilitychange", handleAudioLifecycleEvent);

  lifecycleCleanup = () => {
    window.removeEventListener("pointerup", handleAudioLifecycleEvent, true);
    window.removeEventListener("click", handleAudioLifecycleEvent, true);
    document.removeEventListener("visibilitychange", handleAudioLifecycleEvent);
    if (unlockGraceTimer !== null) {
      clearTimeout(unlockGraceTimer);
      unlockGraceTimer = null;
    }
    if (irTimer !== null) {
      clearTimeout(irTimer);
      irTimer = null;
    }
    lifecycleCleanup = null;
  };
  return lifecycleCleanup;
}

/**
 * Toggle or query magnetic timing.
 */
export function setMagneticTiming(enabled: boolean): void {
  magneticTimingEnabled = enabled;
}

export function isMagneticTimingEnabled(): boolean {
  return magneticTimingEnabled;
}

export function toggleMagneticTiming(): boolean {
  magneticTimingEnabled = !magneticTimingEnabled;
  return magneticTimingEnabled;
}

/**
 * Set the musical scale preset.
 */
export function setScale(id: string): void {
  const found = SCALES.find((s) => s.id === id);
  if (found) activeScale = found;
}

export function getActiveScaleId(): string {
  return activeScale.id;
}

/**
 * Switches reverb impulse response between full and lighter eco-mode durations.
 */
export function setAudioEcoMode(isEco: boolean): void {
  audioEcoMode = isEco;
  if (ctx && reverb && irTimer === null) {
    reverb.buffer = getOrBuildIR(ctx, isEco);
  }
}

/**
 * Sets master output volume (0..1), clamped safely. No UI slider yet (ships in B1).
 */
export function setMasterVolume(gain: number): number {
  const clamped = clamp01(Number.isFinite(gain) ? gain : CONFIG.audio.masterGainDefault);
  currentMasterVolume = clamped;
  if (masterGain && ctx) {
    masterGain.gain.setTargetAtTime(clamped, ctx.currentTime, 0.015);
  }
  return currentMasterVolume;
}

export function getMasterVolume(): number {
  return currentMasterVolume;
}

/**
 * Sets the master low-pass ceiling in Hz (Kids Edition lowers it to keep sound soft).
 */
export function setMasterLowpass(hz: number): void {
  if (!Number.isFinite(hz) || hz < 500) return;
  masterLpHz = hz;
  if (masterLP && ctx) masterLP.frequency.setTargetAtTime(hz, ctx.currentTime, 0.02);
}

/** Shared audio graph handles for lazily-loaded instrument voices (Kids Edition). */
export interface InstrumentBus {
  ctx: AudioContext;
  /** Dry input of the master chain (low-pass → gain → limiter). */
  out: AudioNode;
  /** Reverb send input. */
  send: AudioNode;
  /** Start time: magnetic-grid snapped when rhythm assist is on, otherwise now. */
  startTime: number;
}

export function getAudioTime(): number {
  return ctx ? ctx.currentTime : 0;
}

export function clearScheduledNotes(): void {
  if (!ctx) {
    noteQueue.length = 0;
    return;
  }
  const now = ctx.currentTime;
  for (let i = noteQueue.length - 1; i >= 0; i--) {
    if (noteQueue[i]!.time > now) {
      noteQueue.splice(i, 1);
    }
  }
}

export function stopTaggedVoices(tag: string): void {
  for (let i = noteQueue.length - 1; i >= 0; i--) {
    if (noteQueue[i]!.tag === tag) {
      noteQueue.splice(i, 1);
    }
  }
  if (!ctx) return;
  const t = ctx.currentTime;
  const fadeS = 0.025;
  for (const v of pool) {
    if (!v.alive || !v.nodes || v.nodes.tag !== tag) continue;
    const env = v.nodes.envGain;
    if (typeof env.gain.cancelAndHoldAtTime === "function") {
      env.gain.cancelAndHoldAtTime(t);
    } else {
      env.gain.cancelScheduledValues(t);
      env.gain.setValueAtTime(Math.max(0.0001, env.gain.value), t);
    }
    env.gain.linearRampToValueAtTime(0.0001, t + fadeS);
    const stopAt = t + fadeS + 0.01;
    try { v.nodes.osc1.stop(stopAt); } catch {}
    if (!v.nodes.isSoftSineOnly) {
      try { v.nodes.osc2.stop(stopAt); } catch {}
    }
    v.alive = false;
  }
}

export function getInstrumentBus(when?: number): InstrumentBus | null {
  const audioCtx = ensureCtx();
  if (!audioCtx || !masterBus || !reverb) return null;
  const now = audioCtx.currentTime;
  const explicitTime =
    when !== undefined && Number.isFinite(when) ? Math.max(now, when) : null;
  return {
    ctx: audioCtx,
    out: masterBus,
    send: reverb,
    startTime: explicitTime ?? findMagneticGridTime(now) ?? now,
  };
}

/**
 * Calculates musical note frequency for a given normalized horizontal coordinate (0..1).
 */
export function getFrequencyForX(xNorm: number): number {
  return xToFreq(clamp01(xNorm), activeScale);
}

/**
 * Synthesises and plays a note for a ring spawn.
 *
 * @param x       Canvas X coordinate in device pixels.
 * @param y       Canvas Y coordinate in device pixels.
 * @param width   Canvas width in device pixels.
 * @param height  Canvas height in device pixels.
 * @param speed   Pointer speed in px/ms.
 * @param volumeMultiplier Optional volume scaling (e.g. For quiet idle ripples).
 * @returns Frequency of the note and scheduled playback time in audio seconds.
 */
export function playPing(
  x: number,
  y: number,
  width: number,
  height: number,
  normalizedSpeed: number | null,
  volumeMultiplier = 1.0,
  isDrag = false,
  when?: number,
  tag?: string,
): PingResult | null {
  const audioCtx = ensureCtx();
  if (!audioCtx) return null;

  const now = audioCtx.currentTime;
  const xN = clamp01(x / width);
  const yN = clamp01(y / height);

  const freq = xToFreq(xN, activeScale);
  const cutoff = lerp(CONFIG.audio.cutoffTopHz, CONFIG.audio.cutoffBottomHz, yN);
  const reverbWet = lerp(CONFIG.audio.reverbWetTop, CONFIG.audio.reverbWetBottom, yN);

  const rawVol = velocityToVolume(
    normalizedSpeed,
    isDrag,
    CONFIG.audio.volumeMin,
    CONFIG.audio.volumeDefault,
    CONFIG.audio.volumeMax,
    CONFIG.audio.dragSpeedFloor,
    CONFIG.audio.dragSpeedCeiling,
  );
  const volume = rawVol * volumeMultiplier;

  // Explicit scheduling bypasses magnetic snapping; unscheduled taps use magnetic grid.
  const targetTime =
    when !== undefined && Number.isFinite(when)
      ? Math.max(now, when)
      : (findMagneticGridTime(now) ?? now);

  enqueueNote({
    freq,
    cutoff,
    reverbWet,
    volume,
    time: targetTime,
    attackS: CONFIG.audio.attackS,
    releaseS: CONFIG.audio.releaseS,
    tag,
  });

  const { baseLatencyMs, outputLatencyMs } = getAudioLatencies();
  const schedulingDelayMs = Math.round(Math.max(0, targetTime - now) * 10000) / 10;

  return {
    freq,
    scheduledTime: targetTime,
    schedulingDelayMs,
    baseLatencyMs,
    outputLatencyMs,
  };
}

/**
 * Plays an interference reward (soft fifth above the lower note) if within the
 * rate limit of at most 4 per second.
 *
 * @param lowerFreq Frequency of the lower of the two intersecting rings.
 * @param yNorm     Normalized Y coordinate (0..1) of intersection point.
 * @returns true if the reward was played; false if rate-limited.
 */
export function playInterferenceReward(lowerFreq: number, yNorm = 0.5): boolean {
  const nowMs = performance.now();

  // Prune interference history older than 1 second
  while (
    interferenceTimestamps.length > 0 &&
    nowMs - interferenceTimestamps[0]! > 1000
  ) {
    interferenceTimestamps.shift();
  }

  // Rate limit: at most 4 per second
  if (interferenceTimestamps.length >= CONFIG.interference.maxTriggersPerSecond) {
    return false;
  }

  interferenceTimestamps.push(nowMs);

  const audioCtx = ensureCtx();
  if (!audioCtx) return false;

  const fifthFreq = lowerFreq * CONFIG.interference.intervalRatio;
  const cutoff = lerp(
    CONFIG.audio.cutoffTopHz * 1.1,
    CONFIG.audio.cutoffBottomHz * 1.5,
    clamp01(yNorm),
  );
  const reverbWet = Math.min(
    0.95,
    lerp(CONFIG.audio.reverbWetTop + 0.2, CONFIG.audio.reverbWetBottom + 0.15, clamp01(yNorm)),
  );

  enqueueNote({
    freq: fifthFreq,
    cutoff,
    reverbWet,
    volume: CONFIG.interference.noteVolume,
    time: audioCtx.currentTime,
    attackS: 0.015,
    releaseS: CONFIG.interference.noteReleaseS,
    isSoftSineOnly: true,
  });

  return true;
}

// ─── Magnetic Grid & Lookahead Scheduler ──────────────────────────────────────

/**
 * Computes magnetic grid snapped time if current time is within magneticWindowS of an
 * eighth-note grid step at the configured BPM with light swing.
 */
function findMagneticGridTime(nowAudioTime: number): number | null {
  if (!magneticTimingEnabled) return null;

  const step = 60 / (CONFIG.timing.bpm * 2);
  const swing = CONFIG.timing.swingRatio;
  const windowS = CONFIG.timing.magneticWindowS;

  const approxK = Math.floor(nowAudioTime / step);
  let bestStepTime: number | null = null;
  let minDiff = Infinity;

  // Check nearby eighth note steps
  for (let k = approxK - 1; k <= approxK + 2; k++) {
    if (k < 0) continue;
    // Even step = on-beat; odd step = swung upbeat
    const isOdd = k % 2 !== 0;
    const stepTime = isOdd ? (k + swing) * step : k * step;
    const diff = Math.abs(stepTime - nowAudioTime);

    if (diff <= windowS && diff < minDiff) {
      minDiff = diff;
      bestStepTime = stepTime;
    }
  }

  if (bestStepTime !== null) {
    // If the step was slightly in the past (e.g. 20ms ago), clamp to current audio time
    return Math.max(nowAudioTime, bestStepTime);
  }
  return null;
}

function enqueueNote(note: QueuedNote): void {
  // Keep queue ordered by target time so future-scheduled notes never block immediate taps.
  let idx = noteQueue.length;
  while (idx > 0 && noteQueue[idx - 1]!.time > note.time) {
    idx--;
  }
  noteQueue.splice(idx, 0, note);
  processLookaheadQueue();
}

function startScheduler(): void {
  if (schedulerTimer !== null) return;
  schedulerTimer = window.setInterval(() => {
    processLookaheadQueue();
  }, CONFIG.timing.schedulerIntervalS * 1000);
}

function processLookaheadQueue(): void {
  if (!ctx) return;
  const horizon = ctx.currentTime + CONFIG.timing.lookaheadS;

  while (noteQueue.length > 0) {
    // Look at first note
    if (noteQueue[0]!.time <= horizon) {
      const note = noteQueue.shift()!;
      const voice = acquireVoice();
      buildAndPlayVoice(ctx, voice, note);
    } else {
      break;
    }
  }
}

// ─── Graph Construction & Voice Lifecycle ─────────────────────────────────────

function applyPlaybackAudioSession(): void {
  const nav =
    typeof navigator !== "undefined"
      ? (navigator as unknown as { audioSession?: { type?: string } })
      : undefined;
  configureAudioSession(nav, CONFIG.audio.useAudioSessionPlayback);
}

function notifyAudioState(): void {
  if (!ctx) {
    audioStateListener?.(false, "uninitialized");
    return;
  }
  if (ctx.state === "running") {
    hasEverRun = true;
    unlockGraceElapsed = true;
    if (unlockGraceTimer !== null) {
      clearTimeout(unlockGraceTimer);
      unlockGraceTimer = null;
    }
  }
  const showOff = shouldShowSoundOff(true, ctx.state, hasEverRun, unlockGraceElapsed);
  audioStateListener?.(showOff, ctx.state);
}

function isDocHidden(): boolean {
  return typeof document !== "undefined" && document.hidden;
}

function syncOrResumeCtx(audioCtx: AudioContext, isHidden: boolean): void {
  if (shouldResumeAudio(audioCtx.state, isHidden)) {
    void resumeIfNeeded(audioCtx, isHidden, applyPlaybackAudioSession);
  } else {
    notifyAudioState();
  }
}

/**
 * Shared visibility & gesture lifecycle handler.
 * F6 (suspend-when-hidden) will hook into the document.hidden branch here.
 */
function handleAudioLifecycleEvent(event?: Event): void {
  if (isDocHidden()) {
    // Reserved for F6: suspend-when-hidden
    notifyAudioState();
    return;
  }

  const isUserGesture = event?.type === "pointerup" || event?.type === "click";
  if (!ctx) {
    if (isUserGesture) ensureCtx();
    return;
  }

  syncOrResumeCtx(ctx, false);
}

function ensureCtx(): AudioContext | null {
  if (!ctx) {
    applyPlaybackAudioSession();
    try {
      ctx = new AudioContext();
    } catch {
      return null;
    }
    ctx.addEventListener?.("statechange", notifyAudioState);
    buildMasterGraph(ctx);
    startScheduler();

    if (ctx.state !== "running" && typeof window !== "undefined") {
      unlockGraceElapsed = false;
      unlockGraceTimer = window.setTimeout(() => {
        unlockGraceElapsed = true;
        unlockGraceTimer = null;
        notifyAudioState();
      }, 150);
    }
  }

  syncOrResumeCtx(ctx, isDocHidden());
  return ctx;
}

function getOrBuildIR(audioCtx: AudioContext, isEco: boolean): AudioBuffer {
  if (isEco) {
    if (!ecoIrBuffer) {
      ecoIrBuffer = generateIR(audioCtx, CONFIG.audio.ecoIrDurationS, CONFIG.audio.irDecay);
    }
    return ecoIrBuffer;
  }
  if (!fullIrBuffer) {
    fullIrBuffer = generateIR(audioCtx, CONFIG.audio.irDurationS, CONFIG.audio.irDecay);
  }
  return fullIrBuffer;
}

function buildMasterGraph(audioCtx: AudioContext): void {
  if (typeof audioCtx.createPeriodicWave === "function") {
    const { real, imag } = buildScaledTriangleWaveCoeffs(CONFIG.audio.osc2TriangleAtten);
    scaledTriangleWave = audioCtx.createPeriodicWave(real, imag);
  } else {
    scaledTriangleWave = null;
  }

  // Synthesised impulse response reverb (deferred off the first-tap critical path)
  reverb = audioCtx.createConvolver();
  fullIrBuffer = null;
  ecoIrBuffer = null;
  if (CONFIG.audio.deferredIrEnabled && typeof window !== "undefined") {
    if (irTimer !== null) clearTimeout(irTimer);
    irTimer = window.setTimeout(() => {
      irTimer = null;
      if (ctx === audioCtx && reverb) {
        reverb.buffer = getOrBuildIR(audioCtx, audioEcoMode);
      }
    }, 0);
  } else {
    reverb.buffer = getOrBuildIR(audioCtx, audioEcoMode);
  }

  reverbReturn = audioCtx.createGain();
  reverbReturn.gain.value = 1.0;

  masterBus = audioCtx.createGain();
  masterBus.gain.value = 1.0;

  // Gentle high-frequency roll-off
  masterLP = audioCtx.createBiquadFilter();
  masterLP.type = "lowpass";
  masterLP.frequency.value = masterLpHz;
  masterLP.Q.value = 0.5;

  // Master volume gain stage (placed before protective limiter)
  masterGain = audioCtx.createGain();
  masterGain.gain.value = currentMasterVolume;

  // Near-brick-wall limiter to protect ears during dense overlapping play
  limiter = audioCtx.createDynamicsCompressor();
  limiter.threshold.value = CONFIG.audio.limiterThresholdDb;
  limiter.knee.value = 3;
  limiter.ratio.value = CONFIG.audio.limiterRatio;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.08;

  reverb.connect(reverbReturn);
  reverbReturn.connect(masterBus);
  masterBus.connect(masterLP);
  masterLP.connect(masterGain);
  masterGain.connect(limiter);
  limiter.connect(audioCtx.destination);
}

function buildAndPlayVoice(
  audioCtx: AudioContext,
  voice: Voice,
  note: QueuedNote,
): void {
  const { freq, cutoff, reverbWet, volume, time, attackS, releaseS, isSoftSineOnly, tag } =
    note;

  const osc1 = audioCtx.createOscillator();
  osc1.type = "sine";
  osc1.frequency.value = freq;

  const osc2 = audioCtx.createOscillator();
  osc2.frequency.value = freq;
  osc2.detune.value = (Math.random() - 0.5) * 6; // ±3 cents warmth

  const envGain = audioCtx.createGain();
  const startTime = Math.max(audioCtx.currentTime, time);
  const dryFactor = Math.max(0.05, 1.0 - reverbWet * 0.65);

  const voiceLP = audioCtx.createBiquadFilter();
  voiceLP.type = "lowpass";
  voiceLP.frequency.value = cutoff;
  voiceLP.Q.value = 0.8;

  const sendGain = audioCtx.createGain();

  let nodes: VoiceNodes;
  if (CONFIG.audio.fiveNodeVoiceEnabled) {
    // 5-node voice graph: osc1, osc2 (PeriodicWave), envGain, voiceLP, sendGain
    if (!isSoftSineOnly) {
      if (scaledTriangleWave && typeof osc2.setPeriodicWave === "function") {
        osc2.setPeriodicWave(scaledTriangleWave);
      } else {
        osc2.type = "triangle";
      }
      osc2.connect(envGain);
    }
    osc1.connect(envGain);

    envGain.gain.setValueAtTime(0.0001, startTime);
    envGain.gain.linearRampToValueAtTime(
      CONFIG.audio.peakGain * volume * dryFactor,
      startTime + attackS,
    );
    envGain.gain.exponentialRampToValueAtTime(0.0001, startTime + attackS + releaseS);

    sendGain.gain.value = reverbWet / dryFactor;
    envGain.connect(voiceLP);
    voiceLP.connect(masterBus!);
    voiceLP.connect(sendGain);
    sendGain.connect(reverb!);

    nodes = { osc1, osc2, envGain, voiceLP, sendGain, isSoftSineOnly, tag };
  } else {
    osc2.type = "triangle";
    const osc2Atten = audioCtx.createGain();
    osc2Atten.gain.value = isSoftSineOnly ? 0.0 : CONFIG.audio.osc2TriangleAtten;
    const mixGain = audioCtx.createGain();
    mixGain.gain.value = 1.0;

    envGain.gain.setValueAtTime(0.0001, startTime);
    envGain.gain.linearRampToValueAtTime(CONFIG.audio.peakGain * volume, startTime + attackS);
    envGain.gain.exponentialRampToValueAtTime(0.0001, startTime + attackS + releaseS);

    const dryGain = audioCtx.createGain();
    dryGain.gain.value = dryFactor;
    sendGain.gain.value = reverbWet;

    osc1.connect(mixGain);
    if (!isSoftSineOnly) {
      osc2.connect(osc2Atten);
      osc2Atten.connect(mixGain);
    }
    mixGain.connect(envGain);
    envGain.connect(voiceLP);
    voiceLP.connect(dryGain);
    voiceLP.connect(sendGain);
    dryGain.connect(masterBus!);
    sendGain.connect(reverb!);

    nodes = { osc1, osc2, osc2Atten, mixGain, envGain, voiceLP, dryGain, sendGain, isSoftSineOnly, tag };
  }

  const totalDuration = attackS + releaseS + 0.1;
  osc1.start(startTime);
  if (!isSoftSineOnly) osc2.start(startTime);
  osc1.stop(startTime + totalDuration);
  if (!isSoftSineOnly) osc2.stop(startTime + totalDuration);

  const gen = activateVoiceSlot(voice, nodes, ++voiceBirthSeq);

  osc1.onended = () => {
    disconnectVoiceNodes(nodes);
    releaseVoiceSlot(voice, nodes, gen);
  };
}

function disconnectVoiceNodes(n: VoiceNodes): void {
  const list: Array<AudioNode | undefined> = [
    n.osc1, n.osc2, n.envGain, n.voiceLP, n.sendGain, n.osc2Atten, n.mixGain, n.dryGain,
  ];
  for (const node of list) {
    if (!node) continue;
    try { node.disconnect(); } catch {}
  }
}

function acquireVoice(): Voice {
  const decision = selectVoiceSlot(pool, CONFIG.audio.maxVoices);
  if (decision.kind === "reuse") {
    return pool[decision.index]!;
  }
  if (decision.kind === "grow") {
    const v: Voice = { alive: false, bornAt: 0, generation: 0, nodes: null };
    pool.push(v);
    return v;
  }

  // Evict oldest voice with smooth 50ms fade
  const oldest = pool[decision.index]!;

  if (oldest.nodes && ctx) {
    const t = ctx.currentTime;
    const env = oldest.nodes.envGain;
    if (typeof env.gain.cancelAndHoldAtTime === "function") {
      env.gain.cancelAndHoldAtTime(t);
    } else {
      env.gain.cancelScheduledValues(t);
      env.gain.setValueAtTime(Math.max(0.0001, env.gain.value), t);
    }
    env.gain.linearRampToValueAtTime(0.0001, t + CONFIG.audio.evictFadeS);
    const stopAt = t + CONFIG.audio.evictFadeS + 0.01;
    try { oldest.nodes.osc1.stop(stopAt); } catch {}
    if (!oldest.nodes.isSoftSineOnly) {
      try { oldest.nodes.osc2.stop(stopAt); } catch {}
    }
  }

  oldest.alive = false;
  return oldest;
}

// ─── Impulse Response Generation ─────────────────────────────────────────────

function generateIR(
  audioCtx: AudioContext,
  durationS: number,
  decay: number,
): AudioBuffer {
  const sr = audioCtx.sampleRate;
  const len = Math.floor(sr * durationS);
  const buf = audioCtx.createBuffer(2, len, sr);

  for (let ch = 0; ch < 2; ch++) {
    fillReverbChannelRecurrence(buf.getChannelData(ch), decay);
  }
  return buf;
}

// ─── Scale & Math Helpers ────────────────────────────────────────────────────

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
