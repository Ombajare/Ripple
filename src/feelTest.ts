/**
 * feelTest.ts — 10-person Feel Test mode (?test or ?test=1).
 *
 * • 2-minute timer starts on each tester's first tap (not page load).
 * • Reactions are multi-select checkboxes with none preselected.
 * • Observation form rebuilds on every open with fresh metrics.
 * • All per-tester state (including timer & prompt button) resets on submit.
 * • Versioned storage (v2) migrates legacy v1 records non-destructively.
 * • CSV cells starting with = + - @ are neutralized before download.
 */

import { isEditableTarget } from "./logic/inputGesture.js";
import {
  FEEL_TEST_STORAGE_KEY_V1,
  FEEL_TEST_STORAGE_KEY_V2,
  migrateFeelTestRecords,
  buildFeelTestCsv,
  type FeelTestObservationV2,
} from "./logic/feelTestLogic.js";

export type FeelTestObservation = FeelTestObservationV2;

let isTestModeActive = false;
let testerReadyTime = performance.now();
let firstTapPerf: number | null = null;
let firstTapMs: number | null = null;
let tapsInFirst30s = 0;
const tapTimestamps: number[] = [];

let twoMinTimerId: number | null = null;
let pastTwoMinutesReached = false;
let playedPastTwoMinutes = false;
let tapsAfterTwoMinutes = 0;

let testHistory: FeelTestObservationV2[] = [];
let formContainerEl: HTMLElement | null = null;
let promptBtnEl: HTMLElement | null = null;
let keyListenerAttached = false;

loadHistory();

// ─── Public API ───────────────────────────────────────────────────────────────

export function initFeelTest(): void {
  if (typeof window === "undefined") return;

  const params = new URLSearchParams(window.location.search);
  const val = params.get("test");
  isTestModeActive = params.has("test") && val !== "0" && val !== "false";

  resetTesterState();
  loadHistory();

  if (!isTestModeActive) return;

  if (!keyListenerAttached) {
    keyListenerAttached = true;
    window.addEventListener("keydown", (e) => {
      if (!isTestModeActive || isEditableTarget(e.target)) return;
      if (e.shiftKey && e.code === "KeyT") {
        showObservationForm();
      }
    });
  }
}

export function isFeelTestMode(): boolean {
  return isTestModeActive;
}

export function recordFeelTestTap(): void {
  if (!isTestModeActive) return;

  const now = performance.now();
  if (firstTapPerf === null) {
    firstTapPerf = now;
    firstTapMs = Math.round(now - testerReadyTime);
    startTwoMinuteTimer();
  }

  tapTimestamps.push(now);
  if (now - firstTapPerf <= 30_000) {
    tapsInFirst30s++;
  }
  if (now - firstTapPerf >= 120_000) {
    playedPastTwoMinutes = true;
    tapsAfterTwoMinutes++;
  }
}

export function getFeelTestHistory(): readonly FeelTestObservationV2[] {
  loadHistory();
  return testHistory;
}

