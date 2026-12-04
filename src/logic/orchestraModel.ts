/**
 * logic/orchestraModel.ts — Pure versioned data model & helpers for
 * My Pond Orchestra compositions (`OrchestraCompositionV1`).
 *
 * Designed for an approachable 1-bar (16-step) rhythm grid today while
 * preserving `bars` and `stepsPerBar` for future multi-bar expansion.
 */

import type { WorldEnvironment } from "./creatureTypes.js";
import {
  getOrchestraSound,
  getOrchestraSoundsForWorld,
  type OrchestraSoundMode,
} from "./soundCatalog.js";
import { clampBpm } from "./transport.js";

export const ORCHESTRA_SCHEMA_VERSION = 1;
export const ORCHESTRA_STEPS_PER_BAR = 16;
export const MAX_ORCHESTRA_LAYERS = 6;
export const DEFAULT_ORCHESTRA_BPM = 96;

export interface OrchestraStepEvent {
  step: number;
  pitchNorm: number;
  velocity: number;
}

export interface OrchestraLayer {
  id: string;
  soundId: string;
  muted: boolean;
  solo: boolean;
  volume: number;
  soundMode: OrchestraSoundMode | "inherit";
  events: OrchestraStepEvent[];
}

export interface OrchestraCompositionV1 {
  schemaVersion: 1;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  bpm: number;
  bars: number;
  stepsPerBar: number;
  world: WorldEnvironment;
  soundMode: OrchestraSoundMode;
  layers: OrchestraLayer[];
}

export interface OrchestraCompositionSummary {
  id: string;
  name: string;
  world: WorldEnvironment;
  bpm: number;
  layerCount: number;
  updatedAt: number;
}

