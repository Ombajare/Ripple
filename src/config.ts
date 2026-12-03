/**
 * config.ts — Central configuration for Ripple.
 *
 * All tunable parameters are grouped here so you can easily customize
 * timing, synthesis, visual feel, idle behaviour, and accessibility.
 */

export const CONFIG = {
  // ─── Timing & Magnetic Grid ───────────────────────────────────────────────
  timing: {
    /** Beats per minute. */
    bpm: 70,
    /**
     * Eighth-note grid step duration in seconds: 60 / (bpm * 2).
     * At 70 BPM: ~0.42857 s (~428.6 ms per eighth-note step).
     */
    get stepDurationS(): number {
      return 60 / (this.bpm * 2);
    },
    /**
     * Light swing ratio (0 = straight grid, 0.08 = ~54/46 light swing).
     * Off-beats (odd eighth notes) are delayed by swingRatio * stepDurationS.
     */
    swingRatio: 0.08,
    /**
     * Magnetic snapping window in seconds (120 ms).
     * If a tap occurs within this window of a grid step, it snaps to it.
     */
    magneticWindowS: 0.12,
    /** Lookahead scheduler interval in seconds (25 ms). */
    schedulerIntervalS: 0.025,
    /** Lookahead scheduling horizon in seconds (100 ms). */
    lookaheadS: 0.1,
    /** Default state for magnetic timing snapping. */
    magneticEnabledDefault: true,
  },

  // ─── Interference Reward ──────────────────────────────────────────────────
  interference: {
    /** Maximum number of interference sound & shimmer triggers per second. */
    maxTriggersPerSecond: 4,
    /** Frequency ratio for the harmony above the lower note (3:2 = perfect fifth). */
    intervalRatio: 1.5,
    /** Synth volume for the interference harmony note (relative to normal ping). */
    noteVolume: 0.22,
    /** Synth release time in seconds for the soft fifth note. */
    noteReleaseS: 1.2,
    /** Number of shimmer spark particles generated per ring intersection. */
    shimmerParticleCount: 10,
    /** Lifetime of shimmer particles in milliseconds. */
    shimmerLifetimeMs: 800,
    /** Shimmer particle size in CSS pixels. */
    shimmerSizePx: 2.0,
  },

  // ─── Idle Behaviour ───────────────────────────────────────────────────────
  idle: {
    /** Milliseconds of inactivity before idle mode activates (20 seconds). */
    timeoutMs: 20_000,
    /** Minimum interval between automatic idle ripples in milliseconds. */
    autoRippleMinIntervalMs: 4_000,
    /** Maximum interval between automatic idle ripples in milliseconds. */
    autoRippleMaxIntervalMs: 8_000,
    /** Volume scaling factor for automatic idle ripples (very quiet). */
    autoRippleVolumeFactor: 0.18,
    /** Number of drifting fireflies in standard performance mode. */
    fireflyCount: 22,
    /** Drifting speed range in pixels per second. */
    fireflyMinSpeedPx: 10,
    fireflyMaxSpeedPx: 30,
    /** Firefly visual radius in pixels. */
    fireflyRadiusPx: 2.2,
    /** Glow aura radius in pixels. */
    fireflyGlowRadiusPx: 9,
    /** Pulse rate in radians per second. */
    fireflyPulseRate: 1.8,
  },

  // ─── Safety & Accessibility ───────────────────────────────────────────────
  safety: {
    /** Maximum allowed screen flashes per second (WCAG limit: 3/sec). */
    maxFlashesPerSecond: 3,
    /** Evaluation window for flash rate limiting in milliseconds. */
    flashWindowMs: 1_000,
    /**
     * In Reduced Motion mode:
     * - Rings expand slower by this factor (longer lifetime).
     */
    reducedMotionExpansionSlowdown: 1.5,
    /** Max radius scale factor in Reduced Motion mode (smaller rings). */
    reducedMotionRadiusFactor: 0.24,
    /** Soft initial alpha ramp to eliminate sudden visual flash on spawn. */
    reducedMotionSoftAttackMs: 200,
  },

  // ─── Performance Monitoring ───────────────────────────────────────────────
  performance: {
    /** Target frame time threshold in milliseconds (20 ms = 50 FPS). */
    frameTimeThresholdMs: 20,
    /** Continuous duration in milliseconds above threshold to trigger low detail (2 s). */
    slowDurationThresholdMs: 2_000,
    /** Reduced glow passes per ring in low detail mode (1 instead of 3). */
    lowDetailGlowLayers: 1,
    /** Reduced fireflies count in low detail mode. */
    lowDetailFireflyCount: 6,
    /** Maximum devicePixelRatio while eco / low-detail mode is active. */
    ecoMaxDpr: 1.5,
    /** Exit eco mode when smoothed frame time stays at or below this threshold (ms). */
    recoveryFrameTimeThresholdMs: 18,
    /** Continuous duration (ms) below recovery threshold required to exit eco mode. */
    recoveryDurationThresholdMs: 3_000,
    /** Minimum cooldown (ms) between eco-mode transitions to prevent flapping. */
    transitionCooldownMs: 5_000,
  },

  // ─── Audio Synthesis Engine ───────────────────────────────────────────────
  audio: {
    maxVoices: 24,
    attackS: 0.006,
    releaseS: 1.9,
    peakGain: 0.24,
    osc2TriangleAtten: 0.12,
    evictFadeS: 0.05,
    masterLpFreq: 15_000,
    limiterThresholdDb: -3,
    limiterRatio: 20,
    masterGainDefault: 0.8,
    cutoffTopHz: 7_000,
    cutoffBottomHz: 350,
    reverbWetTop: 0.06,
    reverbWetBottom: 0.8,
    /** Drag velocity (screen short-sides / sec) mapping to floor & ceiling. */
    dragSpeedFloor: 0.15,
    dragSpeedCeiling: 3.0,
    /** Normalized voice volume floor (slow drag), default (tap), and ceiling (fast drag). */
    volumeMin: 0.25,
    volumeDefault: 0.75,
    volumeMax: 1.0,
    irDurationS: 2.8,
    irDecay: 2.3,
    /** Shorter reverb IR duration (s) used only while eco mode is active. */
    ecoIrDurationS: 1.0,
    /** Defer reverb IR generation off the first-tap / first-frame critical path. */
    deferredIrEnabled: true,
    /** Use 5-node voice graph (PeriodicWave + folded dry gain). */
    fiveNodeVoiceEnabled: true,
    /** Use navigator.audioSession.type = 'playback' on iOS Safari where supported. */
    useAudioSessionPlayback: true,
  },

  // ─── Input & Drag Dynamics ────────────────────────────────────────────────
  input: {
    /** Minimum interval between drag-spawned rings/notes in milliseconds. */
    dragSpawnIntervalMs: 95,
    /** Minimum travel distance as a fraction of screen short side to emit a drag note. */
    dragSpawnMinDistanceRatio: 0.04,
    /** Velocity smoothing window in milliseconds. */
    sampleWindowMs: 80,
  },

  // ─── Local Analytics ──────────────────────────────────────────────────────
  analytics: {
    /** Maximum number of historical sessions retained in localStorage. */
    maxSessions: 50,
    /** Throttle interval (ms) for flushing analytics to localStorage. */
    flushIntervalMs: 5_000,
  },

  // ─── HUD & Quiet Settings ─────────────────────────────────────────────────
  hud: {
    /** Auto-fade delay (ms) after play/inactivity when popover is closed. */
    fadeDelayMs: 3_000,
    /** Set false to keep the quiet settings button always opaque. */
    autoFadeEnabled: true,
  },

  // ─── Kids Edition (ages 1–4) ──────────────────────────────────────────────
  kids: {
    /** Kids mode is on by default; `?kids=0` restores the original experience. */
    enabledByDefault: true,
    /** Kids mode never starts louder than this master volume (0..1). */
    maxStartVolume: 0.6,
    /** Master low-pass ceiling in Hz (softer, no shrill highs). */
    masterLpHz: 6_000,
    /** Characters on screen at once (normal / eco mode). */
    maxCharacters: 5,
    ecoMaxCharacters: 3,
    /** Base character size as a fraction of the screen's short side. */
    characterSizeFactor: 0.26,
    /** Character-sound rate limit; taps over the limit fall back to the soft note. */
    sfxMaxPerSecond: 3,
    sfxMinGapMs: 220,
    /** A bigger "surprise" moment happens every N character taps, N random in range. */
    surpriseMinTaps: 5,
    surpriseMaxTaps: 9,
    /** Pond wakes sooner when nobody is touching it. */
    idleTimeoutMs: 6_000,
    autoRippleMinIntervalMs: 3_500,
    autoRippleMaxIntervalMs: 6_500,
    /** Fireflies are bigger and easier to see. */
    fireflyScale: 2.2,
    /** Parent area: press-and-hold time, and how long settings stay unlocked. */
    parentHoldMs: 3_000,
    parentOpenMs: 120_000,
    /** Length of the gentle dim-down before the pond falls asleep. */
    sleepDrowsyMs: 25_000,
    /** Tiny butterflies drifting across the pond. */
    ambientButterflies: 3,
    /** Day-pond background colour (RGB). */
    pondDayRgb: [10, 78, 110],
  },

  // ─── Visual Renderer ──────────────────────────────────────────────────────
  renderer: {
    maxRings: 150,
    lifetimeMinMs: 4_000,
    lifetimeMaxMs: 6_000,
    maxRadiusFactor: 0.42,
    lineWidthPx: 1.5,
    /** Ring alpha curve toggle: 'v2' stays visible full life; 'legacy' fades at t=0.25. */
    ringFadeCurve: "v2" as "legacy" | "v2",
    fadeAlpha: 0.04,
    fadeAlphaV2: 0.12,
    standardGlowLayers: 3,
    v2GlowLayers: 2,
    v2CoreAlphaScale: 0.65,
    v2OuterAlphaScale: 0.18,
    v2LightnessPct: 68,
    minVisibleAlpha: 0.005,
    dprCapEnabled: true,
    maxDpr: 2,
    /** Debounce window (ms) for window resize events so storms don't wipe the canvas. */
    resizeDebounceMs: 150,
    /** Reuse activeRings array across frames (false falls back to per-frame array). */
    zeroAllocRingLoop: true,
    /** Cache quantized hsla strings across frames (false falls back to template strings). */
    colorCacheEnabled: true,
  },
} as const;

export type RippleConfig = typeof CONFIG;
