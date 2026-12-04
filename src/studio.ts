/**
 * studio.ts — Lazily-loaded Ripple Studio controller (?studio=1).
 *
 * Combines freeform pond play, gesture recording & 16-step quantization,
 * multi-track sequencer playback across all 7 Studio voices, and a minimal
 * non-intrusive playhead/step bar (without redesigning the overall UI).
 */

import {
  getActiveScaleId,
  getAudioTime,
  getFrequencyForX,
  getInstrumentBus,
  playPing,
  setScale,
  type PingResult,
} from "./audio.js";
import { createCompositionStore } from "./compositionStore.js";
import { CONFIG } from "./config.js";
import { playInstrument, setInstrumentMaxVoices } from "./instruments.js";
import { velocityToVolume } from "./logic/audioMath.js";
import { createAutosaveController } from "./logic/autosave.js";
import {
  cloneTracks,
  createNewComposition,
  type CompositionV1,
} from "./logic/composition.js";
import { createGestureRecorder, type StudioVoiceId } from "./logic/recorder.js";
import {
  addNoteToTrack,
  applyQuantizedEventsToTracks,
  createTrack,
  deleteNoteFromTrack,
  duplicateTrack,
  editNoteInTrack,
  nextTrackId,
  removeTrack,
  renameTrack,
  setTrackGain,
  setTrackInstrument,
  STUDIO_VOICES,
  type SequencerTrack,
} from "./logic/sequencerModel.js";
import { instantiateStarterTemplate } from "./logic/starterTemplates.js";
import { SUPPORTED_LOOP_BARS, type LoopBars } from "./logic/transport.js";
import { isReducedMotionActive, spawnRing } from "./renderer.js";
import { createSequencer } from "./sequencer.js";
import { createStudioLibraryUi } from "./studioLibraryUi.js";
import { createStudioOnboarding } from "./studioOnboarding.js";
import {
  DEFAULT_STUDIO_THEME_ID,
  getStudioTheme,
  STUDIO_THEME_IDS,
  STUDIO_THEMES,
  type StudioThemeId,
} from "./logic/studioThemes.js";
import { createStudioVisuals } from "./studioVisuals.js";

export const STUDIO_INSTRUMENT_VOICES_CAP = 24;

