/**
 * studioLibraryUi.ts — Collapsible Studio Composition Library drawer & save-status UI.
 * Loaded lazily inside the Studio chunk only.
 */

import type { AutosaveStatus } from "./logic/autosave.js";
import {
  filterAndSortSummaries,
  type CompositionSummary,
  type LibrarySortOrder,
} from "./logic/composition.js";
import { STARTER_TEMPLATES } from "./logic/starterTemplates.js";

export interface LibraryUiCallbacks {
  onNew: () => Promise<void>;
  onSave: () => Promise<void>;
  onOpen: (id: string) => Promise<void>;
  onOpenStarter: (templateId: string) => Promise<void>;
  onRename: (id: string, nextName: string) => Promise<void>;
  onDuplicate: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  listCompositions: () => Promise<CompositionSummary[]>;
}

function formatModified(ts: number): string {
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function createStudioLibraryUi(
  parentBar: HTMLElement,
  callbacks: LibraryUiCallbacks,
) {
  let drawerOpen = false;
  let confirmDeleteId: string | null = null;
  let confirmTimer: number | null = null;
  let refreshSeq = 0;
  let searchQuery = "";
  let sortBy: LibrarySortOrder = "recent";

  const headerRow = document.createElement("div");
  headerRow.style.cssText =
    "display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;border-bottom:1px solid rgba(148,163,184,0.18);padding-bottom:6px;";

  const titleWrap = document.createElement("div");
  titleWrap.style.cssText = "display:flex;align-items:center;gap:8px;min-width:0;";

  const compNameEl = document.createElement("span");
  compNameEl.id = "studio-comp-name";
  compNameEl.textContent = "Untitled Pond";
  compNameEl.style.cssText = "font-weight:600;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:200px;";

  const statusEl = document.createElement("span");
  statusEl.id = "studio-save-status";
  statusEl.textContent = "Saved";
  statusEl.style.cssText = "font-size:11px;padding:2px 6px;border-radius:999px;background:rgba(30,41,59,0.9);color:#94a3b8;";

  titleWrap.append(compNameEl, statusEl);

  const actionsWrap = document.createElement("div");
  actionsWrap.style.cssText = "display:flex;align-items:center;gap:5px;";

  const mkBtn = (label: string, onClick: () => void): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.style.cssText =
      "padding:3px 8px;border-radius:6px;border:1px solid rgba(148,163,184,0.35);background:#1e293b;color:#f8fafc;cursor:pointer;font-size:11px;";
    b.addEventListener("click", onClick);
    return b;
  };

  const btnSave = mkBtn("Save", () => void callbacks.onSave());
  const btnNew = mkBtn("New", () => void callbacks.onNew().then(() => refreshList()));
  const btnLibrary = mkBtn("Library", () => {
    drawerOpen = !drawerOpen;
    drawer.hidden = !drawerOpen;
    btnLibrary.style.background = drawerOpen ? "#0284c7" : "#1e293b";
    if (drawerOpen) void refreshList();
  });

  actionsWrap.append(btnSave, btnNew, btnLibrary);
  headerRow.append(titleWrap, actionsWrap);

  const drawer = document.createElement("div");
  drawer.id = "studio-library-drawer";
  drawer.hidden = true;
  drawer.style.cssText =
    "display:flex;flex-direction:column;gap:6px;max-height:240px;overflow-y:auto;padding:6px 0 2px;border-top:1px solid rgba(148,163,184,0.18);";

  // Search & Sort row
  const filterRow = document.createElement("div");
  filterRow.style.cssText = "display:flex;align-items:center;gap:6px;";
  const searchInput = document.createElement("input");
  searchInput.type = "search";
  searchInput.placeholder = "Search compositions…";
  searchInput.setAttribute("aria-label", "Search compositions");
  searchInput.style.cssText =
    "flex:1;min-width:0;background:#0f172a;color:#f8fafc;border:1px solid rgba(148,163,184,0.3);border-radius:6px;padding:3px 7px;font-size:11px;";
  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value;
    void refreshList();
  });

  const sortSelect = document.createElement("select");
  sortSelect.setAttribute("aria-label", "Sort compositions");
  sortSelect.style.cssText =
    "background:#1e293b;color:#f8fafc;border:1px solid rgba(148,163,184,0.3);border-radius:6px;padding:3px 6px;font-size:11px;";
  sortSelect.innerHTML = '<option value="recent">Recent</option><option value="alpha">A–Z</option>';
  sortSelect.addEventListener("change", () => {
    sortBy = sortSelect.value as LibrarySortOrder;
    void refreshList();
  });
  filterRow.append(searchInput, sortSelect);

  // Starter templates row
  const startersRow = document.createElement("div");
  startersRow.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:4px;";
  const starterLabel = document.createElement("span");
  starterLabel.textContent = "Starters:";
  starterLabel.style.cssText = "font-size:10px;color:#94a3b8;margin-right:2px;";
  startersRow.appendChild(starterLabel);
  for (const tpl of STARTER_TEMPLATES) {
    const b = mkBtn(tpl.name, () => {
      void callbacks.onOpenStarter(tpl.id).then(() => refreshList());
    });
    b.style.fontSize = "10px";
    b.style.padding = "2px 6px";
    startersRow.appendChild(b);
  }

  const listEl = document.createElement("div");
  listEl.style.cssText = "display:flex;flex-direction:column;gap:4px;";

  const noteEl = document.createElement("div");
  noteEl.textContent = "Stored locally in this browser. Clearing browser data removes saved compositions.";
  noteEl.style.cssText = "font-size:10px;color:#94a3b8;padding-top:2px;";

  drawer.append(filterRow, startersRow, listEl, noteEl);
  parentBar.prepend(headerRow);
  parentBar.appendChild(drawer);

  async function refreshList(): Promise<void> {
    if (!drawerOpen) return;
    const seq = ++refreshSeq;
    try {
      const allItems = await callbacks.listCompositions();
      if (seq !== refreshSeq || !drawerOpen) return;
      const items = filterAndSortSummaries(allItems, searchQuery, sortBy);
      listEl.innerHTML = "";
      if (items.length === 0) {
        const empty = document.createElement("div");
        empty.textContent =
          allItems.length === 0
            ? "Your library is empty — tap New or pick a Starter above to begin."
            : "No saved compositions match your search.";
        empty.style.cssText = "color:#94a3b8;font-size:11px;padding:6px 2px;";
        listEl.appendChild(empty);
        return;
      }

      for (const item of items) {
        const row = document.createElement("div");
        row.style.cssText =
          "display:flex;align-items:center;justify-content:space-between;gap:6px;padding:4px 6px;border-radius:6px;background:rgba(30,41,59,0.65);";

        const info = document.createElement("div");
        info.style.cssText = "display:flex;flex-direction:column;min-width:0;";

        const nameSpan = document.createElement("span");
        nameSpan.textContent = item.name;
        nameSpan.style.cssText = "font-weight:500;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";

        const metaSpan = document.createElement("span");
        metaSpan.textContent = `${item.bpm} BPM · ${item.bars}b · ${item.trackCount}t · ${item.noteCount}n · ${formatModified(item.updatedAt)}`;
        metaSpan.style.cssText = "font-size:10px;color:#94a3b8;";

        info.append(nameSpan, metaSpan);

        const rowBtns = document.createElement("div");
        rowBtns.style.cssText = "display:flex;align-items:center;gap:4px;flex-shrink:0;";

        const bOpen = mkBtn("Open", () => {
          void callbacks.onOpen(item.id).then(() => refreshList());
        });

        const bRename = mkBtn("Rename", () => {
          const input = document.createElement("input");
          input.type = "text";
          input.value = item.name;
          input.maxLength = 64;
          input.style.cssText = "width:130px;background:#0f172a;color:#f8fafc;border:1px solid #38bdf8;border-radius:4px;padding:2px 4px;font-size:11px;";
          let committed = false;
          const commit = () => {
            if (committed) return;
            committed = true;
            const next = input.value.trim();
            if (next && next !== item.name) {
              void callbacks.onRename(item.id, next).then(() => refreshList());
            } else {
              void refreshList();
            }
          };
          input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              committed = true;
              void refreshList();
            }
          });
          input.addEventListener("blur", commit);
          nameSpan.replaceWith(input);
          input.focus();
          input.select();
        });

        const bDup = mkBtn("Dup", () => {
          void callbacks.onDuplicate(item.id).then(() => refreshList());
        });

        const isConfirming = confirmDeleteId === item.id;
        const bDel = mkBtn(isConfirming ? "Confirm?" : "Del", () => {
          if (confirmDeleteId === item.id) {
            confirmDeleteId = null;
            if (confirmTimer !== null) window.clearTimeout(confirmTimer);
            void callbacks.onDelete(item.id).then(() => refreshList());
          } else {
            confirmDeleteId = item.id;
            if (confirmTimer !== null) window.clearTimeout(confirmTimer);
            confirmTimer = window.setTimeout(() => {
              confirmDeleteId = null;
              void refreshList();
            }, 3000);
            void refreshList();
          }
        });
        if (isConfirming) bDel.style.background = "#dc2626";

        rowBtns.append(bOpen, bRename, bDup, bDel);
        row.append(info, rowBtns);
        listEl.appendChild(row);
      }
    } catch {
      const err = document.createElement("div");
      err.textContent = "Unable to read local library.";
      err.style.cssText = "color:#fca5a5;font-size:11px;padding:4px 2px;";
      listEl.appendChild(err);
    }
  }

  return {
    setCompositionName(name: string): void {
      compNameEl.textContent = name;
    },

    setSaveStatus(status: AutosaveStatus, errMsg: string | null): void {
      if (status === "saved") {
        statusEl.textContent = "Saved";
        statusEl.style.color = "#86efac";
      } else if (status === "dirty") {
        statusEl.textContent = "Unsaved";
        statusEl.style.color = "#fde047";
      } else if (status === "saving") {
        statusEl.textContent = "Saving…";
        statusEl.style.color = "#7dd3fc";
      } else {
        statusEl.textContent = errMsg ? "Save failed" : "Error";
        statusEl.style.color = "#fca5a5";
      }
    },

    refreshList,

    dispose(): void {
      if (confirmTimer !== null) window.clearTimeout(confirmTimer);
    },
  };
}
