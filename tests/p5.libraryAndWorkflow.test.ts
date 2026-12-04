// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from "vitest";
import {
  addNoteToTrack,
  createTrack,
  duplicateTrack,
  removeTrack,
  renameTrack,
  setTrackGain,
  setTrackInstrument,
} from "../src/logic/sequencerModel.js";
import {
  createNewComposition,
  filterAndSortSummaries,
  summarizeComposition,
} from "../src/logic/composition.js";
import {
  instantiateStarterTemplate,
  STARTER_TEMPLATES,
} from "../src/logic/starterTemplates.js";
import { initStudio } from "../src/studio.js";

describe("Phase 5 — Track editing, library search/sort & starter templates", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("renames, changes instrument, adjusts gain, duplicates, and safely removes tracks", () => {
    const t1 = createTrack("t1", "marimba", "marimba");
    addNoteToTrack(t1, { stepIndex: 0, xNorm: 0.4, yNorm: 0.5, velocity: 0.8, gateSteps: 1 });
    const tracks = [t1];

    setTrackInstrument(t1, "glockenspiel");
    expect(t1.instrumentId).toBe("glockenspiel");
    expect(t1.name).toBe("glockenspiel");

    renameTrack(t1, "Sparkle Bells");
    expect(t1.name).toBe("Sparkle Bells");

    expect(setTrackGain(t1, 1.5)).toBe(1);
    expect(setTrackGain(t1, -0.2)).toBe(0);
    expect(setTrackGain(t1, 0.65)).toBe(0.65);

    const copy = duplicateTrack(tracks, "t1");
    expect(copy).not.toBeNull();
    expect(tracks.length).toBe(2);
    expect(copy!.name).toBe("Sparkle Bells (Copy)");
    expect(copy!.notes.length).toBe(1);
    expect(copy!.notes[0]!.id).not.toBe(t1.notes[0]!.id);

    expect(removeTrack(tracks, copy!.id)).toBe(true);
    expect(tracks.length).toBe(1);
    // Cannot remove the last remaining track
    expect(removeTrack(tracks, "t1")).toBe(false);
    expect(tracks.length).toBe(1);
  });

  it("filters by name and sorts by recently modified or alphabetically with trackCount", () => {
    const c1 = createNewComposition({ id: "1", name: "Zebra Pond", now: 1000 });
    const c2 = createNewComposition({ id: "2", name: "Amber Wave", now: 3000 });
    const c3 = createNewComposition({ id: "3", name: "Blue Tide", now: 2000 });
    const summaries = [c1, c2, c3].map(summarizeComposition);
    expect(summaries[0]!.trackCount).toBe(c1.tracks.length);

    expect(filterAndSortSummaries(summaries, "", "recent").map((s) => s.id)).toEqual(["2", "3", "1"]);
    expect(filterAndSortSummaries(summaries, "", "alpha").map((s) => s.id)).toEqual(["2", "3", "1"]);
    expect(filterAndSortSummaries(summaries, "pond", "recent").map((s) => s.id)).toEqual(["1"]);
  });

  it("provides 4 starter templates and instantiates editable copies without mutating originals", () => {
    expect(STARTER_TEMPLATES.map((t) => t.name)).toEqual([
      "Ambient Ocean",
      "Cosmic Pulse",
      "Calm Rain",
      "Retro Arcade",
    ]);

    const tpl = STARTER_TEMPLATES[0]!;
    const originalNoteCount = tpl.tracks[0]!.notes.length;
    const copy = instantiateStarterTemplate(tpl.id, 5000);
    expect(copy).not.toBeNull();
    expect(copy!.name).toBe("Ambient Ocean");
    expect(copy!.id).not.toBe(tpl.id);

    copy!.tracks[0]!.notes.push({
      id: "extra",
      stepIndex: 15,
      xNorm: 0.9,
      yNorm: 0.2,
      velocity: 0.8,
      gateSteps: 1,
    });
    expect(tpl.tracks[0]!.notes.length).toBe(originalNoteCount);
  });

  it("renders track controls, note inspector, and library search/starters in Studio", () => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 400;
    document.body.appendChild(canvas);

    const ctrl = initStudio(canvas);
    const bar = document.getElementById("studio-bar")!;
    expect(bar.querySelector('[aria-label="Active track"]')).not.toBeNull();
    expect(bar.querySelector('[aria-label="Track volume"]')).not.toBeNull();
    expect(bar.querySelector('[aria-label="Search compositions"]')).not.toBeNull();
    expect(bar.querySelector('[aria-label="Sort compositions"]')).not.toBeNull();

    // Clicking an empty step adds a note and opens the Note Inspector
    const step1 = bar.querySelector<HTMLButtonElement>('[aria-label="Bar 1 Step 1"]')!;
    step1.click();
    expect(bar.querySelector('[aria-label="Note pitch"]')).not.toBeNull();

    ctrl.dispose();
  });
});
