// @vitest-environment happy-dom
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  addNoteToTrack,
  createDefaultStudioTracks,
  deleteNoteFromTrack,
  editNoteInTrack,
  getAudibleNotesForStep,
  isTrackAudible,
  STUDIO_VOICES,
} from "../src/logic/sequencerModel.js";

describe("Phase 2 — Multi-track sequencer model", () => {
  it("supports all 7 Studio voices and add/edit/delete note operations", () => {
    expect(STUDIO_VOICES.length).toBe(7);
    const tracks = createDefaultStudioTracks();
    const t0 = tracks[0]!;
    const note = addNoteToTrack(t0, {
      stepIndex: 2,
      xNorm: 0.4,
      yNorm: 0.6,
      velocity: 0.8,
      gateSteps: 1,
    });
    expect(t0.notes.length).toBe(1);

    editNoteInTrack(t0, note.id, { stepIndex: 5, xNorm: 0.7, gateSteps: 3 });
    expect(note.stepIndex).toBe(5);
    expect(note.xNorm).toBe(0.7);
    expect(note.gateSteps).toBe(3);

    expect(deleteNoteFromTrack(t0, note.id)).toBe(true);
    expect(t0.notes.length).toBe(0);
  });

  it("resolves mute and solo across tracks accurately", () => {
    const tracks = createDefaultStudioTracks();
    addNoteToTrack(tracks[0]!, { stepIndex: 0, xNorm: 0.2, yNorm: 0.5, velocity: 0.8, gateSteps: 1 });
    addNoteToTrack(tracks[1]!, { stepIndex: 0, xNorm: 0.6, yNorm: 0.5, velocity: 0.8, gateSteps: 1 });

    expect(getAudibleNotesForStep(tracks, 0).length).toBe(2);

    tracks[0]!.muted = true;
    expect(isTrackAudible(tracks[0]!, tracks)).toBe(false);
    expect(getAudibleNotesForStep(tracks, 0).map((x) => x.track.id)).toEqual([tracks[1]!.id]);

    // Soloing track 1 excludes track 0 even if unmuted
    tracks[0]!.muted = false;
    tracks[1]!.solo = true;
    expect(isTrackAudible(tracks[0]!, tracks)).toBe(false);
    expect(isTrackAudible(tracks[1]!, tracks)).toBe(true);
    expect(getAudibleNotesForStep(tracks, 0).map((x) => x.track.id)).toEqual([tracks[1]!.id]);
  });
});

describe("Phase 2 — Studio voice cap, Kids preservation & dynamic loading", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("preserves Kids 10-voice default cap and lets Studio configure its own cap", async () => {
    const inst = await import("../src/instruments.js");
    expect(inst.DEFAULT_KIDS_INSTRUMENT_VOICES).toBe(10);
    expect(inst.getInstrumentMaxVoices()).toBe(10);

    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 400;
    document.body.appendChild(canvas);

    const { initStudio, STUDIO_INSTRUMENT_VOICES_CAP } = await import("../src/studio.js");
    const ctrl = initStudio(canvas);
    expect(inst.getInstrumentMaxVoices()).toBe(STUDIO_INSTRUMENT_VOICES_CAP);
    expect(document.getElementById("studio-bar")).not.toBeNull();

    ctrl.dispose();
    expect(document.getElementById("studio-bar")).toBeNull();
  });

  it("keeps main.ts dynamically importing studio.js without static coupling", () => {
    const mainSrc = fs.readFileSync(path.resolve("src/main.ts"), "utf8");
    expect(mainSrc).not.toMatch(/import\s+(?!type\b).*from\s+["']\.\/studio/);
    expect(mainSrc).toMatch(/import\(["']\.\/studio\.js["']\)/);
  });
});
