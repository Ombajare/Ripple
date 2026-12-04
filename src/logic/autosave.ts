/**
 * logic/autosave.ts — Debounced autosave coordinator with revision-based
 * concurrency protection so older async saves never overwrite newer edits.
 */

export type AutosaveStatus = "saved" | "dirty" | "saving" | "error";

export interface AutosaveOptions<T> {
  debounceMs?: number;
  getSnapshot: () => T;
  saveFn: (snapshot: T) => Promise<void>;
  onStatusChange?: (status: AutosaveStatus, errorMessage: string | null) => void;
}

export function createAutosaveController<T>(options: AutosaveOptions<T>) {
  const debounceMs = options.debounceMs ?? 1200;
  let status: AutosaveStatus = "saved";
  let lastError: string | null = null;
  let revision = 0;
  let savedRevision = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;
  let disposed = false;

  function setStatus(next: AutosaveStatus, err: string | null = null): void {
    status = next;
    lastError = err;
    options.onStatusChange?.(next, err);
  }

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  async function runSave(): Promise<void> {
    if (disposed) return;
    if (inFlight) {
      await inFlight;
      if (revision > savedRevision && !disposed) {
        return runSave();
      }
      return;
    }

    if (revision === savedRevision) {
      setStatus("saved", null);
      return;
    }

    const targetRev = revision;
    const snapshot = options.getSnapshot();
    setStatus("saving", null);

    const task = (async () => {
      try {
        await options.saveFn(snapshot);
        savedRevision = Math.max(savedRevision, targetRev);
        if (revision === savedRevision) {
          setStatus("saved", null);
        } else {
          // Newer edits arrived while this save was in flight: keep dirty and schedule follow-up.
          setStatus("dirty", null);
          scheduleDebounce();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Save failed";
        setStatus("error", msg);
      } finally {
        inFlight = null;
      }
    })();

    inFlight = task;
    return task;
  }

  function scheduleDebounce(): void {
    clearTimer();
    if (disposed) return;
    timer = setTimeout(() => {
      timer = null;
      void runSave();
    }, debounceMs);
  }

  return {
    getStatus(): AutosaveStatus {
      return status;
    },

    getLastError(): string | null {
      return lastError;
    },

    hasUnsavedChanges(): boolean {
      return revision > savedRevision;
    },

    markDirty(): void {
      if (disposed) return;
      revision++;
      setStatus("dirty", null);
      scheduleDebounce();
    },

    markSavedClean(): void {
      clearTimer();
      savedRevision = revision;
      setStatus("saved", null);
    },

    async flushNow(): Promise<void> {
      clearTimer();
      await runSave();
    },

    dispose(): void {
      disposed = true;
      clearTimer();
    },
  };
}
