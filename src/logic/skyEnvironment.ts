/**
 * logic/skyEnvironment.ts — Pure Sky World atmosphere: drifting clouds,
 * warm sunlight, perching branches with blossoms, and gentle wind-blown motes.
 */

export interface SkyCloud {
  xNorm: number;
  yNorm: number;
  scaleFactor: number;
  speedNorm: number;
  bobPhase: number;
}

export interface SkyPerch {
  id: string;
  xNorm: number;
  yNorm: number;
  widthFactor: number;
  swayEnergy: number;
  blossomBloom: number;
}

export interface WindMote {
  xNorm: number;
  yNorm: number;
  speed: number;
  sizePx: number;
  phase: number;
}

const MAX_MOTES = 20;
const ECO_MAX_MOTES = 6;

export function createSkyEnvironment(rng: () => number = Math.random) {
  const clouds: SkyCloud[] = [
    { xNorm: 0.2, yNorm: 0.22, scaleFactor: 0.14, speedNorm: 0.008, bobPhase: 0.4 },
    { xNorm: 0.58, yNorm: 0.16, scaleFactor: 0.18, speedNorm: 0.006, bobPhase: 2.1 },
    { xNorm: 0.85, yNorm: 0.28, scaleFactor: 0.12, speedNorm: 0.01, bobPhase: 4.0 },
  ];

  const perches: SkyPerch[] = [
    { id: "perch-left", xNorm: 0.18, yNorm: 0.72, widthFactor: 0.18, swayEnergy: 0, blossomBloom: 0 },
    { id: "perch-right", xNorm: 0.82, yNorm: 0.68, widthFactor: 0.18, swayEnergy: 0, blossomBloom: 0 },
  ];

  const motes: WindMote[] = Array.from({ length: MAX_MOTES }, () => ({
    xNorm: rng(),
    yNorm: 0.1 + rng() * 0.75,
    speed: 0.018 + rng() * 0.025,
    sizePx: 1.6 + rng() * 2.0,
    phase: rng() * Math.PI * 2,
  }));

  let windGust = 0;

  function triggerWindGust(strength = 1): void {
    windGust = Math.min(1.5, windGust + strength);
    for (const p of perches) {
      p.swayEnergy = Math.min(1, p.swayEnergy + 0.45 * strength);
    }
  }

  function notifyWingActivity(xNorm: number, yNorm: number): void {
    for (const p of perches) {
      const dist = Math.hypot(p.xNorm - xNorm, p.yNorm - yNorm);
      if (dist < 0.26) {
        p.swayEnergy = Math.min(1, p.swayEnergy + 0.6);
        p.blossomBloom = Math.min(1, p.blossomBloom + 0.8);
      }
    }
  }

  function step(dtS: number, isEco: boolean, reducedMotion: boolean): void {
    windGust = Math.max(0, windGust - dtS * 0.55);
    const windMul = reducedMotion ? 0 : 1 + windGust * 1.4;

    for (const p of perches) {
      p.swayEnergy = Math.max(0, p.swayEnergy - dtS * 0.8);
      p.blossomBloom = Math.max(0, p.blossomBloom - dtS * 0.35);
    }

    if (reducedMotion) return;

    for (const c of clouds) {
      c.xNorm += c.speedNorm * windMul * dtS;
      if (c.xNorm > 1.18) c.xNorm = -0.18;
    }

    const cap = isEco ? ECO_MAX_MOTES : MAX_MOTES;
    for (let i = 0; i < cap; i++) {
      const m = motes[i]!;
      m.xNorm += m.speed * windMul * dtS;
      m.yNorm += Math.sin(m.phase + m.xNorm * 8) * 0.008 * dtS;
      if (m.xNorm > 1.05) {
        m.xNorm = -0.05;
        m.yNorm = 0.1 + rng() * 0.75;
      }
    }
  }

  return {
    clouds,
    perches,
    motes,
    getMaxMotes: (isEco: boolean) => (isEco ? ECO_MAX_MOTES : MAX_MOTES),
    getWindGust: () => windGust,
    triggerWindGust,
    notifyWingActivity,
    step,
  };
}
