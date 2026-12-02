/**
 * Pure impulse-response & periodic-wave helpers for F4.
 * Replaces per-sample power calls with a single multiplicative recurrence.
 */

export function fillReverbChannelRecurrence(
  data: Float32Array,
  decay: number,
  rng: () => number = Math.random,
): void {
  const len = data.length;
  if (len === 0) return;

  // Exponential recurrence matching (1 - i / len)^decay tail energy without Math.pow per sample
  const step = Math.exp(-decay / len);
  let env = 1;
  for (let i = 0; i < len; i++) {
    data[i] = (rng() * 2 - 1) * env;
    env *= step;
  }

  // Pre-delay smoothing
  for (let i = 1; i < 64 && i < len; i++) {
    data[i] = data[i]! * 0.1 + (data[i - 1] ?? 0) * 0.9;
  }
}

/**
 * Builds Fourier coefficients for a triangle wave pre-attenuated by `atten`,
 * allowing osc2 to connect directly into envGain without an osc2Atten or mixGain node.
 */
export function buildScaledTriangleWaveCoeffs(
  atten: number,
  harmonics = 16,
): { real: Float32Array; imag: Float32Array } {
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  const scale = (8 / (Math.PI * Math.PI)) * atten;

  for (let k = 1; k <= harmonics; k += 2) {
    const sign = ((k - 1) / 2) % 2 === 0 ? 1 : -1;
    imag[k] = (scale * sign) / (k * k);
  }
  return { real, imag };
}
