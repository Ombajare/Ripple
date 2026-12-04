import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  cloneCompositionForDuplicate,
  createNewComposition,
  validateAndMigrateComposition,
} from "../src/logic/composition.js";
import { createAutosaveController } from "../src/logic/autosave.js";

describe("Phase 3 — Composition schema, validation & migration", () => {
  it("creates valid compositions and deep-clones duplicates", () => {
    const comp = createNewComposition({ name: "Evening Pond", bpm: 110, bars: 4, scaleId: "hirajoshi" });
    expect(comp.schemaVersion).toBe(1);
    expect(comp.bpm).toBe(110);
    expect(comp.bars).toBe(4);
    expect(comp.scaleId).toBe("hirajoshi");

    comp.tracks[0]!.notes.push({
      id: "n1",
      stepIndex: 3,
      xNorm: 0.5,
      yNorm: 0.4,
      velocity: 0.8,
      gateSteps: 1,
    });

    const dup = cloneCompositionForDuplicate(comp, "comp_dup", comp.updatedAt + 1000);
    expect(dup.id).toBe("comp_dup");
    expect(dup.name).toBe("Evening Pond (Copy)");
    expect(dup.tracks[0]!.notes.length).toBe(1);

    // Mutating duplicate must not mutate original
    dup.tracks[0]!.notes[0]!.stepIndex = 10;
    expect(comp.tracks[0]!.notes[0]!.stepIndex).toBe(3);
  });

  it("migrates v0/legacy records and safely rejects corrupted or future-version records", () => {
    expect(validateAndMigrateComposition(null)).toBeNull();
    expect(validateAndMigrateComposition({ name: "missing id" })).toBeNull();
    expect(validateAndMigrateComposition({ id: "c1", schemaVersion: 99 })).toBeNull();

    const legacy = {
      id: "legacy_1",
      schemaVersion: 0,
      name: "  Old Beat  ",
      bpm: 999, // out of range -> clamped to 160
      bars: 3,  // unsupported -> normalized to 2
      scaleId: "unknown_scale",
      tracks: [
        {
          id: "t1",
          instrumentId: "marimba",
          notes: [{ stepIndex: 99, xNorm: -2, yNorm: 2, velocity: 0, gateSteps: 0 }],
        },
      ],
    };

    const migrated = validateAndMigrateComposition(legacy);
    expect(migrated).not.toBeNull();
    expect(migrated!.schemaVersion).toBe(1);
    expect(migrated!.name).toBe("Old Beat");
    expect(migrated!.bpm).toBe(160);
    expect(migrated!.bars).toBe(2);
    expect(migrated!.scaleId).toBe("major_pentatonic");
    const note = migrated!.tracks[0]!.notes[0]!;
    expect(note.stepIndex).toBe(31);
    expect(note.xNorm).toBe(0);
    expect(note.yNorm).toBe(1);
    expect(note.velocity).toBe(0.05);
    expect(note.gateSteps).toBe(1);
  });
});

describe("Phase 3 — Autosave debounce, concurrency & error recovery", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces rapid edits into a single save", async () => {
    let val = 0;
    const saveFn = vi.fn(async () => {});
    const ctrl = createAutosaveController({
      debounceMs: 500,
      getSnapshot: () => val,
      saveFn,
    });

    val = 1;
    ctrl.markDirty();
    vi.advanceTimersByTime(300);
    val = 2;
    ctrl.markDirty();
    vi.advanceTimersByTime(300);
    expect(saveFn).not.toHaveBeenCalled();

    vi.advanceTimersByTime(250);
    await Promise.resolve();
    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(saveFn).toHaveBeenCalledWith(2);
    ctrl.dispose();
  });

  it("protects against concurrent in-flight saves overwriting newer edits", async () => {
    let version = 1;
    let resolveFirst!: () => void;
    const savedSnapshots: number[] = [];

    const saveFn = vi.fn(
      (snap: number) =>
        new Promise<void>((resolve) => {
          savedSnapshots.push(snap);
          if (savedSnapshots.length === 1) {
            resolveFirst = resolve;
          } else {
            resolve();
          }
        }),
    );

    const ctrl = createAutosaveController({
      debounceMs: 100,
      getSnapshot: () => version,
      saveFn,
    });

    ctrl.markDirty();
    const firstFlush = ctrl.flushNow();
    expect(ctrl.getStatus()).toBe("saving");

    // User makes another edit while first save is still in flight
    version = 2;
    ctrl.markDirty();
    resolveFirst();
    await firstFlush;

    // Must remain dirty (not falsely marked saved) and save v2 on next flush/debounce
    expect(ctrl.hasUnsavedChanges()).toBe(true);
    await ctrl.flushNow();
    expect(savedSnapshots).toEqual([1, 2]);
    expect(ctrl.getStatus()).toBe("saved");
    ctrl.dispose();
  });

  it("reports failed saves without discarding unsaved state", async () => {
    const ctrl = createAutosaveController({
      debounceMs: 100,
      getSnapshot: () => ({ id: "c1" }),
      saveFn: async () => {
        throw new Error("QuotaExceeded");
      },
    });

    ctrl.markDirty();
    await ctrl.flushNow();
    expect(ctrl.getStatus()).toBe("error");
    expect(ctrl.getLastError()).toBe("QuotaExceeded");
    expect(ctrl.hasUnsavedChanges()).toBe(true);
    ctrl.dispose();
  });
});