export function createOrchestraId(prefix = "orch"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createOrchestraLayer(
  soundId: string,
  events: OrchestraStepEvent[] = [],
  id = createOrchestraId("layer"),
): OrchestraLayer {
  return {
    id,
    soundId,
    muted: false,
    solo: false,
    volume: 0.85,
    soundMode: "inherit",
    events: events.map((e) => ({ ...e })),
  };
}

export function createDefaultOrchestraComposition(
  world: WorldEnvironment = "pond",
  nowMs = Date.now(),
): OrchestraCompositionV1 {
  const sounds = getOrchestraSoundsForWorld(world);
  const s0 = sounds[0];
  const s1 = sounds[1];
  const s2 = sounds[2];

  const layers: OrchestraLayer[] = [];
  if (s0) {
    layers.push(
      createOrchestraLayer(s0.id, [
        { step: 0, pitchNorm: s0.defaultPitchNorm, velocity: 0.85 },
        { step: 8, pitchNorm: s0.defaultPitchNorm, velocity: 0.85 },
      ]),
    );
  }
  if (s1) {
    layers.push(
      createOrchestraLayer(s1.id, [
        { step: 4, pitchNorm: s1.defaultPitchNorm, velocity: 0.8 },
        { step: 12, pitchNorm: s1.defaultPitchNorm, velocity: 0.8 },
      ]),
    );
  }
  if (s2) {
    layers.push(
      createOrchestraLayer(s2.id, [
        { step: 2, pitchNorm: s2.defaultPitchNorm, velocity: 0.72 },
        { step: 10, pitchNorm: s2.defaultPitchNorm, velocity: 0.72 },
      ]),
    );
  }

  return {
    schemaVersion: ORCHESTRA_SCHEMA_VERSION,
    id: createOrchestraId("orch"),
    name: `My ${world.charAt(0).toUpperCase() + world.slice(1)} Orchestra`,
    createdAt: nowMs,
    updatedAt: nowMs,
    bpm: DEFAULT_ORCHESTRA_BPM,
    bars: 1,
    stepsPerBar: ORCHESTRA_STEPS_PER_BAR,
    world,
    soundMode: "natural",
    layers,
  };
}

export function hasStepEvent(layer: OrchestraLayer, step: number): boolean {
  return layer.events.some((e) => e.step === step);
}

export function toggleLayerStep(
  comp: OrchestraCompositionV1,
  layerId: string,
  step: number,
  nowMs = Date.now(),
): OrchestraCompositionV1 {
  const totalSteps = comp.bars * comp.stepsPerBar;
  if (step < 0 || step >= totalSteps) return comp;

  const layers = comp.layers.map((layer) => {
    if (layer.id !== layerId) return layer;
    const exists = layer.events.some((e) => e.step === step);
    const sound = getOrchestraSound(layer.soundId);
    const nextEvents = exists
      ? layer.events.filter((e) => e.step !== step)
      : [
          ...layer.events,
          {
            step,
            pitchNorm: sound?.defaultPitchNorm ?? 0.5,
            velocity: 0.85,
          },
        ].sort((a, b) => a.step - b.step);
    return { ...layer, events: nextEvents };
  });

  return { ...comp, layers, updatedAt: nowMs };
}

export function addLayerToComposition(
  comp: OrchestraCompositionV1,
  soundId: string,
  nowMs = Date.now(),
): OrchestraCompositionV1 {
  if (comp.layers.length >= MAX_ORCHESTRA_LAYERS) return comp;
  if (!getOrchestraSound(soundId)) return comp;
  const layer = createOrchestraLayer(soundId, []);
  return { ...comp, layers: [...comp.layers, layer], updatedAt: nowMs };
}

export function removeLayerFromComposition(
  comp: OrchestraCompositionV1,
  layerId: string,
  nowMs = Date.now(),
): OrchestraCompositionV1 {
  const layers = comp.layers.filter((l) => l.id !== layerId);
  return { ...comp, layers, updatedAt: nowMs };
}

export function setLayerMute(
  comp: OrchestraCompositionV1,
  layerId: string,
  muted: boolean,
  nowMs = Date.now(),
): OrchestraCompositionV1 {
  const layers = comp.layers.map((l) => (l.id === layerId ? { ...l, muted } : l));
  return { ...comp, layers, updatedAt: nowMs };
}

export function setLayerSolo(
  comp: OrchestraCompositionV1,
  layerId: string,
  solo: boolean,
  nowMs = Date.now(),
): OrchestraCompositionV1 {
  const layers = comp.layers.map((l) => (l.id === layerId ? { ...l, solo } : l));
  return { ...comp, layers, updatedAt: nowMs };
}

export interface AudibleOrchestraEvent {
  layer: OrchestraLayer;
  event: OrchestraStepEvent;
  effectiveMode: OrchestraSoundMode;
}

export function getAudibleEventsForStep(
  comp: OrchestraCompositionV1,
  stepIndex: number,
): AudibleOrchestraEvent[] {
  const anySolo = comp.layers.some((l) => l.solo);
  const out: AudibleOrchestraEvent[] = [];

  for (const layer of comp.layers) {
    if (layer.muted) continue;
    if (anySolo && !layer.solo) continue;
    for (const ev of layer.events) {
      if (ev.step === stepIndex) {
        const effectiveMode = layer.soundMode === "inherit" ? comp.soundMode : layer.soundMode;
        out.push({ layer, event: ev, effectiveMode });
      }
    }
  }
  return out;
}

function isWorld(v: unknown): v is WorldEnvironment {
  return v === "pond" || v === "sky" || v === "underwater";
}

export function validateAndMigrateOrchestraComposition(raw: unknown): OrchestraCompositionV1 | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.schemaVersion !== 1) return null;
  if (typeof o.id !== "string" || !o.id) return null;
  if (typeof o.name !== "string" || !o.name.trim()) return null;
  if (!isWorld(o.world)) return null;
  if (!Array.isArray(o.layers)) return null;

  const bars = typeof o.bars === "number" && o.bars >= 1 && o.bars <= 4 ? Math.floor(o.bars) : 1;
  const stepsPerBar =
    typeof o.stepsPerBar === "number" && o.stepsPerBar === 16 ? 16 : ORCHESTRA_STEPS_PER_BAR;
  const maxStep = bars * stepsPerBar;
  const soundMode: OrchestraSoundMode = o.soundMode === "musical" ? "musical" : "natural";

  const layers: OrchestraLayer[] = [];
  for (const rawLayer of o.layers.slice(0, MAX_ORCHESTRA_LAYERS)) {
    if (!rawLayer || typeof rawLayer !== "object") continue;
    const rl = rawLayer as Record<string, unknown>;
    if (typeof rl.id !== "string" || typeof rl.soundId !== "string") continue;
    if (!getOrchestraSound(rl.soundId)) continue;

    const events: OrchestraStepEvent[] = [];
    if (Array.isArray(rl.events)) {
      for (const re of rl.events) {
        if (!re || typeof re !== "object") continue;
        const ev = re as Record<string, unknown>;
        if (typeof ev.step !== "number" || ev.step < 0 || ev.step >= maxStep) continue;
        events.push({
          step: Math.floor(ev.step),
          pitchNorm:
            typeof ev.pitchNorm === "number"
              ? Math.max(0, Math.min(1, ev.pitchNorm))
              : 0.5,
          velocity:
            typeof ev.velocity === "number"
              ? Math.max(0.1, Math.min(1, ev.velocity))
              : 0.85,
        });
      }
    }

    layers.push({
      id: rl.id,
      soundId: rl.soundId,
      muted: Boolean(rl.muted),
      solo: Boolean(rl.solo),
      volume: typeof rl.volume === "number" ? Math.max(0, Math.min(1, rl.volume)) : 0.85,
      soundMode:
        rl.soundMode === "natural" || rl.soundMode === "musical" ? rl.soundMode : "inherit",
      events,
    });
  }

  const now = Date.now();
  return {
    schemaVersion: 1,
    id: o.id,
    name: o.name.trim().slice(0, 60),
    createdAt: typeof o.createdAt === "number" ? o.createdAt : now,
    updatedAt: typeof o.updatedAt === "number" ? o.updatedAt : now,
    bpm: clampBpm(typeof o.bpm === "number" ? o.bpm : DEFAULT_ORCHESTRA_BPM),
    bars,
    stepsPerBar,
    world: o.world,
    soundMode,
    layers,
  };
}

export function cloneOrchestraCompositionForDuplicate(
  comp: OrchestraCompositionV1,
  nowMs = Date.now(),
): OrchestraCompositionV1 {
  return {
    ...comp,
    id: createOrchestraId("orch"),
    name: `${comp.name} (Copy)`.slice(0, 60),
    createdAt: nowMs,
    updatedAt: nowMs,
    layers: comp.layers.map((l) => ({
      ...l,
      id: createOrchestraId("layer"),
      events: l.events.map((e) => ({ ...e })),
    })),
  };
}

export function summarizeOrchestraComposition(
  comp: OrchestraCompositionV1,
): OrchestraCompositionSummary {
  return {
    id: comp.id,
    name: comp.name,
    world: comp.world,
    bpm: comp.bpm,
    layerCount: comp.layers.length,
    updatedAt: comp.updatedAt,
  };
}