export interface StudioController {
  onTap(
    x: number,
    y: number,
    speed: number,
    isDrag: boolean,
    width: number,
    height: number,
  ): PingResult | null;
  getSequencer(): ReturnType<typeof createSequencer>;
  getRecorder(): ReturnType<typeof createGestureRecorder>;
  dispose(): void;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export function initStudio(canvas: HTMLCanvasElement): StudioController {
  setInstrumentMaxVoices(STUDIO_INSTRUMENT_VOICES_CAP);

  const recorder = createGestureRecorder();
  const studioVisuals = createStudioVisuals(canvas, DEFAULT_STUDIO_THEME_ID);
  let activeVoice: StudioVoiceId = "pond_synth";
  let activeTrackIdx = 0;
  let selectedNoteId: string | null = null;
  let viewedBar = 0;
  let playingBar = -1;

  const sequencer = createSequencer({
    getCanvasSize: () => ({ width: canvas.width, height: canvas.height }),
    onNoteTriggered: (ev) => {
      // Quiet ring on sequencer playback so it respects flash rate limiting & reduced motion
      spawnRing(ev.xNorm * canvas.width, ev.yNorm * canvas.height, ev.freq, true);
      studioVisuals.triggerNote(ev);
    },
    onPlayheadUpdate: (pos, state) => {
      renderPlayhead(pos.stepInBar, pos.bar);
      studioVisuals.setPlaying(state.status === "playing");
    },
  });

  const store = createCompositionStore();
  let currentComp: CompositionV1 = createNewComposition({
    scaleId: getActiveScaleId(),
    bpm: sequencer.transport.bpm,
    bars: sequencer.transport.bars,
    tracks: sequencer.tracks,
  });

  function buildSnapshot(): CompositionV1 {
    const theme = getStudioTheme(studioVisuals.getThemeId());
    return {
      ...currentComp,
      updatedAt: Date.now(),
      bpm: sequencer.transport.bpm,
      bars: sequencer.transport.bars,
      scaleId: getActiveScaleId(),
      tracks: cloneTracks(sequencer.tracks),
      visualTheme: {
        themeId: theme.id,
        pondColor: [...theme.pondRgb] as [number, number, number],
      },
    };
  }

  let libraryUi: ReturnType<typeof createStudioLibraryUi> | null = null;

  const autosave = createAutosaveController<CompositionV1>({
    debounceMs: 1200,
    getSnapshot: buildSnapshot,
    saveFn: async (snap) => {
      const saved = await store.save(snap);
      currentComp = saved;
    },
    onStatusChange: (status, err) => {
      libraryUi?.setSaveStatus(status, err);
    },
  });
  // ── Minimal Studio Transport & Step Bar (Studio-only) ─────────────────────
  const bar = document.createElement("div");
  bar.id = "studio-bar";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Ripple Studio Sequencer");
  bar.style.cssText = [
    "position:fixed",
    "left:max(10px,env(safe-area-inset-left))",
    "right:max(10px,env(safe-area-inset-right))",
    "bottom:max(10px,env(safe-area-inset-bottom))",
    "z-index:9",
    "display:flex",
    "flex-direction:column",
    "gap:6px",
    "padding:8px 10px",
    "border-radius:12px",
    "background:rgba(15,23,42,0.88)",
    "backdrop-filter:blur(8px)",
    "color:#e2e8f0",
    "font:12px/1.3 system-ui,sans-serif",
    "max-width:700px",
    "max-height:75vh",
    "overflow-y:auto",
    "margin:0 auto",
    "border:1px solid rgba(148,163,184,0.28)",
    "touch-action:manipulation",
    "user-select:none",
  ].join(";");

  const stopProp = (e: Event) => e.stopPropagation();
  bar.addEventListener("pointerdown", stopProp);
  bar.addEventListener("pointerup", stopProp);
  bar.addEventListener("click", stopProp);

  const controlsRow = document.createElement("div");
  controlsRow.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px;";

  const mkBtn = (label: string, onClick: () => void): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.style.cssText =
      "padding:4px 8px;min-height:28px;border-radius:6px;border:1px solid rgba(148,163,184,0.35);background:#1e293b;color:#f8fafc;cursor:pointer;font-size:12px;";
    b.addEventListener("click", onClick);
    return b;
  };

  const btnPlay = mkBtn("Play", () => {
    if (sequencer.transport.status === "playing") {
      sequencer.pause();
      btnPlay.textContent = "Play";
    } else {
      sequencer.play();
      btnPlay.textContent = "Pause";
    }
  });

  const btnStop = mkBtn("Stop", () => {
    sequencer.stop();
    if (recorder.isRecording()) {
      finishRecording();
    }
    btnPlay.textContent = "Play";
    renderPlayhead(-1, 0);
  });

  const btnRec = mkBtn("Rec", () => {
    if (recorder.isRecording()) {
      finishRecording();
    } else {
      getInstrumentBus();
      const now = getAudioTime();
      recorder.start(now);
      if (sequencer.transport.status !== "playing") {
        sequencer.play();
        btnPlay.textContent = "Pause";
      }
      btnRec.style.background = "#dc2626";
      btnRec.textContent = "Stop Rec";
    }
  });

  const btnClear = mkBtn("Clear", () => {
    const tr = currentTrack();
    tr.notes.length = 0;
    recorder.clear();
    renderSteps();
    autosave.markDirty();
  });

