// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createAutosaveController } from "../src/logic/autosave.js";

describe("Phase 3.1 — Persistence & dirty-tracking regression", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("marks Studio dirty when HUD scale changes, but not on Play/Stop alone", async () => {
    document.body.innerHTML = `
      <canvas id="canvas" width="400" height="400"></canvas>
      <div id="hud">
        <div id="group-scale">
          <button type="button" data-scale="major_pentatonic">Major Pentatonic</button>
          <button type="button" data-scale="hirajoshi">Hirajoshi</button>
        </div>
      </div>
    `;
    const canvas = document.getElementById("canvas") as HTMLCanvasElement;
    const audio = await import("../src/audio.js");
    const { initStudio } = await import("../src/studio.js");

    const ctrl = initStudio(canvas);
    const statusEl = document.getElementById("studio-save-status")!;
    expect(statusEl.textContent).toBe("Saved");

    // Transient play/stop must NOT mark dirty
    ctrl.getSequencer().play();
    ctrl.getSequencer().stop();
    expect(statusEl.textContent).toBe("Saved");

    // Simulate HUD scale change: audio.setScale + click on #group-scale button
    audio.setScale("hirajoshi");
    const hiraBtn = document.querySelector<HTMLButtonElement>('[data-scale="hirajoshi"]')!;
    hiraBtn.click();
    await Promise.resolve();
    expect(statusEl.textContent).toBe("Unsaved");

    ctrl.dispose();
  });

  it("recovers from a failed save on a subsequent successful save without losing state", async () => {
    let shouldFail = true;
    let currentData = { id: "c1", notes: 1 };
    const saved: Array<{ id: string; notes: number }> = [];

    const autosave = createAutosaveController({
      debounceMs: 200,
      getSnapshot: () => ({ ...currentData }),
      saveFn: async (snap) => {
        if (shouldFail) throw new Error("Simulated write failure");
        saved.push(snap);
      },
    });

    currentData = { id: "c1", notes: 2 };
    autosave.markDirty();
    await autosave.flushNow();

    expect(autosave.getStatus()).toBe("error");
    expect(autosave.getLastError()).toBe("Simulated write failure");
    expect(autosave.hasUnsavedChanges()).toBe(true);
    expect(saved.length).toBe(0);

    // Retry succeeds and clears error state
    shouldFail = false;
    await autosave.flushNow();
    expect(autosave.getStatus()).toBe("saved");
    expect(autosave.getLastError()).toBeNull();
    expect(autosave.hasUnsavedChanges()).toBe(false);
    expect(saved).toEqual([{ id: "c1", notes: 2 }]);
    autosave.dispose();
  });
});
