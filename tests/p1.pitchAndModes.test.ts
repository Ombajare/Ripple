import { describe, it, expect, afterEach } from "vitest";
import { SCALES } from "../src/scales.js";
import { getScaleMidiNotes, midiToFreq, noteToXNorm, xToFreq } from "../src/logic/pitch.js";
import { getModeProfile, resolveAppMode } from "../src/logic/modeProfile.js";
import { CONFIG } from "../src/config.js";
import { getFrequencyForX, setScale } from "../src/audio.js";

describe("Phase 1A — Pure pitch & scale quantization", () => {
  afterEach(() => {
    setScale("major_pentatonic");
  });

  it("converts MIDI note numbers to frequencies accurately", () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 6);
    expect(midiToFreq(60)).toBeCloseTo(261.625565, 4);
    expect(midiToFreq(57)).toBeCloseTo(220, 6);
  });

  it("expands all four scales and quantizes xNorm cleanly", () => {
    for (const scale of SCALES) {
      const notes = getScaleMidiNotes(scale);
      expect(notes.length).toBe(scale.semitones.length * scale.octaves);
      expect(xToFreq(0, scale)).toBeCloseTo(midiToFreq(notes[0]!), 6);
      expect(xToFreq(1, scale)).toBeCloseTo(midiToFreq(notes[notes.length - 1]!), 6);
      // Clamping & non-finite safety
      expect(xToFreq(-0.5, scale)).toBeCloseTo(midiToFreq(notes[0]!), 6);
      expect(xToFreq(1.5, scale)).toBeCloseTo(midiToFreq(notes[notes.length - 1]!), 6);
      expect(xToFreq(Number.NaN, scale)).toBeCloseTo(midiToFreq(notes[0]!), 6);
    }
  });

  it("round-trips in-scale MIDI notes through noteToXNorm and xToFreq", () => {
    for (const scale of SCALES) {
      const notes = getScaleMidiNotes(scale);
      for (const midi of notes) {
        const x = noteToXNorm(midi, scale);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(1);
        expect(xToFreq(x, scale)).toBeCloseTo(midiToFreq(midi), 6);
      }
    }
  });

  it("keeps audio.getFrequencyForX aligned with xToFreq across scales", () => {
    for (const scale of SCALES) {
      setScale(scale.id);
      expect(getFrequencyForX(0.35)).toBeCloseTo(xToFreq(0.35, scale), 6);
    }
  });
});

describe("Phase 1C — Mode profiles & Kids safety isolation", () => {
  it("resolves kids, pond, and studio modes from query string", () => {
    expect(resolveAppMode("", true)).toBe("kids");
    expect(resolveAppMode("", false)).toBe("pond");
    expect(resolveAppMode("?kids=0", true)).toBe("pond");
    expect(resolveAppMode("?kids=1", false)).toBe("kids");
    expect(resolveAppMode("?studio=1", true)).toBe("studio");
    expect(resolveAppMode("?studio=true", true)).toBe("studio");
  });

  it("preserves Kids ear-safety and toddler-proof input defaults", () => {
    const kids = getModeProfile("kids");
    expect(kids.audio.masterLpHz).toBe(CONFIG.kids.masterLpHz);
    expect(kids.audio.maxStartVolume).toBe(CONFIG.kids.maxStartVolume);
    expect(kids.renderer.fireflyScale).toBe(CONFIG.kids.fireflyScale);
    expect(kids.renderer.idleTimeoutMs).toBe(CONFIG.kids.idleTimeoutMs);
    expect(kids.input.debugGestures).toBe(false);
    expect(kids.input.multiPointerDrag).toBe(true);
    expect(kids.kids.loadKidsModule).toBe(true);
    expect(kids.kids.enforceSafeCeiling).toBe(true);
  });

  it("isolates pond and studio profiles from Kids limits", () => {
    for (const mode of ["pond", "studio"] as const) {
      const profile = getModeProfile(mode);
      expect(profile.audio.masterLpHz).toBe(CONFIG.audio.masterLpFreq);
      expect(profile.audio.maxStartVolume).toBeNull();
      expect(profile.renderer.pondRgb).toEqual([0, 0, 0]);
      expect(profile.renderer.fireflyScale).toBe(1);
      expect(profile.renderer.idleTimeoutMs).toBe(CONFIG.idle.timeoutMs);
      expect(profile.input.debugGestures).toBe(true);
      expect(profile.input.multiPointerDrag).toBe(false);
      expect(profile.kids.loadKidsModule).toBe(false);
      expect(profile.kids.enforceSafeCeiling).toBe(false);
    }
  });
});