export function downloadFeelTestCSV(): void {
  loadHistory();
  const csvContent = buildFeelTestCsv(testHistory);
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `ripple_feel_test_results_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ─── Hidden Timer & Observation Form ──────────────────────────────────────────

function startTwoMinuteTimer(): void {
  if (twoMinTimerId !== null) clearTimeout(twoMinTimerId);
  twoMinTimerId = window.setTimeout(() => {
    twoMinTimerId = null;
    pastTwoMinutesReached = true;
    if (tapsAfterTwoMinutes > 0) playedPastTwoMinutes = true;
    createPromptButton();
  }, 120_000);
}

function resetTesterState(): void {
  if (twoMinTimerId !== null) {
    clearTimeout(twoMinTimerId);
    twoMinTimerId = null;
  }
  testerReadyTime = performance.now();
  firstTapPerf = null;
  firstTapMs = null;
  tapsInFirst30s = 0;
  tapTimestamps.length = 0;
  pastTwoMinutesReached = false;
  playedPastTwoMinutes = false;
  tapsAfterTwoMinutes = 0;

  if (promptBtnEl) {
    promptBtnEl.remove();
    promptBtnEl = null;
  }
}

function createPromptButton(): void {
  if (promptBtnEl || document.getElementById("feeltest-btn")) return;

  const btn = document.createElement("button");
  btn.id = "feeltest-btn";
  btn.innerHTML = `<span>📋</span> <span>Complete Feel Test</span>`;

  Object.assign(btn.style, {
    position: "fixed",
    bottom: "calc(20px + env(safe-area-inset-bottom, 0px))",
    right: "calc(20px + env(safe-area-inset-right, 0px))",
    background: "rgba(24, 24, 32, 0.85)",
    backdropFilter: "blur(10px)",
    WebkitBackdropFilter: "blur(10px)",
    border: "1px solid rgba(165, 227, 255, 0.4)",
    borderRadius: "9999px",
    color: "#a5e3ff",
    padding: "10px 18px",
    fontSize: "14px",
    fontWeight: "600",
    cursor: "pointer",
    zIndex: "9000",
    boxShadow: "0 6px 20px rgba(0,0,0,0.5)",
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
  });

  btn.addEventListener("pointerdown", (e) => e.stopPropagation());
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    showObservationForm();
  });

  document.body.appendChild(btn);
  promptBtnEl = btn;
}

export function showObservationForm(): void {
  if (formContainerEl) {
    formContainerEl.remove();
    formContainerEl = null;
  }

  loadHistory();
  const totalSec =
    firstTapPerf !== null ? Math.round((performance.now() - firstTapPerf) / 1000) : 0;
  const nextTesterNum = testHistory.length + 1;

  if (pastTwoMinutesReached && tapsAfterTwoMinutes > 0) {
    playedPastTwoMinutes = true;
  }

  const container = document.createElement("div");
  container.id = "feeltest-modal";
  Object.assign(container.style, {
    position: "fixed",
    top: "0",
    left: "0",
    width: "100%",
    height: "100%",
    background: "rgba(0, 0, 0, 0.75)",
    backdropFilter: "blur(8px)",
    WebkitBackdropFilter: "blur(8px)",
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    zIndex: "99999",
    paddingTop: "calc(16px + env(safe-area-inset-top, 0px))",
    paddingRight: "calc(16px + env(safe-area-inset-right, 0px))",
    paddingBottom: "calc(16px + env(safe-area-inset-bottom, 0px))",
    paddingLeft: "calc(16px + env(safe-area-inset-left, 0px))",
    boxSizing: "border-box",
    touchAction: "auto",
    userSelect: "text",
    WebkitUserSelect: "text",
  });

  container.addEventListener("pointerdown", (e) => e.stopPropagation());
  container.addEventListener("click", (e) => e.stopPropagation());

  container.innerHTML = `
    <div style="
      background: #111116;
      border: 1px solid rgba(255, 255, 255, 0.15);
      border-radius: 16px;
      padding: 24px;
      width: 100%;
      max-width: 440px;
      color: #f1f5f9;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      box-shadow: 0 20px 40px rgba(0,0,0,0.8);
    ">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
        <h2 style="margin: 0; font-size: 18px; font-weight: 600; color: #a5e3ff;">📋 Feel Test Observation</h2>
        <button id="ft-close-btn" type="button" aria-label="Close observation form" style="background: none; border: none; color: #cbd5e1; font-size: 18px; cursor: pointer;">✕</button>
      </div>

      <div style="background: rgba(255,255,255,0.04); border-radius: 8px; padding: 12px; margin-bottom: 16px; font-size: 12px; line-height: 1.6;">
        <div style="display: flex; justify-content: space-between;">
          <span style="color: #94a3b8;">Play duration (from 1st tap):</span>
          <span style="font-weight: 600;">${Math.floor(totalSec / 60)}m ${totalSec % 60}s</span>
        </div>
        <div style="display: flex; justify-content: space-between;">
          <span style="color: #94a3b8;">Total taps:</span>
          <span>${tapTimestamps.length}</span>
        </div>
        <div style="display: flex; justify-content: space-between;">
          <span style="color: #94a3b8;">Kept playing past 2 min without prompt:</span>
          <span style="font-weight: 600; color: ${playedPastTwoMinutes ? "#4ade80" : "#f87171"};">
            ${playedPastTwoMinutes ? "YES (" + tapsAfterTwoMinutes + " taps past 2m)" : "NO"}
          </span>
        </div>
      </div>

      <form id="ft-form" style="display: flex; flex-direction: column; gap: 14px;">
        <div>
          <label for="ft-tester-id" style="display: block; font-size: 12px; font-weight: 500; color: #cbd5e1; margin-bottom: 6px;">Tester Identifier:</label>
          <input type="text" id="ft-tester-id" value="Tester #${nextTesterNum}" style="
            width: 100%;
            background: rgba(255,255,255,0.06);
            border: 1px solid rgba(255,255,255,0.18);
            border-radius: 8px;
            padding: 8px 12px;
            color: #fff;
            font-size: 14px;
            box-sizing: border-box;
            outline: none;
            user-select: text;
            -webkit-user-select: text;
          "/>
        </div>

        <div>
          <span style="display: block; font-size: 12px; font-weight: 500; color: #cbd5e1; margin-bottom: 6px;">
            Tester Reactions (select all that apply):
          </span>
          <div style="display: flex; gap: 8px;">
            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; padding: 10px 4px; font-size: 12px; cursor: pointer;">
              <input type="checkbox" name="ft-reaction" value="smiled" style="accent-color: #38bdf8;"/>
              smiled
            </label>
            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; padding: 10px 4px; font-size: 12px; cursor: pointer;">
              <input type="checkbox" name="ft-reaction" value="said one more" style="accent-color: #38bdf8;"/>
              said one more
            </label>
            <label style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; padding: 10px 4px; font-size: 12px; cursor: pointer;">
              <input type="checkbox" name="ft-reaction" value="neither" style="accent-color: #38bdf8;"/>
              neither
            </label>
          </div>
        </div>

        <div>
          <label for="ft-notes" style="display: block; font-size: 12px; font-weight: 500; color: #cbd5e1; margin-bottom: 6px;">
            Optional Qualitative Notes:
          </label>
          <textarea id="ft-notes" rows="3" placeholder="Quotes, physical demeanor, volume changes, comments on harmony..." style="
            width: 100%;
            background: rgba(255,255,255,0.06);
            border: 1px solid rgba(255,255,255,0.18);
            border-radius: 8px;
            padding: 8px 12px;
            color: #fff;
            font-size: 14px;
            font-family: inherit;
            box-sizing: border-box;
            outline: none;
            resize: vertical;
            user-select: text;
            -webkit-user-select: text;
          "></textarea>
        </div>

        <div style="display: flex; gap: 10px; margin-top: 6px;">
          <button type="submit" style="
            flex: 1;
            background: #0284c7;
            color: #fff;
            border: none;
            border-radius: 8px;
            padding: 10px;
            font-size: 14px;
            font-weight: 600;
            cursor: pointer;
          ">💾 Save Record</button>

          <button type="button" id="ft-csv-btn" style="
            background: rgba(255,255,255,0.08);
            color: #e2e8f0;
            border: 1px solid rgba(255,255,255,0.18);
            border-radius: 8px;
            padding: 10px 14px;
            font-size: 14px;
            font-weight: 500;
            cursor: pointer;
          ">📊 CSV Export</button>
        </div>

        <div id="ft-save-msg" style="display: none; font-size: 12px; color: #4ade80; text-align: center; margin-top: 4px;">
          ✓ Observation saved locally! Ready for next tester.
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(container);
  formContainerEl = container;

  document.getElementById("ft-close-btn")?.addEventListener("click", () => {
    container.remove();
    formContainerEl = null;
  });

  document.getElementById("ft-csv-btn")?.addEventListener("click", () => {
    downloadFeelTestCSV();
  });

  document.getElementById("ft-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const testerId =
      (document.getElementById("ft-tester-id") as HTMLInputElement)?.value ||
      `Tester #${nextTesterNum}`;
    const checked = Array.from(
      container.querySelectorAll('input[name="ft-reaction"]:checked'),
    ) as HTMLInputElement[];
    const reactions = checked.map((c) => c.value);
    const notes = (document.getElementById("ft-notes") as HTMLTextAreaElement)?.value || "";

    const record: FeelTestObservationV2 = {
      schemaVersion: 2,
      id: `feeltest_${Date.now()}_${nextTesterNum}`,
      testerId,
      timestampIso: new Date().toISOString(),
      sessionDurationSec: totalSec,
      firstTapMs,
      tapsInFirst30s,
      totalTaps: tapTimestamps.length,
      playedPast2Min: playedPastTwoMinutes,
      tapsPast2Min: tapsAfterTwoMinutes,
      reactions,
      notes,
    };

    testHistory.push(record);
    saveHistory();
    resetTesterState();

    const saveMsg = document.getElementById("ft-save-msg");
    if (saveMsg) saveMsg.style.display = "block";

    window.setTimeout(() => {
      container.remove();
      if (formContainerEl === container) formContainerEl = null;
    }, 800);
  });
}

// ─── Storage Helpers ──────────────────────────────────────────────────────────

function loadHistory(): void {
  try {
    const v2Raw = localStorage.getItem(FEEL_TEST_STORAGE_KEY_V2);
    const v1Raw = localStorage.getItem(FEEL_TEST_STORAGE_KEY_V1);
    testHistory = migrateFeelTestRecords(v2Raw, v1Raw);
  } catch {
    testHistory = [];
  }
}

function saveHistory(): void {
  try {
    localStorage.setItem(FEEL_TEST_STORAGE_KEY_V2, JSON.stringify(testHistory));
  } catch {}
}
