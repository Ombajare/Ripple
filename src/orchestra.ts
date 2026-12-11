/**
 * orchestra.ts — Lazy-loaded My Pond Orchestra controller & UI.
 *
 * Connects Ripple's three living environments (Pond, Sky, Underwater) with:
 * • Mode A: Free Play — immediate, cooldown-free sound discovery & creature play.
 * • Mode B: Rhythm Creator — 1-bar (16-step) multi-layer grid clocked to AudioContext.
 * • Mode C: Live Orchestra — synchronized creature & environmental performance.
 * • Local Persistence — IndexedDB `orchestra_compositions` store in `ripple_studio_db`.
 */

import { getAudioLatencies, getFrequencyForX, type PingResult } from "./audio.js";
import { rippleEvents } from "./logic/eventBus.js";
import { CREATURE_DEFINITIONS, WORLD_ENVIRONMENTS } from "./logic/creatureRegistry.js";
import { transitionCreatureState, type CreatureInstance } from "./logic/creatureState.js";
import type { WorldEnvironment } from "./logic/creatureTypes.js";
import {
  addLayerToComposition,
  createDefaultOrchestraComposition,
  hasStepEvent,
  removeLayerFromComposition,
  setLayerMute,
  setLayerSolo,
  toggleLayerStep,
  type OrchestraCompositionSummary,
  type OrchestraCompositionV1,
} from "./logic/orchestraModel.js";
import {
  getOrchestraSound,
  getOrchestraSoundsForWorld,
  ORCHESTRA_SOUND_CATALOG,
  resolvePlaybackMode,
  type OrchestraSoundEntry,
  type OrchestraSoundMode,
} from "./logic/soundCatalog.js";
import { clampBpm } from "./logic/transport.js";
import { createOrchestraAudioEngine } from "./orchestraAudio.js";
import { createOrchestraStore } from "./orchestraStore.js";
import { isReducedMotionActive, setPondColor, spawnRing } from "./renderer.js";

export interface OrchestraController {
  onTap(
    x: number,
    y: number,
    speed: number,
    isDrag: boolean,
    width: number,
    height: number,
  ): PingResult | null;
  dispose(): void;
}

interface ActiveWorldLike {
  population: {
    getAliveInstances(): readonly CreatureInstance[];
    getDefinition?(id: string): import("./logic/creatureTypes.js").CreatureDefinition | undefined;
  };
  setPaused(paused: boolean): void;
  notifyWaterRipple(xNorm: number, yNorm: number, nowMs: number): void;
  tryInteractAt(
    xNorm: number,
    yNorm: number,
    width: number,
    height: number,
    nowMs: number,
    isDrag: boolean,
  ): PingResult | null;
  dispose(): void;
}

type OrchestraTab = "free" | "rhythm";

const STYLES = `
#orchestra-panel {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 20;
  max-height: 58vh;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px calc(12px + env(safe-area-inset-right, 0px)) calc(12px + env(safe-area-inset-bottom, 0px)) calc(12px + env(safe-area-inset-left, 0px));
  background: rgba(8, 16, 28, 0.88);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-top: 1px solid rgba(148, 163, 184, 0.25);
  color: #f1f5f9;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  overflow-y: auto;
  touch-action: manipulation;
}
#orchestra-panel.minimized {
  max-height: 58px;
  overflow: hidden;
}
.orch-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.orch-title {
  font-weight: 700;
  font-size: 14px;
  letter-spacing: 0.02em;
  margin-right: auto;
}
.orch-btn {
  min-height: 36px;
  padding: 6px 11px;
  border-radius: 9999px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(30, 41, 59, 0.85);
  color: #f1f5f9;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.orch-btn.active {
  background: #0284c7;
  border-color: #38bdf8;
  color: #fff;
}
.orch-btn.primary {
  background: #0ea5e9;
  border-color: #7dd3fc;
  color: #082f49;
}
.orch-btn.danger {
  background: rgba(190, 18, 60, 0.35);
  border-color: rgba(251, 113, 133, 0.5);
}
.orch-pads {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
  gap: 8px;
}
.orch-pad {
  min-height: 64px;
  padding: 8px 10px;
  border-radius: 14px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(15, 23, 42, 0.78);
  color: #f8fafc;
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  text-align: left;
  transition: transform 0.12s ease, border-color 0.12s ease, background 0.12s ease;
}
.orch-pad:active, .orch-pad.flash {
  transform: scale(0.97);
  border-color: #38bdf8;
  background: rgba(14, 116, 144, 0.45);
}
.orch-pad img {
  width: 34px;
  height: 34px;
  flex-shrink: 0;
}
.orch-pad-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.orch-pad-name {
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.orch-pad-sub {
  font-size: 10px;
  color: #94a3b8;
}
.orch-layers {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.orch-layer {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.18);
  overflow-x: auto;
}
.orch-layer-info {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 120px;
  flex-shrink: 0;
}
.orch-layer-info img {
  width: 24px;
  height: 24px;
}
.orch-steps {
  display: grid;
  grid-template-columns: repeat(16, minmax(22px, 1fr));
  gap: 3px;
  flex: 1;
  min-width: 360px;
}
.orch-step {
  height: 34px;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(30, 41, 59, 0.65);
  cursor: pointer;
}
.orch-step.beat {
  border-color: rgba(125, 211, 252, 0.35);
}
.orch-step.on {
  background: #38bdf8;
  border-color: #bae6fd;
}
.orch-step.playhead {
  outline: 2px solid #fde047;
  outline-offset: -2px;
}
.orch-library {
  padding: 8px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.25);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.orch-input {
  min-height: 36px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(15, 23, 42, 0.95);
  color: #f8fafc;
  font-size: 13px;
}
`;

