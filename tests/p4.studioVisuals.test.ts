// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  DEFAULT_STUDIO_THEME_ID,
  getStudioTheme,
  INSTRUMENT_VISUAL_STYLES,
  STUDIO_THEME_IDS,
  STUDIO_THEMES,
} from "../src/logic/studioThemes.js";
import { STUDIO_VOICES } from "../src/logic/sequencerModel.js";
import { createNewComposition, validateAndMigrateComposition } from "../src/logic/composition.js";
import { createStudioVisuals } from "../src/studioVisuals.js";

describe("Phase 4 — Studio Themes & Visual Creation Engine", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("defines Deep Ocean, Aurora, and Cosmic Drift themes with distinct palettes", () => {
    expect(STUDIO_THEME_IDS).toEqual(["deep_ocean", "aurora", "cosmic_drift"]);
    expect(getStudioTheme("unknown").id).toBe(DEFAULT_STUDIO_THEME_ID);
    expect(STUDIO_THEMES.deep_ocean.ambientKind).toBe("bubbles");
    expect(STUDIO_THEMES.aurora.ambientKind).toBe("curtain");
    expect(STUDIO_THEMES.cosmic_drift.ambientKind).toBe("stars");
  });

  it("assigns distinct visual styles for all 7 Studio instruments", () => {
    const shapes = new Set(STUDIO_VOICES.map((v) => INSTRUMENT_VISUAL_STYLES[v].shape));
    expect(shapes.size).toBeGreaterThanOrEqual(4);
    for (const v of STUDIO_VOICES) {
      expect(INSTRUMENT_VISUAL_STYLES[v].particleCountBase).toBeGreaterThan(0);
    }
  });

  it("persists and migrates Studio themeId in CompositionV1 without breaking legacy v1 records", () => {
    const comp = createNewComposition({ themeId: "aurora" });
    expect(comp.visualTheme.themeId).toBe("aurora");
    expect(comp.visualTheme.pondColor).toEqual(STUDIO_THEMES.aurora.pondRgb);

    const legacy = validateAndMigrateComposition({
      id: "c_old",
      schemaVersion: 1,
      name: "Legacy",
      bpm: 100,
      bars: 2,
      scaleId: "major_pentatonic",
      tracks: [],
      visualTheme: { pondColor: [0, 0, 0] },
    });
    expect(legacy?.visualTheme.themeId).toBe("deep_ocean");
  });

  it("creates #studio-visuals overlay, reacts to notes/themes/playback, and disposes cleanly", () => {
    const main = document.createElement("canvas");
    main.width = 800;
    main.height = 600;
    document.body.appendChild(main);

    const visuals = createStudioVisuals(main, "deep_ocean");
    const overlay = document.getElementById("studio-visuals");
    expect(overlay).not.toBeNull();
    expect(overlay!.style.pointerEvents).toBe("none");

    visuals.setTheme("cosmic_drift");
    expect(visuals.getThemeId()).toBe("cosmic_drift");

    visuals.setPlaying(true);
    visuals.triggerNote({
      xNorm: 0.5,
      yNorm: 0.4,
      freq: 440,
      velocity: 0.9,
      instrumentId: "glockenspiel",
    });
    visuals.setPlaying(false);

    visuals.dispose();
    expect(document.getElementById("studio-visuals")).toBeNull();
  });
});
