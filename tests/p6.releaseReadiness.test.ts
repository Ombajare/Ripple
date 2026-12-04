// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initStudio } from "../src/studio.js";
import { STUDIO_ONBOARDED_KEY } from "../src/studioOnboarding.js";

describe("Phase 6 — Multi-bar sequencer, onboarding & release readiness", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
  });

  it("navigates across bars, edits notes in Bar 2, and clamps viewedBar when shrinking loop", () => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 400;
    document.body.appendChild(canvas);

    const ctrl = initStudio(canvas);
    const bar = document.getElementById("studio-bar")!;
    const tabs = bar.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    expect(tabs.length).toBe(2); // default 2 bars

    // Switch to Bar 2 and add a note at Step 3 -> stepIndex = 16 + 2 = 18
    tabs[1]!.click();
    const bar2Step3 = bar.querySelector<HTMLButtonElement>('[aria-label="Bar 2 Step 3"]')!;
    bar2Step3.click();

    const track0 = ctrl.getSequencer().tracks[0]!;
    expect(track0.notes.some((n) => n.stepIndex === 18)).toBe(true);

    // Shrink loop to 1 bar -> viewedBar clamps to 0 (Bar 1)
    const barsSelect = bar.querySelector<HTMLSelectElement>('[aria-label="Loop bars"]')!;
    barsSelect.value = "1";
    barsSelect.dispatchEvent(new Event("change"));
    expect(bar.querySelectorAll('[role="tab"]').length).toBe(1);
    expect(bar.querySelector('[aria-label="Bar 1 Step 1"]')).not.toBeNull();

    ctrl.dispose();
  });

  it("shows onboarding on first Studio visit, persists dismissal, and allows revisiting", () => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 400;
    document.body.appendChild(canvas);

    const ctrl = initStudio(canvas);
    const dialog = document.getElementById("studio-onboarding")!;
    expect(dialog.hidden).toBe(false);

    // Dismiss via Got it
    const gotItBtn = dialog.querySelector("button")!;
    gotItBtn.click();
    expect(dialog.hidden).toBe(true);
    expect(localStorage.getItem(STUDIO_ONBOARDED_KEY)).toBe("1");

    // Revisit via ? button
    const guideBtn = document.querySelector<HTMLButtonElement>('[aria-label="Studio Quick Guide"]')!;
    guideBtn.click();
    expect(dialog.hidden).toBe(false);

    ctrl.dispose();
  });
});
