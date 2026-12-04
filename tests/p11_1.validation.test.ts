// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { createCompositionStore, STORE_COMPOSITIONS, STORE_META, STUDIO_DB_VERSION } from "../src/compositionStore.js";
import { createOrchestraStore } from "../src/orchestraStore.js";
import { createNewComposition } from "../src/logic/composition.js";
import { createDefaultOrchestraComposition } from "../src/logic/orchestraModel.js";

/**
 * Simulates an existing v1 `ripple_studio_db` already populated with Studio
 * compositions and meta before upgrading to v2 for My Pond Orchestra.
 */
function createSeededV1IdbFactory(seedComp: Record<string, unknown>, lastId: string) {
  let currentVersion = 1;
  const stores = new Map<string, Map<string, unknown>>([
    [STORE_COMPOSITIONS, new Map([[String(seedComp.id), seedComp]])],
    [STORE_META, new Map([["lastOpenedId", { key: "lastOpenedId", value: lastId }]])],
  ]);
  const storeMeta = new Map<string, { keyPath: string }>([
    [STORE_COMPOSITIONS, { keyPath: "id" }],
    [STORE_META, { keyPath: "key" }],
  ]);

  function makeReq<T>(run: () => T): IDBRequest<T> {
    const req: Record<string, unknown> = { result: undefined, error: null, onsuccess: null, onerror: null };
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
    transaction: (_names: string | string[]) => {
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
    getVersion: () => currentVersion,
    factory: {
      open: (_name: string, version?: number) => {
        const req: Record<string, unknown> = {
          result: db,
          error: null,
          onupgradeneeded: null,
          onsuccess: null,
          onerror: null,
        };
        queueMicrotask(() => {
          if (version && version > currentVersion) {
            currentVersion = version;
            (req.onupgradeneeded as (() => void) | null)?.();
          }
          (req.onsuccess as (() => void) | null)?.();
        });
        return req as unknown as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory,
  };
}

describe("Phase 11.1 — IndexedDB v1→v2 Migration & Stabilization", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("upgrades v1 Studio DB to v2 non-destructively and preserves all Studio data", async () => {
    const v1Comp = createNewComposition(12345);
    v1Comp.name = "Existing Studio Track";
    const seeded = createSeededV1IdbFactory(v1Comp as unknown as Record<string, unknown>, v1Comp.id);

    expect(seeded.getVersion()).toBe(1);
    const orchStore = createOrchestraStore(seeded.factory);
    const orchComp = createDefaultOrchestraComposition("sky", 99999);
    await orchStore.save(orchComp);

    expect(seeded.getVersion()).toBe(STUDIO_DB_VERSION);

    // Rename & re-save Orchestra composition
    const renamed = { ...orchComp, name: "Renamed Sky Jam", updatedAt: 100001 };
    await orchStore.save(renamed);
    expect((await orchStore.load(orchComp.id))?.name).toBe("Renamed Sky Jam");

    // Duplicate & delete Orchestra composition
    const dup = await orchStore.duplicate(orchComp.id);
    expect(dup).not.toBeNull();
    expect((await orchStore.list()).length).toBe(2);
    await orchStore.delete(dup!.id);
    expect((await orchStore.list()).length).toBe(1);

    // Verify v1 Studio composition & meta remained 100% untouched
    const studioStore = createCompositionStore(seeded.factory);
    const loadedStudio = await studioStore.load(v1Comp.id);
    expect(loadedStudio).not.toBeNull();
    expect(loadedStudio!.name).toBe("Existing Studio Track");
    expect(await studioStore.getLastOpenedId()).toBe(v1Comp.id);

    orchStore.close();
    studioStore.close();
  });
});