  const bpmLabel = document.createElement("span");
  bpmLabel.textContent = `${sequencer.transport.bpm} BPM`;
  const bpmInput = document.createElement("input");
  bpmInput.type = "range";
  bpmInput.min = "60";
  bpmInput.max = "160";
  bpmInput.value = String(sequencer.transport.bpm);
  bpmInput.setAttribute("aria-label", "Tempo BPM");
  bpmInput.style.width = "74px";
  bpmInput.addEventListener("input", () => {
    const next = Number(bpmInput.value);
    sequencer.setBpm(next);
    bpmLabel.textContent = `${sequencer.transport.bpm} BPM`;
    autosave.markDirty();
  });

  const barsSelect = document.createElement("select");
  barsSelect.setAttribute("aria-label", "Loop bars");
  barsSelect.style.cssText = "background:#1e293b;color:#f8fafc;border:1px solid rgba(148,163,184,0.35);border-radius:6px;padding:3px 6px;";
  for (const b of SUPPORTED_LOOP_BARS) {
    const opt = document.createElement("option");
    opt.value = String(b);
    opt.textContent = `${b} bar${b > 1 ? "s" : ""}`;
    if (b === sequencer.transport.bars) opt.selected = true;
    barsSelect.appendChild(opt);
  }
  barsSelect.addEventListener("change", () => {
    const nextBars = Number(barsSelect.value) as LoopBars;
    sequencer.setBars(nextBars);
    if (viewedBar >= nextBars) viewedBar = nextBars - 1;
    renderBarTabs();
    renderSteps();
    autosave.markDirty();
  });

  const voiceSelect = document.createElement("select");
  voiceSelect.setAttribute("aria-label", "Active voice");
  voiceSelect.style.cssText = "background:#1e293b;color:#f8fafc;border:1px solid rgba(148,163,184,0.35);border-radius:6px;padding:3px 6px;";
  for (const v of STUDIO_VOICES) {
    const opt = document.createElement("option");
    opt.value = v;
    opt.textContent = v;
    if (v === activeVoice) opt.selected = true;
    voiceSelect.appendChild(opt);
  }
  voiceSelect.addEventListener("change", () => {
    activeVoice = voiceSelect.value as StudioVoiceId;
    const tr = currentTrack();
    setTrackInstrument(tr, activeVoice);
    syncTrackControls();
    renderSteps();
    autosave.markDirty();
  });

  const btnMute = mkBtn("Mute", () => {
    const tr = currentTrack();
    tr.muted = !tr.muted;
    syncTrackControls();
    autosave.markDirty();
  });
  const btnSolo = mkBtn("Solo", () => {
    const tr = currentTrack();
    tr.solo = !tr.solo;
    syncTrackControls();
    autosave.markDirty();
  });

  const themeSelect = document.createElement("select");
  themeSelect.setAttribute("aria-label", "Visual theme");
  themeSelect.style.cssText = "background:#1e293b;color:#f8fafc;border:1px solid rgba(148,163,184,0.35);border-radius:6px;padding:3px 6px;";
  for (const tid of STUDIO_THEME_IDS) {
    const opt = document.createElement("option");
    opt.value = tid;
    opt.textContent = STUDIO_THEMES[tid].name;
    if (tid === studioVisuals.getThemeId()) opt.selected = true;
    themeSelect.appendChild(opt);
  }
  themeSelect.addEventListener("change", () => {
    const nextTheme = themeSelect.value as StudioThemeId;
    studioVisuals.setTheme(nextTheme);
    autosave.markDirty();
  });

  const btnGuide = mkBtn("?", () => {
    onboarding.toggle();
  });
  btnGuide.setAttribute("aria-label", "Studio Quick Guide");
  btnGuide.title = "Studio Quick Guide";

  controlsRow.append(
    btnPlay,
    btnStop,
    btnRec,
    btnClear,
    bpmInput,
    bpmLabel,
    barsSelect,
    voiceSelect,
    btnMute,
    btnSolo,
    themeSelect,
    btnGuide,
  );

  // Track management row
  const trackRow = document.createElement("div");
  trackRow.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:5px;";