export function initOrchestra(canvas: HTMLCanvasElement): OrchestraController {
  let comp: OrchestraCompositionV1 = createDefaultOrchestraComposition("pond");
  let activeTab: OrchestraTab = "free";
  let libraryOpen = false;
  let minimized = false;
  let activeWorld: ActiveWorldLike | null = null;
  let worldLoadSeq = 0;
  let disposed = false;
  let currentStep = -1;
  let savedList: OrchestraCompositionSummary[] = [];

  const store = createOrchestraStore();

  const styleEl = document.createElement("style");
  styleEl.id = "orchestra-style";
  styleEl.textContent = STYLES;
  document.head.appendChild(styleEl);

  const panel = document.createElement("section");
  panel.id = "orchestra-panel";
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", "My Pond Orchestra");
  document.body.appendChild(panel);

  // Prevent canvas tap handlers from swallowing Orchestra UI clicks
  const stopProp = (e: Event) => e.stopPropagation();
  panel.addEventListener("pointerdown", stopProp);
  panel.addEventListener("pointerup", stopProp);
  panel.addEventListener("click", stopProp);

  function triggerLivePerformance(soundId: string, pitchNorm: number): void {
    const now = performance.now();
    const entry = getOrchestraSound(soundId);
    if (!entry) return;

    const w = canvas.width || 800;
    const h = canvas.height || 600;
    const xNorm = Math.max(0.1, Math.min(0.9, pitchNorm));
    const yNorm = 0.42;

    if (!isReducedMotionActive()) {
      spawnRing(xNorm * w, yNorm * h, getFrequencyForX(xNorm), true);
    }

    if (!activeWorld) return;
    activeWorld.notifyWaterRipple(xNorm, yNorm, now);

    const alive = activeWorld.population.getAliveInstances();
    const match = alive.find((inst) => inst.defId === entry.creatureId);
    if (match) {
      const def = CREATURE_DEFINITIONS.find((d) => d.id === match.defId);
      if (def) {
        const nextState = def.personality === "calm" || def.personality === "shy" ? "react" : "interact";
        transitionCreatureState(match, def, nextState, now);
      } else {
        match.state = "interact";
        match.stateEnteredAtMs = now;
      }
    }
  }

  const audio = createOrchestraAudioEngine({
    getComposition: () => comp,
    onStepEvents: (_stepIndex, events) => {
      for (const item of events) {
        triggerLivePerformance(item.layer.soundId, item.event.pitchNorm);
      }
    },
    onPlayheadUpdate: (pos, state) => {
      currentStep = state.status === "stopped" ? -1 : pos.loopStepIndex;
      updatePlayheadDom();
    },
  });

  async function loadWorld(world: WorldEnvironment): Promise<void> {
    const seq = ++worldLoadSeq;
    activeWorld?.dispose();
    activeWorld = null;

    const [r, g, b] = WORLD_ENVIRONMENTS[world].backdropRgb;
    setPondColor(r, g, b);
    document.documentElement.style.background = `rgb(${r},${g},${b})`;

    if (world === "sky") {
      const mod = await import("./skyWorld.js");
      if (disposed || seq !== worldLoadSeq) return;
      activeWorld = mod.createSkyWorld(canvas);
    } else if (world === "underwater") {
      const mod = await import("./underwaterWorld.js");
      if (disposed || seq !== worldLoadSeq) return;
      activeWorld = mod.createUnderwaterWorld(canvas);
    } else {
      const mod = await import("./livingPond.js");
      if (disposed || seq !== worldLoadSeq) return;
      activeWorld = mod.createLivingPond(canvas);
    }
  }

  function updatePlayheadDom(): void {
    const steps = panel.querySelectorAll<HTMLButtonElement>(".orch-step");
    steps.forEach((btn) => {
      const s = Number(btn.dataset.step);
      btn.classList.toggle("playhead", currentStep >= 0 && s === currentStep);
    });
  }

  async function refreshSavedList(): Promise<void> {
    try {
      savedList = await store.list();
    } catch {
      savedList = [];
    }
    render();
  }

  function renderSoundPad(entry: OrchestraSoundEntry): string {
    const effective = resolvePlaybackMode(entry, comp.soundMode);
    const sub =
      comp.soundMode === "natural"
        ? effective === "natural"
          ? `Natural (${entry.attribution?.license ?? "Audio"})`
          : `Synth (${entry.musicalInstrument})`
        : `Musical (${entry.musicalInstrument})`;
    return `
      <button type="button" class="orch-pad" data-pad="${entry.id}" aria-label="Play ${entry.displayName}, ${sub}">
        <img src="${entry.visualAsset}" alt="" />
        <div class="orch-pad-meta">
          <span class="orch-pad-name">${entry.displayName}</span>
          <span class="orch-pad-sub">${sub}</span>
        </div>
      </button>
    `;
  }

  function render(): void {
    panel.classList.toggle("minimized", minimized);
    const status = audio.getStatus();
    const worldSounds = getOrchestraSoundsForWorld(comp.world);
    const totalSteps = comp.bars * comp.stepsPerBar;

    panel.innerHTML = `
      <div class="orch-row">
        <span class="orch-title">🎵 My Pond Orchestra</span>
        <button type="button" class="orch-btn ${comp.world === "pond" ? "active" : ""}" data-world="pond">Pond</button>
        <button type="button" class="orch-btn ${comp.world === "sky" ? "active" : ""}" data-world="sky">Sky</button>
        <button type="button" class="orch-btn ${comp.world === "underwater" ? "active" : ""}" data-world="underwater">Underwater</button>
        <button type="button" class="orch-btn ${comp.soundMode === "natural" ? "active" : ""}" data-sound-mode="natural" title="Authentic recordings where available">Natural</button>
        <button type="button" class="orch-btn ${comp.soundMode === "musical" ? "active" : ""}" data-sound-mode="musical" title="Pitched musical instruments">Musical</button>
        <button type="button" class="orch-btn ${activeTab === "free" ? "active" : ""}" data-tab="free">Free Play</button>
        <button type="button" class="orch-btn ${activeTab === "rhythm" ? "active" : ""}" data-tab="rhythm">Rhythm</button>
        <button type="button" class="orch-btn ${libraryOpen ? "active" : ""}" data-action="toggle-lib">Saved (${savedList.length})</button>
        <button type="button" class="orch-btn" data-action="toggle-min">${minimized ? "Expand" : "Watch Live"}</button>
        <a href="?" class="orch-btn" style="text-decoration:none;">Exit</a>
      </div>

      ${
        libraryOpen
          ? `<div class="orch-library" aria-label="Saved Orchestra Compositions">
              <div class="orch-row">
                <input id="orch-name-input" class="orch-input" type="text" value="${comp.name.replace(/"/g, "&quot;")}" aria-label="Composition name" maxlength="60" />
                <button type="button" class="orch-btn primary" data-action="save">Save</button>
                <button type="button" class="orch-btn" data-action="new">New</button>
              </div>
              <div class="orch-row">
                ${
                  savedList.length === 0
                    ? `<span style="font-size:12px;color:#94a3b8;">No saved compositions yet.</span>`
                    : savedList
                        .map(
                          (item) => `
                        <div class="orch-row" style="background:rgba(30,41,59,0.7);padding:4px 8px;border-radius:8px;">
                          <span style="font-size:12px;font-weight:600;">${item.name} (${item.world}, ${item.bpm} BPM)</span>
                          <button type="button" class="orch-btn" data-load-id="${item.id}">Open</button>
                          <button type="button" class="orch-btn" data-dup-id="${item.id}">Duplicate</button>
                          <button type="button" class="orch-btn danger" data-del-id="${item.id}">Delete</button>
                        </div>`,
                        )
                        .join("")
                }
              </div>
            </div>`
          : ""
      }

      ${
        activeTab === "free"
          ? `<div class="orch-pads" role="group" aria-label="Free Play sound pads">
              ${worldSounds.map(renderSoundPad).join("")}
            </div>`
          : `<div class="orch-row">
              <button type="button" class="orch-btn primary" data-action="play-pause">${status === "playing" ? "Pause" : "Play"}</button>
              <button type="button" class="orch-btn" data-action="stop">Stop</button>
              <label style="font-size:12px;display:inline-flex;align-items:center;gap:6px;">
                Tempo <input id="orch-bpm" type="range" min="60" max="160" value="${comp.bpm}" aria-label="Tempo BPM" />
                <span id="orch-bpm-val">${comp.bpm} BPM</span>
              </label>
              <select id="orch-add-sound" class="orch-input" aria-label="Add sound layer">
                <option value="">+ Add Sound...</option>
                ${ORCHESTRA_SOUND_CATALOG.map(
                  (s) => `<option value="${s.id}">${s.displayName} (${s.world})</option>`,
                ).join("")}
              </select>
            </div>
            <div class="orch-layers">
              ${comp.layers
                .map((layer) => {
                  const sound = getOrchestraSound(layer.soundId);
                  if (!sound) return "";
                  return `
                    <div class="orch-layer" data-layer-id="${layer.id}">
                      <div class="orch-layer-info">
                        <img src="${sound.visualAsset}" alt="" />
                        <button type="button" class="orch-btn" data-preview-sound="${sound.id}" title="Preview ${sound.displayName}">${sound.displayName}</button>
                        <button type="button" class="orch-btn ${layer.muted ? "active" : ""}" data-mute="${layer.id}" aria-pressed="${layer.muted}" aria-label="Mute ${sound.displayName}">M</button>
                        <button type="button" class="orch-btn ${layer.solo ? "active" : ""}" data-solo="${layer.id}" aria-pressed="${layer.solo}" aria-label="Solo ${sound.displayName}">S</button>
                        <button type="button" class="orch-btn danger" data-remove-layer="${layer.id}" aria-label="Remove ${sound.displayName}">×</button>
                      </div>
                      <div class="orch-steps">
                        ${Array.from({ length: totalSteps }, (_, step) => {
                          const on = hasStepEvent(layer, step);
                          const beat = step % 4 === 0 ? "beat" : "";
                          const ph = currentStep >= 0 && step === currentStep ? "playhead" : "";
                          return `<button type="button" class="orch-step ${beat} ${on ? "on" : ""} ${ph}" data-layer="${layer.id}" data-step="${step}" aria-label="Step ${step + 1}" aria-pressed="${on}"></button>`;
                        }).join("")}
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>`
      }
    `;

    bindEvents();
  }

  function bindEvents(): void {
    panel.querySelectorAll<HTMLButtonElement>("[data-world]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const w = btn.dataset.world as WorldEnvironment;
        if (w === comp.world) return;
        if (audio.getStatus() !== "stopped") audio.stop();
        comp = { ...comp, world: w, updatedAt: Date.now() };
        void loadWorld(w);
        render();
      });
    });

    panel.querySelectorAll<HTMLButtonElement>("[data-sound-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const m = btn.dataset.soundMode as OrchestraSoundMode;
        comp = { ...comp, soundMode: m, updatedAt: Date.now() };
        render();
      });
    });

    panel.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTab = btn.dataset.tab as OrchestraTab;
        minimized = false;
        if (activeTab === "rhythm") {
          rippleEvents.emit("track", {
            name: "pro_feature_clicked",
            props: { feature_name: "orchestra_rhythm" },
          });
        }
        render();
      });
    });

    panel.querySelector('[data-action="toggle-lib"]')?.addEventListener("click", () => {
      libraryOpen = !libraryOpen;
      if (libraryOpen) void refreshSavedList();
      else render();
    });

    panel.querySelector('[data-action="toggle-min"]')?.addEventListener("click", () => {
      minimized = !minimized;
      render();
    });

    panel.querySelectorAll<HTMLButtonElement>("[data-pad]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.pad!;
        const entry = getOrchestraSound(id);
        if (!entry) return;
        audio.preload(ORCHESTRA_SOUND_CATALOG);
        audio.playFreeSound(entry, comp.soundMode);
        triggerLivePerformance(entry.id, entry.defaultPitchNorm);
        btn.classList.add("flash");
        window.setTimeout(() => btn.classList.remove("flash"), 160);
      });
    });

    panel.querySelector('[data-action="play-pause"]')?.addEventListener("click", () => {
      audio.preload(ORCHESTRA_SOUND_CATALOG);
      if (audio.getStatus() === "playing") audio.pause();
      else audio.play();
      render();
    });

    panel.querySelector('[data-action="stop"]')?.addEventListener("click", () => {
      audio.stop();
      render();
    });

    const bpmInput = panel.querySelector<HTMLInputElement>("#orch-bpm");
    bpmInput?.addEventListener("input", () => {
      const bpm = clampBpm(Number(bpmInput.value));
      comp = { ...comp, bpm, updatedAt: Date.now() };
      const label = panel.querySelector("#orch-bpm-val");
      if (label) label.textContent = `${bpm} BPM`;
    });

    const addSelect = panel.querySelector<HTMLSelectElement>("#orch-add-sound");
    addSelect?.addEventListener("change", () => {
      if (!addSelect.value) return;
      comp = addLayerToComposition(comp, addSelect.value);
      render();
    });

    panel.querySelectorAll<HTMLButtonElement>("[data-preview-sound]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const entry = getOrchestraSound(btn.dataset.previewSound!);
        if (!entry) return;
        audio.preload(ORCHESTRA_SOUND_CATALOG);
        audio.playFreeSound(entry, comp.soundMode);
        triggerLivePerformance(entry.id, entry.defaultPitchNorm);
      });
    });

    panel.querySelectorAll<HTMLButtonElement>("[data-mute]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.mute!;
        const layer = comp.layers.find((l) => l.id === id);
        if (!layer) return;
        comp = setLayerMute(comp, id, !layer.muted);
        render();
      });
    });

    panel.querySelectorAll<HTMLButtonElement>("[data-solo]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.solo!;
        const layer = comp.layers.find((l) => l.id === id);
        if (!layer) return;
        comp = setLayerSolo(comp, id, !layer.solo);
        render();
      });
    });

    panel.querySelectorAll<HTMLButtonElement>("[data-remove-layer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        comp = removeLayerFromComposition(comp, btn.dataset.removeLayer!);
        render();
      });
    });

    panel.querySelectorAll<HTMLButtonElement>(".orch-step").forEach((btn) => {
      btn.addEventListener("click", () => {
        const layerId = btn.dataset.layer!;
        const step = Number(btn.dataset.step);
        comp = toggleLayerStep(comp, layerId, step);
        render();
      });
    });

    panel.querySelector('[data-action="save"]')?.addEventListener("click", async () => {
      const nameInput = panel.querySelector<HTMLInputElement>("#orch-name-input");
      const name = (nameInput?.value ?? "").trim() || comp.name;
      comp = { ...comp, name, updatedAt: Date.now() };
      await store.save(comp);
      await refreshSavedList();
    });

    panel.querySelector('[data-action="new"]')?.addEventListener("click", () => {
      audio.stop();
      comp = createDefaultOrchestraComposition(comp.world);
      render();
    });

    panel.querySelectorAll<HTMLButtonElement>("[data-load-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const loaded = await store.load(btn.dataset.loadId!);
        if (!loaded) return;
        audio.stop();
        const worldChanged = loaded.world !== comp.world;
        comp = loaded;
        if (worldChanged) void loadWorld(comp.world);
        render();
      });
    });

    panel.querySelectorAll<HTMLButtonElement>("[data-dup-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await store.duplicate(btn.dataset.dupId!);
        await refreshSavedList();
      });
    });

    panel.querySelectorAll<HTMLButtonElement>("[data-del-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await store.delete(btn.dataset.delId!);
        await refreshSavedList();
      });
    });
  }

  void loadWorld(comp.world);
  void refreshSavedList();
  render();

  return {
    onTap(x, y, _speed, isDrag, width, height): PingResult | null {
      const now = performance.now();
      const xN = width > 0 ? Math.max(0, Math.min(1, x / width)) : 0.5;
      const yN = height > 0 ? Math.max(0, Math.min(1, y / height)) : 0.5;
      audio.preload(ORCHESTRA_SOUND_CATALOG);

      const hit = activeWorld?.tryInteractAt(xN, yN, width, height, now, isDrag) ?? null;
      if (hit) return hit;

      activeWorld?.notifyWaterRipple(xN, yN, now);
      const { baseLatencyMs, outputLatencyMs } = getAudioLatencies();
      return {
        freq: getFrequencyForX(xN),
        scheduledTime: 0,
        schedulingDelayMs: 0,
        baseLatencyMs,
        outputLatencyMs,
      };
    },

    dispose(): void {
      disposed = true;
      audio.dispose();
      activeWorld?.dispose();
      activeWorld = null;
      store.close();
      panel.remove();
      styleEl.remove();
    },
  };
}
