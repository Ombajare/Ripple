/**
 * logic/composition.ts — Versioned composition schema, validation, and migration
 * for Ripple Studio's local Composition Library.
 *
 * Pure and UI/Audio-independent: never stores AudioContext, DOM, or transient playback state.
 */

import { DEFAULT_SCALE_ID, SCALES } from "../scales.js";
import { STUDIO_VOICES, createDefaultStudioTracks, type SequencerNote, type SequencerTrack } from "./sequencerModel.js";
import type { StudioVoiceId } from "./recorder.js";
import {
  DEFAULT_STUDIO_THEME_ID,
  getStudioTheme,
  isStudioThemeId,
  type StudioThemeId,
} from "./studioThemes.js";
import {
  clampBpm,
  DEFAULT_STUDIO_BPM,
  normalizeLoopBars,
  STEPS_PER_BAR,
  totalStepsForBars,
  type LoopBars,
} from "./transport.js";

export const COMPOSITION_SCHEMA_VERSION = 1;

export interface CompositionVisualTheme {
  themeId?: StudioThemeId;
  pondColor: readonly [number, number, number];
}

export interface CompositionV1 {
  schemaVersion: 1;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  bpm: number;
  scaleId: string;
  bars: LoopBars;
  stepsPerBar: number;
  tracks: SequencerTrack[];
  visualTheme: CompositionVisualTheme;
}

export interface CompositionSummary {
  id: string;
  name: string;
  updatedAt: number;
  bpm: number;
  bars: LoopBars;
  scaleId: string;
  trackCount: number;
  noteCount: number;
}

export type LibrarySortOrder = "recent" | "alpha";

export function generateCompositionId(now = Date.now()): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `comp_${now}_${rand}`;
}

export function createNewComposition(options?: {
  id?: string;
  name?: string;
  bpm?: number;
  scaleId?: string;
  bars?: LoopBars;
  tracks?: SequencerTrack[];
  pondColor?: readonly [number, number, number];
  themeId?: StudioThemeId;
  now?: number;
}): CompositionV1 {
  const now = options?.now ?? Date.now();
  const scaleId =
    options?.scaleId && SCALES.some((s) => s.id === options.scaleId)
      ? options.scaleId
      : DEFAULT_SCALE_ID;
  const themeId = isStudioThemeId(options?.themeId) ? options.themeId : DEFAULT_STUDIO_THEME_ID;
  const pond = options?.pondColor ?? getStudioTheme(themeId).pondRgb;

  return {
    schemaVersion: 1,
    id: options?.id ?? generateCompositionId(now),
    name: sanitizeName(options?.name ?? "Untitled Pond"),
    createdAt: now,
    updatedAt: now,
    bpm: clampBpm(options?.bpm ?? DEFAULT_STUDIO_BPM),
    scaleId,
    bars: normalizeLoopBars(options?.bars ?? 2),
    stepsPerBar: STEPS_PER_BAR,
    tracks: options?.tracks ? cloneTracks(options.tracks) : createDefaultStudioTracks(),
    visualTheme: {
      themeId,
      pondColor: [clampByte(pond[0]), clampByte(pond[1]), clampByte(pond[2])],
    },
  };
}

export function cloneCompositionForDuplicate(
  source: CompositionV1,
  newId?: string,
  now = Date.now(),
): CompositionV1 {
  const baseName = source.name.replace(/\s*\(Copy(?:\s+\d+)?\)$/, "");
  return {
    schemaVersion: 1,
    id: newId ?? generateCompositionId(now),
    name: sanitizeName(`${baseName} (Copy)`),
    createdAt: now,
    updatedAt: now,
    bpm: source.bpm,
    scaleId: source.scaleId,
    bars: source.bars,
    stepsPerBar: source.stepsPerBar,
    tracks: cloneTracks(source.tracks),
    visualTheme: {
      themeId: source.visualTheme.themeId ?? DEFAULT_STUDIO_THEME_ID,
      pondColor: [...source.visualTheme.pondColor] as [number, number, number],
    },
  };
}

export function summarizeComposition(comp: CompositionV1): CompositionSummary {
  let noteCount = 0;
  for (const t of comp.tracks) {
    noteCount += t.notes.length;
  }
  return {
    id: comp.id,
    name: comp.name,
    updatedAt: comp.updatedAt,
    bpm: comp.bpm,
    bars: comp.bars,
    scaleId: comp.scaleId,
    trackCount: comp.tracks.length,
    noteCount,
  };
}

