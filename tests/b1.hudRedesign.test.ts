// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { setupHUD } from "../src/hud";
import {
  closePopover,
  createHudState,
  fadeHudIfIdle,
  isDebugQueryEnabled,
  togglePopover,
  wakeHud,
} from "../src/logic/hudState";
import { getActiveScaleId, getMasterVolume, isMagneticTimingEnabled } from "../src/audio";
import { getMotionPreference } from "../src/renderer";
import { loadSettings } from "../src/settings";
import { initFeelTest, showObservationForm, downloadFeelTestCSV } from "../src/feelTest";

const indexHtml = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");

describe("B1 HUD redesign", () => {
  let cleanup: (() => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    document.documentElement.innerHTML = indexHtml;
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("pure HUD state transitions open/close popover, fade on idle, and wake on interaction", () => {
    let state = createHudState("");
    expect(state.debugVisible).toBe(false);
    expect(state.popoverOpen).toBe(false);
    expect(state.faded).toBe(false);

    state = fadeHudIfIdle(state);
    expect(state.faded).toBe(true);

    state = wakeHud(state);
    expect(state.faded).toBe(false);

    state = togglePopover(state);
    expect(state.popoverOpen).toBe(true);
    // Does not fade while popover is open
    state = fadeHudIfIdle(state);
    expect(state.faded).toBe(false);

    state = closePopover(state);
    expect(state.popoverOpen).toBe(false);
    expect(isDebugQueryEnabled("?debug=1")).toBe(true);
    expect(isDebugQueryEnabled("?test=1")).toBe(false);
  });

  it("renders a single quiet Settings trigger that fades after 3 s and wakes on hover/focus", () => {
    cleanup = setupHUD();

    const btnSettings = document.getElementById("btn-settings") as HTMLButtonElement;
    const popover = document.getElementById("settings-popover") as HTMLElement;
    const btnDebug = document.getElementById("btn-debug") as HTMLElement;
    const badgePerf = document.getElementById("badge-perf") as HTMLElement;
    const badgeSoundOff = document.getElementById("badge-sound-off") as HTMLElement;

    expect(btnSettings).not.toBeNull();
    expect(popover.hidden).toBe(true);
    expect(badgeSoundOff).not.toBeNull();
    // Debug controls hidden without ?debug=1
    expect(btnDebug.style.display).toBe("none");
    expect(badgePerf.style.display).toBe("none");

    expect(btnSettings.classList.contains("faded")).toBe(false);
    vi.advanceTimersByTime(3000);
    expect(btnSettings.classList.contains("faded")).toBe(true);

    btnSettings.dispatchEvent(new Event("pointerenter"));
    expect(btnSettings.classList.contains("faded")).toBe(false);

    vi.advanceTimersByTime(3000);
    expect(btnSettings.classList.contains("faded")).toBe(true);

    btnSettings.dispatchEvent(new Event("focus"));
    expect(btnSettings.classList.contains("faded")).toBe(false);
  });

  it("shows debug button and FPS badge only when ?debug=1 is present", () => {
    window.history.replaceState({}, "", "/?debug=1");
    cleanup = setupHUD();

    const btnDebug = document.getElementById("btn-debug") as HTMLElement;
    const badgePerf = document.getElementById("badge-perf") as HTMLElement;
    expect(btnDebug.style.display).toBe("inline-flex");
    expect(badgePerf.style.display).toBe("inline-flex");
  });

  it("opens popover with plain-language Scale, Rhythm assist, Gentle motion, and Volume slider persisted via B3", () => {
    cleanup = setupHUD();

    const btnSettings = document.getElementById("btn-settings") as HTMLButtonElement;
    const popover = document.getElementById("settings-popover") as HTMLElement;
    btnSettings.click();
    expect(popover.hidden).toBe(false);
    expect(popover.textContent).toContain("Scale");
    expect(popover.textContent).toContain("Rhythm assist");
    expect(popover.textContent).toContain("Gentle motion");

    // Change scale
    const ragaBtn = document.querySelector('[data-scale="raga_bhoopali"]') as HTMLButtonElement;
    ragaBtn.click();
    expect(getActiveScaleId()).toBe("raga_bhoopali");
    expect(ragaBtn.classList.contains("selected")).toBe(true);

    // Change rhythm assist
    const rhythmOffBtn = document.querySelector('[data-rhythm="off"]') as HTMLButtonElement;
    rhythmOffBtn.click();
    expect(isMagneticTimingEnabled()).toBe(false);
    expect(rhythmOffBtn.classList.contains("selected")).toBe(true);

    // Change motion
    const reducedBtn = document.querySelector('[data-motion="reduced"]') as HTMLButtonElement;
    reducedBtn.click();
    expect(getMotionPreference()).toBe("reduced");
    expect(reducedBtn.classList.contains("selected")).toBe(true);

    // Change master volume slider
    const slider = document.getElementById("slider-volume") as HTMLInputElement;
    slider.value = "45";
    slider.dispatchEvent(new Event("input"));
    expect(getMasterVolume()).toBeCloseTo(0.45, 2);
    expect(document.getElementById("label-volume")?.textContent).toBe("45%");

    const saved = loadSettings();
    expect(saved.scaleId).toBe("raga_bhoopali");
    expect(saved.magneticTiming).toBe(false);
    expect(saved.motionPreference).toBe("reduced");
    expect(saved.masterVolume).toBeCloseTo(0.45, 2);
  });

  it("enforces >= 44px touch targets and fits 360px viewport width, and keeps Feel Test CSV export working", () => {
    expect(indexHtml).toContain("min-height: 44px");
    expect(indexHtml).toContain("min-width: 44px");
    expect(indexHtml).toContain("max-width: calc(100vw - 24px)");

    window.history.replaceState({}, "", "/?test=1");
    cleanup = setupHUD();
    initFeelTest();
    showObservationForm();

    const createObjectURL = vi.fn(() => "blob:mock-feeltest");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    // Submit observation form and export CSV
    (document.querySelector('#feeltest-modal input[type="checkbox"]') as HTMLInputElement).checked = true;
    (document.querySelector('#feeltest-modal button[type="submit"]') as HTMLButtonElement).click();
    downloadFeelTestCSV();

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
