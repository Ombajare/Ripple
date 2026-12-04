/**
 * compositionStore.ts — IndexedDB persistence for Ripple Studio compositions.
 *
 * • Database: `ripple_studio_db` (v1)
 * • Stores: `compositions` (keyPath: `id`, index `updatedAt`), `meta` (keyPath: `key`)
 * • Completely independent of `audio.ts`, `settings.ts`, and `kidsSettings.ts`.
 * • All data stays local on the device; clearing browser storage removes local compositions.
 */

import {
  cloneCompositionForDuplicate,
  summarizeComposition,
  validateAndMigrateComposition,
  type CompositionSummary,
  type CompositionV1,
} from "./logic/composition.js";

export const STUDIO_DB_NAME = "ripple_studio_db";
export const STUDIO_DB_VERSION = 2;
export const STORE_COMPOSITIONS = "compositions";
export const STORE_META = "meta";
export const STORE_ORCHESTRA_COMPOSITIONS = "orchestra_compositions";
export const STORE_ORCHESTRA_META = "orchestra_meta";
const META_LAST_OPENED_KEY = "lastOpenedId";

export interface CompositionStore {
  save(comp: CompositionV1): Promise<CompositionV1>;
  load(id: string): Promise<CompositionV1 | null>;
  list(): Promise<CompositionSummary[]>;
  delete(id: string): Promise<void>;
  duplicate(id: string): Promise<CompositionV1 | null>;
  getLastOpenedId(): Promise<string | null>;
  setLastOpenedId(id: string | null): Promise<void>;
  close(): void;
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

export function createCompositionStore(idbFactory?: IDBFactory | null): CompositionStore {
  const factory =
    idbFactory !== undefined
      ? idbFactory
      : typeof indexedDB !== "undefined"
        ? indexedDB
        : null;

  let dbPromise: Promise<IDBDatabase> | null = null;

  function openDb(): Promise<IDBDatabase> {
    if (!factory) {
      return Promise.reject(new Error("IndexedDB is unavailable in this environment"));
    }
    if (!dbPromise) {
      dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        let req: IDBOpenDBRequest;
        try {
          req = factory.open(STUDIO_DB_NAME, STUDIO_DB_VERSION);
        } catch (err) {
          dbPromise = null;
          reject(err instanceof Error ? err : new Error("Failed to open IndexedDB"));
          return;
        }

        req.onupgradeneeded = () => {
          const db = req.result;
          // Additive, non-destructive schema upgrades so existing compositions are never lost.
          if (!db.objectStoreNames.contains(STORE_COMPOSITIONS)) {
            const store = db.createObjectStore(STORE_COMPOSITIONS, { keyPath: "id" });
            store.createIndex("updatedAt", "updatedAt", { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_META)) {
            db.createObjectStore(STORE_META, { keyPath: "key" });
          }
          if (!db.objectStoreNames.contains(STORE_ORCHESTRA_COMPOSITIONS)) {
            const orchStore = db.createObjectStore(STORE_ORCHESTRA_COMPOSITIONS, { keyPath: "id" });
            orchStore.createIndex("updatedAt", "updatedAt", { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_ORCHESTRA_META)) {
            db.createObjectStore(STORE_ORCHESTRA_META, { keyPath: "key" });
          }
        };

        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          dbPromise = null;
          reject(req.error ?? new Error("IndexedDB open failed"));
        };
      });
    }
    return dbPromise;
  }

  return {
    async save(comp: CompositionV1): Promise<CompositionV1> {
      const sanitized = validateAndMigrateComposition(comp);
      if (!sanitized) throw new Error("Invalid composition cannot be saved");
      const db = await openDb();
      const tx = db.transaction([STORE_COMPOSITIONS, STORE_META], "readwrite");
      tx.objectStore(STORE_COMPOSITIONS).put(sanitized);
      tx.objectStore(STORE_META).put({ key: META_LAST_OPENED_KEY, value: sanitized.id });
      await txDone(tx);
      return sanitized;
    },

    async load(id: string): Promise<CompositionV1 | null> {
      if (!id) return null;
      const db = await openDb();
      const tx = db.transaction(STORE_COMPOSITIONS, "readonly");
      const raw = await idbReq<unknown>(tx.objectStore(STORE_COMPOSITIONS).get(id));
      await txDone(tx);
      if (!raw) return null;
      return validateAndMigrateComposition(raw);
    },

    async list(): Promise<CompositionSummary[]> {
      const db = await openDb();
      const tx = db.transaction(STORE_COMPOSITIONS, "readonly");
      const all = await idbReq<unknown[]>(tx.objectStore(STORE_COMPOSITIONS).getAll());
      await txDone(tx);

      const summaries: CompositionSummary[] = [];
      for (const raw of all) {
        const valid = validateAndMigrateComposition(raw);
        if (valid) {
          summaries.push(summarizeComposition(valid));
        }
      }
      return summaries.sort((a, b) => b.updatedAt - a.updatedAt);
    },

    async delete(id: string): Promise<void> {
      const db = await openDb();
      const tx = db.transaction([STORE_COMPOSITIONS, STORE_META], "readwrite");
      tx.objectStore(STORE_COMPOSITIONS).delete(id);
      const metaStore = tx.objectStore(STORE_META);
      const last = await idbReq<{ key: string; value?: string } | undefined>(
        metaStore.get(META_LAST_OPENED_KEY),
      );
      if (last?.value === id) {
        metaStore.delete(META_LAST_OPENED_KEY);
      }
      await txDone(tx);
    },

    async duplicate(id: string): Promise<CompositionV1 | null> {
      const existing = await this.load(id);
      if (!existing) return null;
      const copy = cloneCompositionForDuplicate(existing);
      return this.save(copy);
    },

    async getLastOpenedId(): Promise<string | null> {
      try {
        const db = await openDb();
        const tx = db.transaction(STORE_META, "readonly");
        const rec = await idbReq<{ key: string; value?: unknown } | undefined>(
          tx.objectStore(STORE_META).get(META_LAST_OPENED_KEY),
        );
        await txDone(tx);
        return typeof rec?.value === "string" ? rec.value : null;
      } catch {
        return null;
      }
    },

    async setLastOpenedId(id: string | null): Promise<void> {
      const db = await openDb();
      const tx = db.transaction(STORE_META, "readwrite");
      const metaStore = tx.objectStore(STORE_META);
      if (id) {
        metaStore.put({ key: META_LAST_OPENED_KEY, value: id });
      } else {
        metaStore.delete(META_LAST_OPENED_KEY);
      }
      await txDone(tx);
    },

    close(): void {
      if (!dbPromise) return;
      void dbPromise.then((db) => db.close()).catch(() => {});
      dbPromise = null;
    },
  };
}
