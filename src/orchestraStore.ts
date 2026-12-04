/**
 * orchestraStore.ts — IndexedDB persistence for My Pond Orchestra compositions.
 *
 * Uses the existing `ripple_studio_db` database (v2) with dedicated
 * `orchestra_compositions` and `orchestra_meta` object stores so Studio
 * compositions remain 100% isolated and untouched.
 */

import {
  STORE_COMPOSITIONS,
  STORE_META,
  STORE_ORCHESTRA_COMPOSITIONS,
  STORE_ORCHESTRA_META,
  STUDIO_DB_NAME,
  STUDIO_DB_VERSION,
} from "./compositionStore.js";
import {
  cloneOrchestraCompositionForDuplicate,
  summarizeOrchestraComposition,
  validateAndMigrateOrchestraComposition,
  type OrchestraCompositionSummary,
  type OrchestraCompositionV1,
} from "./logic/orchestraModel.js";

const META_LAST_OPENED_KEY = "lastOrchestraId";

export interface OrchestraStore {
  save(comp: OrchestraCompositionV1): Promise<OrchestraCompositionV1>;
  load(id: string): Promise<OrchestraCompositionV1 | null>;
  list(): Promise<OrchestraCompositionSummary[]>;
  delete(id: string): Promise<void>;
  duplicate(id: string): Promise<OrchestraCompositionV1 | null>;
  getLastOpenedId(): Promise<string | null>;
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

export function createOrchestraStore(idbFactory?: IDBFactory | null): OrchestraStore {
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
    async save(comp: OrchestraCompositionV1): Promise<OrchestraCompositionV1> {
      const sanitized = validateAndMigrateOrchestraComposition(comp);
      if (!sanitized) throw new Error("Invalid orchestra composition cannot be saved");
      const db = await openDb();
      const tx = db.transaction([STORE_ORCHESTRA_COMPOSITIONS, STORE_ORCHESTRA_META], "readwrite");
      tx.objectStore(STORE_ORCHESTRA_COMPOSITIONS).put(sanitized);
      tx.objectStore(STORE_ORCHESTRA_META).put({ key: META_LAST_OPENED_KEY, value: sanitized.id });
      await txDone(tx);
      return sanitized;
    },

    async load(id: string): Promise<OrchestraCompositionV1 | null> {
      if (!id) return null;
      const db = await openDb();
      const tx = db.transaction(STORE_ORCHESTRA_COMPOSITIONS, "readonly");
      const raw = await idbReq<unknown>(tx.objectStore(STORE_ORCHESTRA_COMPOSITIONS).get(id));
      await txDone(tx);
      if (!raw) return null;
      return validateAndMigrateOrchestraComposition(raw);
    },

    async list(): Promise<OrchestraCompositionSummary[]> {
      const db = await openDb();
      const tx = db.transaction(STORE_ORCHESTRA_COMPOSITIONS, "readonly");
      const all = await idbReq<unknown[]>(tx.objectStore(STORE_ORCHESTRA_COMPOSITIONS).getAll());
      await txDone(tx);

      const summaries: OrchestraCompositionSummary[] = [];
      for (const raw of all) {
        const valid = validateAndMigrateOrchestraComposition(raw);
        if (valid) summaries.push(summarizeOrchestraComposition(valid));
      }
      return summaries.sort((a, b) => b.updatedAt - a.updatedAt);
    },

    async delete(id: string): Promise<void> {
      const db = await openDb();
      const tx = db.transaction([STORE_ORCHESTRA_COMPOSITIONS, STORE_ORCHESTRA_META], "readwrite");
      tx.objectStore(STORE_ORCHESTRA_COMPOSITIONS).delete(id);
      const metaStore = tx.objectStore(STORE_ORCHESTRA_META);
      const last = await idbReq<{ key: string; value?: string } | undefined>(
        metaStore.get(META_LAST_OPENED_KEY),
      );
      if (last?.value === id) {
        metaStore.delete(META_LAST_OPENED_KEY);
      }
      await txDone(tx);
    },

    async duplicate(id: string): Promise<OrchestraCompositionV1 | null> {
      const existing = await this.load(id);
      if (!existing) return null;
      const copy = cloneOrchestraCompositionForDuplicate(existing);
      return this.save(copy);
    },

    async getLastOpenedId(): Promise<string | null> {
      try {
        const db = await openDb();
        const tx = db.transaction(STORE_ORCHESTRA_META, "readonly");
        const rec = await idbReq<{ key: string; value?: unknown } | undefined>(
          tx.objectStore(STORE_ORCHESTRA_META).get(META_LAST_OPENED_KEY),
        );
        await txDone(tx);
        return typeof rec?.value === "string" ? rec.value : null;
      } catch {
        return null;
      }
    },

    close(): void {
      if (!dbPromise) return;
      void dbPromise.then((db) => db.close()).catch(() => {});
      dbPromise = null;
    },
  };
}
