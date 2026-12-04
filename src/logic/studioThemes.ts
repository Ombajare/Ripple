/**
 * logic/studioThemes.ts — Theme definitions and instrument-specific visual styles
 * for Ripple Studio's sound-reactive visual engine.
 *
 * Pure data & helpers: completely independent of Web Audio and DOM.
 */

import type { StudioVoiceId } from "./recorder.js";

export type StudioThemeId = "deep_ocean" | "aurora" | "cosmic_drift";

export type ParticleShape = "circle" | "spark" | "diamond" | "star" | "ring";

export interface StudioTheme {
  id: StudioThemeId;
  name: string;
  pondRgb: readonly [number, number, number];
  accentColors: readonly string[];
  ribbonColor: string;
  ambientKind: "bubbles" | "curtain" | "stars";
}

export interface InstrumentVisualStyle {
  shape: ParticleShape;
  particleCountBase: number;
  speedScale: number;
  colorIndex: number;
}

export const DEFAULT_STUDIO_THEME_ID: StudioThemeId = "deep_ocean";

export const STUDIO_THEMES: Readonly<Record<StudioThemeId, StudioTheme>> = {
  deep_ocean: {
    id: "deep_ocean",
    name: "Deep Ocean",
    pondRgb: [4, 24, 48],
    accentColors: ["#22d3ee", "#2dd4bf", "#38bdf8", "#7dd3fc"],
    ribbonColor: "rgba(45, 212, 191, 0.55)",
    ambientKind: "bubbles",
  },
  aurora: {
    id: "aurora",
    name: "Aurora",
    pondRgb: [10, 14, 34],
    accentColors: ["#a78bfa", "#34d399", "#22d3ee", "#c084fc"],
    ribbonColor: "rgba(167, 139, 250, 0.55)",
    ambientKind: "curtain",
  },
  cosmic_drift: {
    id: "cosmic_drift",
    name: "Cosmic Drift",
    pondRgb: [5, 6, 16],
    accentColors: ["#f472b6", "#818cf8", "#fde047", "#60a5fa"],
    ribbonColor: "rgba(129, 140, 248, 0.55)",
    ambientKind: "stars",
  },
};

export const STUDIO_THEME_IDS: readonly StudioThemeId[] = [
  "deep_ocean",
  "aurora",
  "cosmic_drift",
];

export const INSTRUMENT_VISUAL_STYLES: Readonly<Record<StudioVoiceId, InstrumentVisualStyle>> = {
  pond_synth: { shape: "circle", particleCountBase: 8, speedScale: 1.0, colorIndex: 0 },
  xylophone: { shape: "spark", particleCountBase: 10, speedScale: 1.25, colorIndex: 1 },
  marimba: { shape: "circle", particleCountBase: 9, speedScale: 0.85, colorIndex: 2 },
  glockenspiel: { shape: "star", particleCountBase: 12, speedScale: 1.35, colorIndex: 3 },
  musicbox: { shape: "diamond", particleCountBase: 10, speedScale: 0.95, colorIndex: 1 },
  drum: { shape: "ring", particleCountBase: 6, speedScale: 1.4, colorIndex: 0 },
  kazoo: { shape: "spark", particleCountBase: 11, speedScale: 1.15, colorIndex: 2 },
};

export function isStudioThemeId(v: unknown): v is StudioThemeId {
  return v === "deep_ocean" || v === "aurora" || v === "cosmic_drift";
}

export function getStudioTheme(id?: string): StudioTheme {
  return isStudioThemeId(id) ? STUDIO_THEMES[id] : STUDIO_THEMES[DEFAULT_STUDIO_THEME_ID];
}
