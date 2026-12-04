import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { createCompositionStore } from "../src/compositionStore.js";
import { createNewComposition } from "../src/logic/composition.js";

/**
 * Minimal in-memory IDBFactory mock for deterministic IndexedDB CRUD & upgrade testing.
 */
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
    objectStoreNames: {
      contains: (name: string) => stores.has(name),
    },
    createObjectStore: (name: string, opts: { keyPath: string }) => {
      if (!stores.has(name)) stores.set(name, new Map());
      storeMeta.set(name, opts);
      return {
        createIndex: () => {},
      };
    },
    transaction: (_names: string | string[], _mode?: IDBTransactionMode) => {
      const tx: Record<string, unknown> = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore: (name: string) => {
          const map = stores.get(name)!;
          const keyPath = storeMeta.get(name)?.keyPath ?? "id";
          return {
            put: (val: Record<string, unknown>) =>
              makeReq(() => {
                const cloned = structuredClone(val);
                map.set(String(cloned[keyPath]), cloned);
                return cloned[keyPath];
              }),
            get: (key: string) => makeReq(() => structuredClone(map.get(key))),
            getAll: () => makeReq(() => Array.from(map.values()).map((v) => structuredClone(v))),
            delete: (key: string) =>
              makeReq(() => {
                map.delete(key);
                return undefined;
              }),
          };
        },
      };
      setTimeout(() => {
        (tx.oncomplete as ((ev: unknown) => void) | null)?.({});
      }, 0);
      return tx as unknown as IDBTransaction;
    },
    close: () => {},
  };

  return {
    open: (_name: string, _version?: number) => {
      const req: Record<string, unknown> = {
        result: db,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      queueMicrotask(() => {
        (req.onupgradeneeded as ((ev: unknown) => void) | null)?.({});
        (req.onsuccess as ((ev: unknown) => void) | null)?.({});
      });
      return req as unknown as IDBOpenDBRequest;
    },
    cmp: () => 0,
    databases: async () => [],
    deleteDatabase: () => ({} as IDBOpenDBRequest),
  } as unknown as IDBFactory;
}

describe("Phase 3 — IndexedDB CompositionStore", () => {
  it("initializes DB, saves, loads, updates, duplicates, lists, and deletes compositions", async () => {
    const idb = createMockIdbFactory();
    const store = createCompositionStore(idb);

    const c1 = createNewComposition({ id: "c1", name: "First Pond", now: 1000 });
    const c2 = createNewComposition({ id: "c2", name: "Second Pond", now: 2000 });
    await store.save(c1);
    await store.save(c2);

    expect(await store.getLastOpenedId()).toBe("c2");

    const loaded = await store.load("c1");
    expect(loaded?.name).toBe("First Pond");

    // Update c1
    c1.name = "First Pond Edited";
    c1.updatedAt = 3000;
    await store.save(c1);
    const list = await store.list();
    expect(list.map((s) => s.id)).toEqual(["c1", "c2"]);

    // Duplicate
    const dup = await store.duplicate("c1");
    expect(dup).not.toBeNull();
    expect(dup!.name).toBe("First Pond Edited (Copy)");
    expect((await store.list()).length).toBe(3);

    // Delete last opened clears lastOpenedId
    await store.setLastOpenedId("c2");
    await store.delete("c2");
    expect(await store.load("c2")).toBeNull();
    expect(await store.getLastOpenedId()).toBeNull();

    store.close();
  });

  it("handles unavailable IndexedDB safely without crashing", async () => {
    const store = createCompositionStore(null);
    expect(await store.getLastOpenedId()).toBeNull();
    await expect(store.save(createNewComposition())).rejects.toThrow(/unavailable/i);
  });

  it("keeps composition storage and library UI out of the entry bundle", () => {
    const mainSrc = fs.readFileSync(path.resolve("src/main.ts"), "utf8");
    expect(mainSrc).not.toMatch(/compositionStore|studioLibraryUi|autosave|composition\.js/);
  });
});
