/**
 * logic/sequencerModel.ts — Pure multi-track sequencer data model, note editing,
 * and mute/solo resolution for Ripple Studio.
 */

import type { QuantizedStepEvent, StudioVoiceId } from "./recorder.js";

export const STUDIO_VOICES: readonly StudioVoiceId[] = [
  "pond_synth",
  "xylophone",
  "marimba",
  "glockenspiel",
  "musicbox",
  "drum",
  "kazoo",
];

export interface SequencerNote {
  id: string;
  stepIndex: number;
  xNorm: number;
  yNorm: number;
  velocity: number;
  gateSteps: number;
}

export interface SequencerTrack {
  id: string;
  name: string;
  instrumentId: StudioVoiceId;
  muted: boolean;
  solo: boolean;
  gain: number;
  notes: SequencerNote[];
}

let noteSeq = 0;
function nextNoteId(): string {
  return `n_${++noteSeq}`;
}

let trackSeq = 0;
export function nextTrackId(prefix = "track"): string {
  return `${prefix}_${Date.now().toString(36)}_${++trackSeq}`;
}

export function createTrack(
  id: string,
  instrumentId: StudioVoiceId,
  name?: string,
): SequencerTrack {
  return {
    id,
    name: name ?? instrumentId,
    instrumentId,
    muted: false,
    solo: false,
    gain: 1,
    notes: [],
  };
}

export function createDefaultStudioTracks(): SequencerTrack[] {
  return [
    createTrack("track-synth", "pond_synth", "Pond Synth"),
    createTrack("track-marimba", "marimba", "Marimba"),
    createTrack("track-drum", "drum", "Drum"),
    createTrack("track-glock", "glockenspiel", "Glockenspiel"),
  ];
}

export function addNoteToTrack(
  track: SequencerTrack,
  input: Omit<SequencerNote, "id">,
): SequencerNote {
  const note: SequencerNote = {
    id: nextNoteId(),
    stepIndex: Math.max(0, Math.floor(input.stepIndex)),
    xNorm: Math.max(0, Math.min(1, input.xNorm)),
    yNorm: Math.max(0, Math.min(1, input.yNorm)),
    velocity: Math.max(0.05, Math.min(1, input.velocity)),
    gateSteps: Math.max(1, Math.floor(input.gateSteps)),
  };
  track.notes.push(note);
  return note;
}

export function editNoteInTrack(
  track: SequencerTrack,
  noteId: string,
  patch: Partial<Omit<SequencerNote, "id">>,
): SequencerNote | null {
  const note = track.notes.find((n) => n.id === noteId);
  if (!note) return null;
  if (patch.stepIndex !== undefined) note.stepIndex = Math.max(0, Math.floor(patch.stepIndex));
  if (patch.xNorm !== undefined) note.xNorm = Math.max(0, Math.min(1, patch.xNorm));
  if (patch.yNorm !== undefined) note.yNorm = Math.max(0, Math.min(1, patch.yNorm));
  if (patch.velocity !== undefined) note.velocity = Math.max(0.05, Math.min(1, patch.velocity));
  if (patch.gateSteps !== undefined) note.gateSteps = Math.max(1, Math.floor(patch.gateSteps));
  return note;
}

export function deleteNoteFromTrack(track: SequencerTrack, noteId: string): boolean {
  const idx = track.notes.findIndex((n) => n.id === noteId);
  if (idx === -1) return false;
  track.notes.splice(idx, 1);
  return true;
}

export function renameTrack(track: SequencerTrack, nextName: string): void {
  const trimmed = nextName.trim().slice(0, 32);
  if (trimmed.length > 0) track.name = trimmed;
}

export function setTrackInstrument(track: SequencerTrack, instrumentId: StudioVoiceId): void {
  const prevDefault = track.instrumentId;
  track.instrumentId = instrumentId;
  if (track.name === prevDefault) {
    track.name = instrumentId;
  }
}

export function setTrackGain(track: SequencerTrack, gain: number): number {
  const clamped = Number.isFinite(gain) ? Math.max(0, Math.min(1, gain)) : 1;
  track.gain = clamped;
  return clamped;
}

export function duplicateTrack(
  tracks: SequencerTrack[],
  trackId: string,
): SequencerTrack | null {
  const idx = tracks.findIndex((t) => t.id === trackId);
  if (idx === -1) return null;
  const src = tracks[idx]!;
  const baseName = src.name.replace(/\s*\(Copy\)$/, "");
  const copy: SequencerTrack = {
    id: nextTrackId("track"),
    name: `${baseName} (Copy)`.slice(0, 32),
    instrumentId: src.instrumentId,
    muted: src.muted,
    solo: false,
    gain: src.gain,
    notes: src.notes.map((n) => ({ ...n, id: nextNoteId() })),
  };
  tracks.splice(idx + 1, 0, copy);
  return copy;
}

export function removeTrack(tracks: SequencerTrack[], trackId: string): boolean {
  if (tracks.length <= 1) return false;
  const idx = tracks.findIndex((t) => t.id === trackId);
  if (idx === -1) return false;
  tracks.splice(idx, 1);
  return true;
}

export function isTrackAudible(
  track: SequencerTrack,
  allTracks: readonly SequencerTrack[],
): boolean {
  const anySolo = allTracks.some((t) => t.solo);
  if (anySolo) return track.solo && !track.muted;
  return !track.muted;
}

export function getAudibleNotesForStep(
  tracks: readonly SequencerTrack[],
  stepIndex: number,
): Array<{ track: SequencerTrack; note: SequencerNote }> {
  const out: Array<{ track: SequencerTrack; note: SequencerNote }> = [];
  for (const track of tracks) {
    if (!isTrackAudible(track, tracks)) continue;
    for (const note of track.notes) {
      if (note.stepIndex === stepIndex) {
        out.push({ track, note });
      }
    }
  }
  return out;
}

export function applyQuantizedEventsToTracks(
  tracks: SequencerTrack[],
  events: readonly QuantizedStepEvent[],
): number {
  let added = 0;
  for (const ev of events) {
    let track = tracks.find((t) => t.instrumentId === ev.instrumentId);
    if (!track) {
      track = createTrack(`track-${ev.instrumentId}`, ev.instrumentId);
      tracks.push(track);
    }
    addNoteToTrack(track, {
      stepIndex: ev.stepIndex,
      xNorm: ev.xNorm,
      yNorm: ev.yNorm,
      velocity: ev.velocity,
      gateSteps: ev.gateSteps,
    });
    added++;
  }
  return added;
}
