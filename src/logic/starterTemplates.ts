/**
 * logic/starterTemplates.ts — Lightweight built-in starter compositions for Ripple Studio.
 *
 * Opening a starter template always instantiates a fresh editable CompositionV1 copy
 * without ever mutating the original template definitions.
 */

import { createNewComposition, type CompositionV1 } from "./composition.js";
import type { SequencerTrack } from "./sequencerModel.js";
import type { StudioThemeId } from "./studioThemes.js";
import type { LoopBars } from "./transport.js";

export interface StarterTemplate {
  id: string;
  name: string;
  bpm: number;
  bars: LoopBars;
  scaleId: string;
  themeId: StudioThemeId;
  tracks: SequencerTrack[];
}

export const STARTER_TEMPLATES: readonly StarterTemplate[] = [
  {
    id: "starter_ambient_ocean",
    name: "Ambient Ocean",
    bpm: 76,
    bars: 2,
    scaleId: "major_pentatonic",
    themeId: "deep_ocean",
    tracks: [
      {
        id: "t-ocean-synth",
        name: "Ocean Pad",
        instrumentId: "pond_synth",
        muted: false,
        solo: false,
        gain: 0.85,
        notes: [
          { id: "o1", stepIndex: 0, xNorm: 0.2, yNorm: 0.65, velocity: 0.7, gateSteps: 4 },
          { id: "o2", stepIndex: 8, xNorm: 0.5, yNorm: 0.6, velocity: 0.65, gateSteps: 4 },
          { id: "o3", stepIndex: 16, xNorm: 0.35, yNorm: 0.7, velocity: 0.7, gateSteps: 4 },
          { id: "o4", stepIndex: 24, xNorm: 0.65, yNorm: 0.55, velocity: 0.6, gateSteps: 4 },
        ],
      },
      {
        id: "t-ocean-marimba",
        name: "Marimba",
        instrumentId: "marimba",
        muted: false,
        solo: false,
        gain: 0.8,
        notes: [
          { id: "om1", stepIndex: 4, xNorm: 0.4, yNorm: 0.45, velocity: 0.6, gateSteps: 1 },
          { id: "om2", stepIndex: 12, xNorm: 0.6, yNorm: 0.4, velocity: 0.65, gateSteps: 1 },
          { id: "om3", stepIndex: 20, xNorm: 0.75, yNorm: 0.35, velocity: 0.7, gateSteps: 1 },
          { id: "om4", stepIndex: 28, xNorm: 0.5, yNorm: 0.45, velocity: 0.6, gateSteps: 1 },
        ],
      },
    ],
  },
  {
    id: "starter_cosmic_pulse",
    name: "Cosmic Pulse",
    bpm: 108,
    bars: 2,
    scaleId: "hirajoshi",
    themeId: "cosmic_drift",
    tracks: [
      {
        id: "t-cosmic-drum",
        name: "Pulse Drum",
        instrumentId: "drum",
        muted: false,
        solo: false,
        gain: 0.9,
        notes: [
          { id: "cd1", stepIndex: 0, xNorm: 0.2, yNorm: 0.8, velocity: 0.9, gateSteps: 1 },
          { id: "cd2", stepIndex: 6, xNorm: 0.2, yNorm: 0.7, velocity: 0.65, gateSteps: 1 },
          { id: "cd3", stepIndex: 8, xNorm: 0.2, yNorm: 0.8, velocity: 0.85, gateSteps: 1 },
          { id: "cd4", stepIndex: 16, xNorm: 0.2, yNorm: 0.8, velocity: 0.9, gateSteps: 1 },
          { id: "cd5", stepIndex: 24, xNorm: 0.2, yNorm: 0.8, velocity: 0.85, gateSteps: 1 },
          { id: "cd6", stepIndex: 28, xNorm: 0.3, yNorm: 0.6, velocity: 0.7, gateSteps: 1 },
        ],
      },
      {
        id: "t-cosmic-box",
        name: "Starlight Box",
        instrumentId: "musicbox",
        muted: false,
        solo: false,
        gain: 0.75,
        notes: [
          { id: "cb1", stepIndex: 2, xNorm: 0.35, yNorm: 0.35, velocity: 0.75, gateSteps: 1 },
          { id: "cb2", stepIndex: 10, xNorm: 0.55, yNorm: 0.3, velocity: 0.8, gateSteps: 1 },
          { id: "cb3", stepIndex: 18, xNorm: 0.75, yNorm: 0.25, velocity: 0.8, gateSteps: 1 },
          { id: "cb4", stepIndex: 26, xNorm: 0.6, yNorm: 0.35, velocity: 0.7, gateSteps: 1 },
        ],
      },
    ],
  },
  {
    id: "starter_calm_rain",
    name: "Calm Rain",
    bpm: 72,
    bars: 2,
    scaleId: "raga_bhoopali",
    themeId: "aurora",
    tracks: [
      {
        id: "t-rain-glock",
        name: "Raindrops",
        instrumentId: "glockenspiel",
        muted: false,
        solo: false,
        gain: 0.65,
        notes: [
          { id: "rg1", stepIndex: 1, xNorm: 0.8, yNorm: 0.3, velocity: 0.55, gateSteps: 1 },
          { id: "rg2", stepIndex: 5, xNorm: 0.6, yNorm: 0.35, velocity: 0.5, gateSteps: 1 },
          { id: "rg3", stepIndex: 11, xNorm: 0.7, yNorm: 0.25, velocity: 0.6, gateSteps: 1 },
          { id: "rg4", stepIndex: 19, xNorm: 0.5, yNorm: 0.4, velocity: 0.55, gateSteps: 1 },
          { id: "rg5", stepIndex: 27, xNorm: 0.85, yNorm: 0.25, velocity: 0.6, gateSteps: 1 },
        ],
      },
      {
        id: "t-rain-synth",
        name: "Warm Mist",
        instrumentId: "pond_synth",
        muted: false,
        solo: false,
        gain: 0.8,
        notes: [
          { id: "rs1", stepIndex: 0, xNorm: 0.25, yNorm: 0.7, velocity: 0.6, gateSteps: 4 },
          { id: "rs2", stepIndex: 16, xNorm: 0.45, yNorm: 0.65, velocity: 0.65, gateSteps: 4 },
        ],
      },
    ],
  },
  {
    id: "starter_retro_arcade",
    name: "Retro Arcade",
    bpm: 128,
    bars: 1,
    scaleId: "blues",
    themeId: "cosmic_drift",
    tracks: [
      {
        id: "t-arcade-xylo",
        name: "Lead Xylo",
        instrumentId: "xylophone",
        muted: false,
        solo: false,
        gain: 0.85,
        notes: [
          { id: "ax1", stepIndex: 0, xNorm: 0.3, yNorm: 0.3, velocity: 0.85, gateSteps: 1 },
          { id: "ax2", stepIndex: 3, xNorm: 0.45, yNorm: 0.3, velocity: 0.8, gateSteps: 1 },
          { id: "ax3", stepIndex: 6, xNorm: 0.6, yNorm: 0.25, velocity: 0.9, gateSteps: 1 },
          { id: "ax4", stepIndex: 10, xNorm: 0.75, yNorm: 0.2, velocity: 0.85, gateSteps: 1 },
          { id: "ax5", stepIndex: 12, xNorm: 0.6, yNorm: 0.3, velocity: 0.8, gateSteps: 1 },
        ],
      },
      {
        id: "t-arcade-drum",
        name: "Kick",
        instrumentId: "drum",
        muted: false,
        solo: false,
        gain: 0.95,
        notes: [
          { id: "ad1", stepIndex: 0, xNorm: 0.15, yNorm: 0.8, velocity: 0.95, gateSteps: 1 },
          { id: "ad2", stepIndex: 4, xNorm: 0.15, yNorm: 0.8, velocity: 0.85, gateSteps: 1 },
          { id: "ad3", stepIndex: 8, xNorm: 0.15, yNorm: 0.8, velocity: 0.95, gateSteps: 1 },
          { id: "ad4", stepIndex: 12, xNorm: 0.15, yNorm: 0.8, velocity: 0.85, gateSteps: 1 },
        ],
      },
    ],
  },
];

export function instantiateStarterTemplate(templateId: string, now = Date.now()): CompositionV1 | null {
  const tpl = STARTER_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) return null;
  return createNewComposition({
    name: tpl.name,
    bpm: tpl.bpm,
    bars: tpl.bars,
    scaleId: tpl.scaleId,
    themeId: tpl.themeId,
    tracks: tpl.tracks,
    now,
  });
}
