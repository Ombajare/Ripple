// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  ORCHESTRA_SOUND_CATALOG,
  getOrchestraSound,
  getOrchestraSoundsForWorld,
  resolvePlaybackMode,
} from "../src/logic/soundCatalog.js";
import {
  addLayerToComposition,
  createDefaultOrchestraComposition,
  getAudibleEventsForStep,
  removeLayerFromComposition,
  setLayerMute,
  setLayerSolo,
  toggleLayerStep,
  validateAndMigrateOrchestraComposition,
} from "../src/logic/orchestraModel.js";
import { createOrchestraAudioEngine } from "../src/orchestraAudio.js";
import { createOrchestraStore } from "../src/orchestraStore.js";
import { createCompositionStore } from "../src/compositionStore.js";
import { createNewComposition } from "../src/logic/composition.js";
import { resolveAppMode } from "../src/logic/modeProfile.js";
import { setMotionPreference } from "../src/renderer.js";

function createMockIdbFactory(): IDBFactory {
  const stores = new Map<string, Map<string, unknown>>();
  const storeMeta = new Map<string, { keyPath: string }>();

  function makeReq<T>(run: () => T): IDBRequest<T> {
    const req: Record<string, unknown> = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
    };
    queueMicrotask(() => {
      try {
        req.result = run();
        (req.onsuccess as ((ev: unknown) => void) | null)?.({});
      } catch (err) {
        req.error = err;
        (req.onerror as ((ev: unknown) => void) | null)?.({});
      }
    });
    return req as unknown as IDBRequest<T>;
  }

  const db = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore: (name: string, opts: { keyPath: string }) => {
      if (!stores.has(name)) stores.set(name, new Map());
      storeMeta.set(name, opts);
      return { createIndex: () => {} };
    },
    transaction: (_names: string | string[], _mode?: IDBTransactionMode) => {
      const tx: Record<string, unknown> = { oncomplete: null, onerror: null, onabort: null };
      const storeHandle = (name: string) => {
        if (!stores.has(name)) stores.set(name, new Map());
        const map = stores.get(name)!;
        const kp = storeMeta.get(name)?.keyPath ?? "id";
        return {
          put: (val: Record<string, unknown>) => makeReq(() => { map.set(String(val[kp]), val); return val[kp]; }),
          get: (key: string) => makeReq(() => map.get(String(key))),
          getAll: () => makeReq(() => Array.from(map.values())),
          delete: (key: string) => makeReq(() => { map.delete(String(key)); return undefined; }),
        };
      };
      setTimeout(() => {
        (tx.oncomplete as (() => void) | null)?.();
      }, 0);
      return {
        ...tx,
        objectStore: storeHandle,
        set oncomplete(fn: (() => void) | null) { tx.oncomplete = fn; },
        get oncomplete() { return tx.oncomplete as (() => void) | null; },
      } as unknown as IDBTransaction;
    },
    close: () => {},
  };

  return {
    open: () => {
      const req: Record<string, unknown> = {
        result: db,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      queueMicrotask(() => {
        (req.onupgradeneeded as (() => void) | null)?.();
        (req.onsuccess as (() => void) | null)?.();
      });
      return req as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;
}

describe("Phase 11 — My Pond Orchestra", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
    document.head.innerHTML = "";
  });

  it("exposes an honest Sound Catalog across Pond, Sky, and Underwater", () => {
    expect(ORCHESTRA_SOUND_CATALOG.length).toBe(15);
    expect(getOrchestraSoundsForWorld("pond").length).toBe(6);
    expect(getOrchestraSoundsForWorld("sky").length).toBe(4);
    expect(getOrchestraSoundsForWorld("underwater").length).toBe(5);

    const frog = getOrchestraSound("pond_frog")!;
    expect(frog.naturalAvailable).toBe(true);
    expect(frog.attribution?.license).toBe("Public Domain");
    expect(resolvePlaybackMode(frog, "natural")).toBe("natural");
    expect(resolvePlaybackMode(frog, "musical")).toBe("musical");

    // Missing recording falls back honestly to musical synthesis
    const seahorse = getOrchestraSound("underwater_seahorse")!;
    expect(seahorse.naturalAvailable).toBe(false);
    expect(seahorse.attribution).toBeNull();
    expect(resolvePlaybackMode(seahorse, "natural")).toBe("musical");
  });

  it("edits rhythm grid events, layers, mute/solo, and validates schema", () => {
    let comp = createDefaultOrchestraComposition("pond", 1000);
    expect(comp.bars).toBe(1);
    expect(comp.stepsPerBar).toBe(16);
    expect(comp.layers.length).toBe(3);

    const layer0 = comp.layers[0]!;
    comp = toggleLayerStep(comp, layer0.id, 4, 2000);
    expect(comp.layers[0]!.events.some((e) => e.step === 4)).toBe(true);
    comp = toggleLayerStep(comp, layer0.id, 4, 3000);
    expect(comp.layers[0]!.events.some((e) => e.step === 4)).toBe(false);

    // Mute & Solo
    comp = setLayerMute(comp, layer0.id, true);
    expect(getAudibleEventsForStep(comp, 0).some((a) => a.layer.id === layer0.id)).toBe(false);
    comp = setLayerMute(comp, layer0.id, false);
    comp = setLayerSolo(comp, layer0.id, true);
    const audible = getAudibleEventsForStep(comp, 4);
    expect(audible.length).toBe(0); // layer 1 had step 4, but layer 0 is soloed

    // Add & Remove layer
    comp = addLayerToComposition(comp, "underwater_dolphin");
    expect(comp.layers.length).toBe(4);
    comp = removeLayerFromComposition(comp, comp.layers[3]!.id);
    expect(comp.layers.length).toBe(3);

    // Validation rejects invalid schema
    expect(validateAndMigrateOrchestraComposition({ schemaVersion: 99 })).toBeNull();
    expect(validateAndMigrateOrchestraComposition(comp)?.id).toBe(comp.id);
  });

  it("schedules AudioContext playback, pause/resume/stop, and cleans up without leaking", () => {
    const comp = createDefaultOrchestraComposition("sky");
    const onPlayheadUpdate = vi.fn();
    const fetcher = vi.fn(async () => new Response(new ArrayBuffer(0), { status: 200 }));
    const engine = createOrchestraAudioEngine(
      { getComposition: () => comp, onPlayheadUpdate },
      { fetcher },
    );

    expect(engine.getStatus()).toBe("stopped");
    engine.play();
    expect(engine.getStatus()).toBe("playing");
    engine.pause();
    expect(engine.getStatus()).toBe("paused");
    engine.play();
    expect(engine.getStatus()).toBe("playing");
    engine.stop();
    expect(engine.getStatus()).toBe("stopped");
    expect(engine.getActiveVoiceCount()).toBe(0);

    // Missing recording (seahorse) never triggers fetch
    const seahorse = getOrchestraSound("underwater_seahorse")!;
    engine.preload([seahorse]);
    expect(fetcher).not.toHaveBeenCalled();

    engine.dispose();
  });

  it("persists Orchestra compositions in IndexedDB independently of Studio compositions", async () => {
    const idb = createMockIdbFactory();
    const orchStore = createOrchestraStore(idb);
    const studioStore = createCompositionStore(idb);

    const orchComp = createDefaultOrchestraComposition("underwater", 5000);
    await orchStore.save(orchComp);

    const studioComp = createNewComposition(6000);
    await studioStore.save(studioComp);

    const orchList = await orchStore.list();
    const studioList = await studioStore.list();
    expect(orchList.map((c) => c.id)).toEqual([orchComp.id]);
    expect(studioList.map((c) => c.id)).toEqual([studioComp.id]);

    const dup = await orchStore.duplicate(orchComp.id);
    expect(dup).not.toBeNull();
    expect(dup!.name).toContain("(Copy)");
    expect((await orchStore.list()).length).toBe(2);

    await orchStore.delete(orchComp.id);
    expect((await orchStore.list()).length).toBe(1);
    // Studio composition remains intact
    expect((await studioStore.list()).length).toBe(1);

    orchStore.close();
    studioStore.close();
  });

  it("resolves ?orchestra=1 mode, mounts Orchestra UI, switches worlds, and respects Reduced Motion", async () => {
    expect(resolveAppMode("?orchestra=1", true)).toBe("orchestra");
    expect(resolveAppMode("?studio=1", true)).toBe("studio");
    expect(resolveAppMode("", true)).toBe("kids");

    setMotionPreference("reduced");
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 600;
    document.body.appendChild(canvas);

    const { initOrchestra } = await import("../src/orchestra.js");
    const ctrl = initOrchestra(canvas);

    await vi.waitFor(() => expect(document.getElementById("living-pond")).not.toBeNull());
    expect(document.getElementById("orchestra-panel")).not.toBeNull();

    // Switch to Rhythm Creator tab
    (document.querySelector('[data-tab="rhythm"]') as HTMLButtonElement).click();
    expect(document.querySelectorAll(".orch-step").length).toBe(48); // 3 layers * 16 steps

    // Switch world to Underwater
    (document.querySelector('[data-world="underwater"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(document.getElementById("underwater-world")).not.toBeNull());
    expect(document.getElementById("living-pond")).toBeNull();

    ctrl.dispose();
    expect(document.getElementById("orchestra-panel")).toBeNull();
    expect(document.getElementById("underwater-world")).toBeNull();
    setMotionPreference("auto");
  });
});