  const trackSelect = document.createElement("select");
  trackSelect.setAttribute("aria-label", "Active track");
  trackSelect.style.cssText =
    "background:#1e293b;color:#f8fafc;border:1px solid rgba(148,163,184,0.35);border-radius:6px;padding:3px 6px;max-width:160px;";
  trackSelect.addEventListener("change", () => {
    activeTrackIdx = Math.max(0, Math.min(sequencer.tracks.length - 1, Number(trackSelect.value)));
    selectedNoteId = null;
    syncTrackControls();
    renderSteps();
    renderNoteInspector();
  });

  const trackVolInput = document.createElement("input");
  trackVolInput.type = "range";
  trackVolInput.min = "0";
  trackVolInput.max = "100";
  trackVolInput.value = "100";
  trackVolInput.setAttribute("aria-label", "Track volume");
  trackVolInput.style.width = "58px";
  trackVolInput.addEventListener("input", () => {
    setTrackGain(currentTrack(), Number(trackVolInput.value) / 100);
    autosave.markDirty();
  });

  const btnRenameTrack = mkBtn("Ren Trk", () => {
    const tr = currentTrack();
    const input = document.createElement("input");
    input.type = "text";
    input.value = tr.name;
    input.maxLength = 32;
    input.style.cssText =
      "width:120px;background:#0f172a;color:#f8fafc;border:1px solid #38bdf8;border-radius:4px;padding:2px 5px;font-size:11px;";
    let done = false;
    const commit = () => {
      if (done) return;
      done = true;
      renameTrack(tr, input.value);
      input.replaceWith(trackSelect);
      syncTrackControls();
      autosave.markDirty();
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commit();
      } else if (e.key === "Escape") {
        done = true;
        input.replaceWith(trackSelect);
      }
    });
    input.addEventListener("blur", commit);
    trackSelect.replaceWith(input);
    input.focus();
    input.select();
  });

  const btnAddTrack = mkBtn("+ Track", () => {
    const t = createTrack(nextTrackId(), activeVoice);
    sequencer.tracks.push(t);
    activeTrackIdx = sequencer.tracks.length - 1;
    selectedNoteId = null;
    syncTrackControls();
    renderSteps();
    renderNoteInspector();
    autosave.markDirty();
  });

  const btnDupTrack = mkBtn("Dup Trk", () => {
    const copy = duplicateTrack(sequencer.tracks, currentTrack().id);
    if (copy) {
      activeTrackIdx = sequencer.tracks.indexOf(copy);
      selectedNoteId = null;
      syncTrackControls();
      renderSteps();
      renderNoteInspector();
      autosave.markDirty();
    }
  });

  const btnDelTrack = mkBtn("Del Trk", () => {
    if (removeTrack(sequencer.tracks, currentTrack().id)) {
      activeTrackIdx = Math.max(0, Math.min(activeTrackIdx, sequencer.tracks.length - 1));
      selectedNoteId = null;
      syncTrackControls();
      renderSteps();
      renderNoteInspector();
      autosave.markDirty();
    }
  });

  trackRow.append(trackSelect, trackVolInput, btnRenameTrack, btnAddTrack, btnDupTrack, btnDelTrack);

  // Multi-bar navigation row
  const barTabsRow = document.createElement("div");
  barTabsRow.setAttribute("role", "tablist");
  barTabsRow.setAttribute("aria-label", "Loop bars navigation");
  barTabsRow.style.cssText = "display:flex;align-items:center;gap:4px;";

  const stepsRow = document.createElement("div");
  stepsRow.style.cssText = "display:grid;grid-template-columns:repeat(16,minmax(0,1fr));gap:3px;";

  const stepCells: HTMLButtonElement[] = [];
  for (let i = 0; i < 16; i++) {
    const cell = document.createElement("button");
    cell.type = "button";
    cell.setAttribute("aria-label", `Step ${i + 1}`);
    cell.style.cssText =
      "min-height:26px;border-radius:4px;border:1px solid rgba(148,163,184,0.28);background:rgba(30,41,59,0.75);cursor:pointer;padding:0;";
    cell.addEventListener("click", () => {
      const tr = currentTrack();
      const targetStep = viewedBar * 16 + i;
      const existing = tr.notes.find((n) => n.stepIndex === targetStep);
      if (existing) {
        if (selectedNoteId === existing.id) {
          deleteNoteFromTrack(tr, existing.id);
          selectedNoteId = null;
          autosave.markDirty();
        } else {
          selectedNoteId = existing.id;
        }
      } else {
        const added = addNoteToTrack(tr, {
          stepIndex: targetStep,
          xNorm: (i % 8) / 7,
          yNorm: 0.45,
          velocity: 0.75,
          gateSteps: 1,
        });
        selectedNoteId = added.id;
        autosave.markDirty();
      }
      renderSteps();
      renderNoteInspector();
    });
    stepCells.push(cell);
    stepsRow.appendChild(cell);
  }

  // Note inspector row (shown when an existing note is selected)
  const noteRow = document.createElement("div");
  noteRow.hidden = true;
  noteRow.style.cssText =
    "display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:11px;color:#cbd5e1;padding-top:2px;";

  const notePitchInput = document.createElement("input");
  notePitchInput.type = "range";
  notePitchInput.min = "0";
  notePitchInput.max = "100";
  notePitchInput.setAttribute("aria-label", "Note pitch");
  notePitchInput.style.width = "64px";

  const noteVelInput = document.createElement("input");
  noteVelInput.type = "range";
  noteVelInput.min = "10";
  noteVelInput.max = "100";
  noteVelInput.setAttribute("aria-label", "Note velocity");
  noteVelInput.style.width = "54px";

  const noteGateSelect = document.createElement("select");
  noteGateSelect.setAttribute("aria-label", "Note gate steps");
  noteGateSelect.style.cssText =
    "background:#1e293b;color:#f8fafc;border:1px solid rgba(148,163,184,0.35);border-radius:4px;padding:2px 4px;font-size:11px;";
  for (const g of [1, 2, 3, 4]) {
    const opt = document.createElement("option");
    opt.value = String(g);
    opt.textContent = `${g} step${g > 1 ? "s" : ""}`;
    noteGateSelect.appendChild(opt);
  }

  const btnDelNote = mkBtn("Delete Note", () => {
    if (!selectedNoteId) return;
    if (deleteNoteFromTrack(currentTrack(), selectedNoteId)) {
      selectedNoteId = null;
      renderSteps();
      renderNoteInspector();
      autosave.markDirty();
    }
  });

  notePitchInput.addEventListener("input", () => {
    if (!selectedNoteId) return;
    editNoteInTrack(currentTrack(), selectedNoteId, { xNorm: Number(notePitchInput.value) / 100 });
    autosave.markDirty();
  });
  noteVelInput.addEventListener("input", () => {
    if (!selectedNoteId) return;
    editNoteInTrack(currentTrack(), selectedNoteId, { velocity: Number(noteVelInput.value) / 100 });
    autosave.markDirty();
  });
  noteGateSelect.addEventListener("change", () => {
    if (!selectedNoteId) return;
    editNoteInTrack(currentTrack(), selectedNoteId, { gateSteps: Number(noteGateSelect.value) });
    autosave.markDirty();
  });

  noteRow.append(
    document.createTextNode("Note Pitch:"),
    notePitchInput,
    document.createTextNode("Vel:"),
    noteVelInput,
    document.createTextNode("Len:"),
    noteGateSelect,
    btnDelNote,
  );

  bar.append(controlsRow, trackRow, barTabsRow, stepsRow, noteRow);
  document.body.appendChild(bar);
  const onboarding = createStudioOnboarding(bar);

  function currentTrack(): SequencerTrack {
    return sequencer.tracks[activeTrackIdx] ?? sequencer.tracks[0]!;
  }

  function syncTrackControls(): void {
    const tr = currentTrack();
    activeVoice = tr.instrumentId;
    voiceSelect.value = tr.instrumentId;
    trackVolInput.value = String(Math.round(tr.gain * 100));
    btnMute.style.background = tr.muted ? "#b45309" : "#1e293b";
    btnSolo.style.background = tr.solo ? "#0284c7" : "#1e293b";
    btnDelTrack.disabled = sequencer.tracks.length <= 1;

    trackSelect.innerHTML = "";
    sequencer.tracks.forEach((t, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx);
      const flags = `${t.muted ? " [M]" : ""}${t.solo ? " [S]" : ""}`;
      opt.textContent = `${idx + 1}. ${t.name} (${t.instrumentId})${flags}`;
      if (idx === activeTrackIdx) opt.selected = true;
      trackSelect.appendChild(opt);
    });
  }

  function renderNoteInspector(): void {
    const note = selectedNoteId ? currentTrack().notes.find((n) => n.id === selectedNoteId) : null;
    if (!note) {
      noteRow.hidden = true;
      return;
    }
    noteRow.hidden = false;
    notePitchInput.value = String(Math.round(note.xNorm * 100));
    noteVelInput.value = String(Math.round(note.velocity * 100));
    noteGateSelect.value = String(Math.min(4, Math.max(1, note.gateSteps)));
  }

  function renderBarTabs(): void {
    const bars = sequencer.transport.bars;
    barTabsRow.innerHTML = "";
    for (let b = 0; b < bars; b++) {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(b === viewedBar));
      tab.textContent = `Bar ${b + 1}`;
      const isViewing = b === viewedBar;
      const isPlayingHere = b === playingBar && sequencer.transport.status === "playing";
      tab.style.cssText = [
        "padding:3px 9px",
        "min-height:26px",
        "border-radius:6px",
        "font-size:11px",
        "cursor:pointer",
        `background:${isViewing ? "#0284c7" : "#1e293b"}`,
        "color:#f8fafc",
        `border:${isPlayingHere ? "1px solid #fde047" : "1px solid rgba(148,163,184,0.3)"}`,
      ].join(";");
      tab.addEventListener("click", () => {
        viewedBar = b;
        selectedNoteId = null;
        renderBarTabs();
        renderSteps();
        renderNoteInspector();
      });
      barTabsRow.appendChild(tab);
    }
  }

  function renderSteps(): void {
    const tr = currentTrack();
    const barOffset = viewedBar * 16;
    const selectedNote = selectedNoteId ? tr.notes.find((n) => n.id === selectedNoteId) : null;
    const activeSteps = new Set(
      tr.notes
        .filter((n) => n.stepIndex >= barOffset && n.stepIndex < barOffset + 16)
        .map((n) => n.stepIndex - barOffset),
    );
    for (let i = 0; i < 16; i++) {
      const hasNote = activeSteps.has(i);
      const isSelected =
        selectedNote &&
        selectedNote.stepIndex >= barOffset &&
        selectedNote.stepIndex < barOffset + 16
          ? selectedNote.stepIndex - barOffset === i
          : false;
      stepCells[i]!.setAttribute("aria-label", `Bar ${viewedBar + 1} Step ${i + 1}`);
      stepCells[i]!.style.background = isSelected
        ? "#a78bfa"
        : hasNote
          ? "#38bdf8"
          : "rgba(30,41,59,0.75)";
    }
  }

  function renderPlayhead(stepInBar: number, barIdx: number): void {
    const reduced = isReducedMotionActive();
    if (playingBar !== barIdx) {
      playingBar = barIdx;
      renderBarTabs();
    }
    const showInViewedBar =
      sequencer.transport.status === "playing" && barIdx === viewedBar;
    for (let i = 0; i < 16; i++) {
      const isCurrent = showInViewedBar && i === stepInBar;
      stepCells[i]!.style.outline = isCurrent
        ? reduced
          ? "2px solid #f8fafc"
          : "2px solid #fde047"
        : "none";
    }
  }

  function finishRecording(): void {
    recorder.stop();
    const quantized = recorder.toQuantizedSteps({
      bpm: sequencer.transport.bpm,
      bars: sequencer.transport.bars,
    });
    applyQuantizedEventsToTracks(sequencer.tracks, quantized);
    btnRec.style.background = "#1e293b";
    btnRec.textContent = "Rec";
    renderSteps();
    if (quantized.length > 0) autosave.markDirty();
  }

  function applyComposition(comp: CompositionV1): void {
    sequencer.stop();
    btnPlay.textContent = "Play";
    currentComp = comp;
    sequencer.setBpm(comp.bpm);
    sequencer.setBars(comp.bars);
    setScale(comp.scaleId);
    const themeId = comp.visualTheme.themeId ?? DEFAULT_STUDIO_THEME_ID;
    studioVisuals.setTheme(themeId);
    themeSelect.value = themeId;

    sequencer.tracks.length = 0;
    for (const t of cloneTracks(comp.tracks)) {
      sequencer.tracks.push(t);
    }
    bpmInput.value = String(comp.bpm);
    bpmLabel.textContent = `${comp.bpm} BPM`;
    barsSelect.value = String(comp.bars);
    activeTrackIdx = 0;
    selectedNoteId = null;
    viewedBar = 0;
    playingBar = -1;
    libraryUi?.setCompositionName(comp.name);
    syncTrackControls();
    renderBarTabs();
    renderSteps();
    renderNoteInspector();
    autosave.markSavedClean();
  }

  libraryUi = createStudioLibraryUi(bar, {
    listCompositions: () => store.list(),
    onSave: async () => {
      autosave.markDirty();
      await autosave.flushNow();
      await libraryUi?.refreshList();
    },
    onNew: async () => {
      if (autosave.hasUnsavedChanges()) await autosave.flushNow();
      const fresh = createNewComposition({ scaleId: getActiveScaleId() });
      try {
        const saved = await store.save(fresh);
        applyComposition(saved);
      } catch (err) {
        applyComposition(fresh);
        libraryUi?.setSaveStatus("error", err instanceof Error ? err.message : "Save failed");
      }
    },
    onOpenStarter: async (templateId) => {
      if (autosave.hasUnsavedChanges()) await autosave.flushNow();
      const copy = instantiateStarterTemplate(templateId);
      if (!copy) return;
      try {
        const saved = await store.save(copy);
        applyComposition(saved);
      } catch (err) {
        applyComposition(copy);
        libraryUi?.setSaveStatus("error", err instanceof Error ? err.message : "Save failed");
      }
    },
    onOpen: async (id) => {
      if (autosave.hasUnsavedChanges()) await autosave.flushNow();
      const loaded = await store.load(id);
      if (loaded) {
        await store.setLastOpenedId(loaded.id);
        applyComposition(loaded);
      }
    },
    onRename: async (id, nextName) => {
      if (id === currentComp.id && autosave.hasUnsavedChanges()) {
        await autosave.flushNow();
      }
      const target = id === currentComp.id ? buildSnapshot() : await store.load(id);
      if (!target) return;
      target.name = nextName;
      target.updatedAt = Date.now();
      const saved = await store.save(target);
      if (id === currentComp.id) {
        currentComp = saved;
        libraryUi?.setCompositionName(saved.name);
        autosave.markSavedClean();
      }
    },
    onDuplicate: async (id) => {
      if (id === currentComp.id && autosave.hasUnsavedChanges()) await autosave.flushNow();
      await store.duplicate(id);
    },
    onDelete: async (id) => {
      await store.delete(id);
      if (id === currentComp.id) {
        const remaining = await store.list();
        const next = remaining[0] ? await store.load(remaining[0].id) : null;
        applyComposition(next ?? createNewComposition({ scaleId: getActiveScaleId() }));
      }
    },
  });

  // Restore last opened composition on Studio startup
  void (async () => {
    try {
      const lastId = await store.getLastOpenedId();
      if (lastId) {
        const restored = await store.load(lastId);
        if (restored) {
          applyComposition(restored);
          return;
        }
      }
      const list = await store.list();
      if (list[0]) {
        const latest = await store.load(list[0].id);
        if (latest) applyComposition(latest);
      }
    } catch {
      /* IndexedDB unavailable (e.g. private browsing) — continue in-memory */
    }
  })();

  const onHudScaleClick = (e: Event) => {
    const target = e.target;
    if (!(target instanceof Element) || !target.closest("[data-scale]")) return;
    queueMicrotask(() => {
      if (getActiveScaleId() !== currentComp.scaleId) {
        autosave.markDirty();
      }
    });
  };
  const groupScaleEl = document.getElementById("group-scale");
  groupScaleEl?.addEventListener("click", onHudScaleClick);

  const onVisibilityOrHide = () => {
    if (document.visibilityState === "hidden" && autosave.hasUnsavedChanges()) {
      void autosave.flushNow();
    }
  };
  document.addEventListener("visibilitychange", onVisibilityOrHide);
  window.addEventListener("pagehide", onVisibilityOrHide);

  syncTrackControls();
  renderBarTabs();
  renderSteps();
  renderNoteInspector();

  return {
    onTap(x, y, speed, isDrag, width, height): PingResult | null {
      const xN = clamp01(width > 0 ? x / width : 0.5);
      const yN = clamp01(height > 0 ? y / height : 0.5);
      const freq = getFrequencyForX(xN);
      const vol = velocityToVolume(
        speed,
        isDrag,
        CONFIG.audio.volumeMin,
        CONFIG.audio.volumeDefault,
        CONFIG.audio.volumeMax,
        CONFIG.audio.dragSpeedFloor,
        CONFIG.audio.dragSpeedCeiling,
      );

      let ping: PingResult | null = null;
      if (activeVoice === "pond_synth") {
        ping = playPing(x, y, width, height, speed, 1.0, isDrag);
      } else {
        const bus = getInstrumentBus();
        if (bus) {
          const reverbWet = lerp(CONFIG.audio.reverbWetTop, CONFIG.audio.reverbWetBottom, yN);
          const playedFreq = playInstrument(bus, activeVoice, freq, vol, reverbWet);
          if (playedFreq !== null) {
            ping = {
              freq: playedFreq,
              scheduledTime: bus.startTime,
              schedulingDelayMs: 0,
              baseLatencyMs: 0,
              outputLatencyMs: 0,
            };
          }
        }
      }

      if (ping) {
        studioVisuals.triggerNote({
          xNorm: xN,
          yNorm: yN,
          freq: ping.freq,
          velocity: vol,
          instrumentId: activeVoice,
        });
      }

      if (recorder.isRecording() && ping) {
        recorder.record({
          instrumentId: activeVoice,
          xNorm: xN,
          yNorm: yN,
          freq: ping.freq,
          scaleId: getActiveScaleId(),
          velocity: vol,
          startAudioTime: ping.scheduledTime,
        });
      }

      return ping;
    },

    getSequencer: () => sequencer,
    getRecorder: () => recorder,

    dispose(): void {
      groupScaleEl?.removeEventListener("click", onHudScaleClick);
      document.removeEventListener("visibilitychange", onVisibilityOrHide);
      window.removeEventListener("pagehide", onVisibilityOrHide);
      if (autosave.hasUnsavedChanges()) void autosave.flushNow();
      autosave.dispose();
      libraryUi?.dispose();
      store.close();
      studioVisuals.dispose();
      sequencer.dispose();
      bar.remove();
    },
  };
}