export function filterAndSortSummaries(
  summaries: readonly CompositionSummary[],
  query: string,
  sortBy: LibrarySortOrder,
): CompositionSummary[] {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? summaries.filter((s) => s.name.toLowerCase().includes(q))
    : summaries.slice();

  if (sortBy === "alpha") {
    return filtered.sort((a, b) => a.name.localeCompare(b.name));
  }
  return filtered.sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * Validates and migrates raw persisted composition records to CompositionV1.
 * Returns `null` if the record is fatally corrupted or has an unsupported future schemaVersion.
 */
export function validateAndMigrateComposition(raw: unknown): CompositionV1 | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  if (typeof obj.id !== "string" || obj.id.trim().length === 0) return null;

  const version = obj.schemaVersion;
  if (version !== undefined && version !== 0 && version !== 1) {
    // Reject unknown/future incompatible schemas rather than corrupting data
    return null;
  }

  const now = Date.now();
  const createdAt =
    typeof obj.createdAt === "number" && Number.isFinite(obj.createdAt) && obj.createdAt > 0
      ? obj.createdAt
      : now;
  const updatedAt =
    typeof obj.updatedAt === "number" && Number.isFinite(obj.updatedAt) && obj.updatedAt >= createdAt
      ? obj.updatedAt
      : createdAt;

  const name = sanitizeName(typeof obj.name === "string" ? obj.name : "Untitled Pond");
  const bpm = clampBpm(typeof obj.bpm === "number" ? obj.bpm : DEFAULT_STUDIO_BPM);
  const bars = normalizeLoopBars(typeof obj.bars === "number" ? obj.bars : 2);
  const scaleId =
    typeof obj.scaleId === "string" && SCALES.some((s) => s.id === obj.scaleId)
      ? obj.scaleId
      : DEFAULT_SCALE_ID;
  const totalSteps = totalStepsForBars(bars, STEPS_PER_BAR);

  // Migrate/sanitize tracks
  const tracks: SequencerTrack[] = Array.isArray(obj.tracks)
    ? sanitizeTracks(obj.tracks, totalSteps)
    : createDefaultStudioTracks();

  const rawTheme =
    obj.visualTheme && typeof obj.visualTheme === "object"
      ? (obj.visualTheme as Record<string, unknown>)
      : null;
  const themeId = isStudioThemeId(rawTheme?.themeId)
    ? rawTheme.themeId
    : DEFAULT_STUDIO_THEME_ID;
  const rawPond = Array.isArray(rawTheme?.pondColor)
    ? rawTheme.pondColor
    : getStudioTheme(themeId).pondRgb;
  const pondColor: readonly [number, number, number] = [
    clampByte(Number(rawPond[0] ?? 0)),
    clampByte(Number(rawPond[1] ?? 0)),
    clampByte(Number(rawPond[2] ?? 0)),
  ];

  return {
    schemaVersion: 1,
    id: obj.id.trim(),
    name,
    createdAt,
    updatedAt,
    bpm,
    scaleId,
    bars,
    stepsPerBar: STEPS_PER_BAR,
    tracks: tracks.length > 0 ? tracks : createDefaultStudioTracks(),
    visualTheme: { themeId, pondColor },
  };
}

function sanitizeTracks(rawTracks: unknown[], totalSteps: number): SequencerTrack[] {
  const out: SequencerTrack[] = [];
  for (let i = 0; i < rawTracks.length; i++) {
    const rt = rawTracks[i];
    if (!rt || typeof rt !== "object") continue;
    const t = rt as Record<string, unknown>;
    const instrumentId = STUDIO_VOICES.includes(t.instrumentId as StudioVoiceId)
      ? (t.instrumentId as StudioVoiceId)
      : "pond_synth";
    const id =
      typeof t.id === "string" && t.id.trim().length > 0 ? t.id.trim() : `track-${instrumentId}-${i}`;
    const name = typeof t.name === "string" && t.name.trim().length > 0 ? t.name.trim() : instrumentId;
    const muted = typeof t.muted === "boolean" ? t.muted : false;
    const solo = typeof t.solo === "boolean" ? t.solo : false;
    const gain =
      typeof t.gain === "number" && Number.isFinite(t.gain) ? Math.max(0, Math.min(1, t.gain)) : 1;

    const notes: SequencerNote[] = [];
    if (Array.isArray(t.notes)) {
      for (let j = 0; j < t.notes.length; j++) {
        const rn = t.notes[j];
        if (!rn || typeof rn !== "object") continue;
        const n = rn as Record<string, unknown>;
        const stepIndex =
          typeof n.stepIndex === "number" && Number.isFinite(n.stepIndex)
            ? Math.max(0, Math.min(totalSteps - 1, Math.floor(n.stepIndex)))
            : 0;
        notes.push({
          id: typeof n.id === "string" && n.id.length > 0 ? n.id : `n_${i}_${j}`,
          stepIndex,
          xNorm: clamp01(n.xNorm, 0.5),
          yNorm: clamp01(n.yNorm, 0.5),
          velocity: Math.max(0.05, clamp01(n.velocity, 0.75)),
          gateSteps:
            typeof n.gateSteps === "number" && Number.isFinite(n.gateSteps)
              ? Math.max(1, Math.min(totalSteps, Math.floor(n.gateSteps)))
              : 1,
        });
      }
    }

    out.push({ id, name, instrumentId, muted, solo, gain, notes });
  }
  return out;
}

export function cloneTracks(tracks: readonly SequencerTrack[]): SequencerTrack[] {
  return tracks.map((t) => ({
    ...t,
    notes: t.notes.map((n) => ({ ...n })),
  }));
}

function sanitizeName(name: string): string {
  const trimmed = name.trim().slice(0, 64);
  return trimmed.length > 0 ? trimmed : "Untitled Pond";
}

function clamp01(v: unknown, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.max(0, Math.min(1, v));
}

function clampByte(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(255, Math.round(v)));
}
