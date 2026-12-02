// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { CONFIG } from "../src/config";
import { initDebug } from "../src/debug";
import { initFeelTest, recordFeelTestTap, showObservationForm } from "../src/feelTest";
import { getLiveRingCount, initRenderer, spawnRing } from "../src/renderer";

const indexHtml = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");

describe("B2 safe-area & non-wiping debounced resize", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.documentElement.innerHTML = indexHtml;
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("applies env(safe-area-inset-*) padding/offsets to HUD, debug panel, and feel test UI", () => {
    expect(indexHtml).toContain("env(safe-area-inset-top");
    expect(indexHtml).toContain("env(safe-area-inset-right");
    expect(indexHtml).toContain("env(safe-area-inset-bottom");
    expect(indexHtml).toContain("env(safe-area-inset-left");

    window.history.replaceState({}, "", "/?debug=1");
    initDebug();
    const debugPanel = document.getElementById("debug-panel") as HTMLElement;
    expect(debugPanel.style.top).toContain("safe-area-inset-top");
    expect(debugPanel.style.left).toContain("safe-area-inset-left");

    window.history.replaceState({}, "", "/?test=1");
    initFeelTest();
    recordFeelTestTap();
    vi.advanceTimersByTime(120_000);
    const ftBtn = document.getElementById("feeltest-btn") as HTMLElement;
    expect(ftBtn.style.bottom).toContain("safe-area-inset-bottom");
    expect(ftBtn.style.right).toContain("safe-area-inset-right");

    showObservationForm();
    const ftModal = document.getElementById("feeltest-modal") as HTMLElement;
    expect(ftModal.style.paddingTop).toContain("safe-area-inset-top");
    expect(ftModal.style.paddingBottom).toContain("safe-area-inset-bottom");
  });

  it("debounces resize storms, snapshots canvas bitmap, and preserves active rings", () => {
    const canvas = document.createElement("canvas");
    let cw = 400;
    let ch = 600;
    Object.defineProperty(canvas, "clientWidth", { get: () => cw, configurable: true });
    Object.defineProperty(canvas, "clientHeight", { get: () => ch, configurable: true });

    const drawImage = vi.fn();
    const fakeCtx = {
      fillStyle: "",
      fillRect: vi.fn(),
      drawImage,
    } as unknown as CanvasRenderingContext2D;

    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = origCreate(tag);
      if (tag === "canvas") {
        vi.spyOn(el as HTMLCanvasElement, "getContext").mockReturnValue(fakeCtx);
      }
      return el;
    });
    vi.spyOn(canvas, "getContext").mockReturnValue(fakeCtx);

    initRenderer(canvas);
    spawnRing(200, 300, 220);
    expect(getLiveRingCount()).toBeGreaterThanOrEqual(1);
    expect(canvas.width).toBe(400);

    // Resize storm: 3 rapid events within debounce window
    cw = 410;
    window.dispatchEvent(new Event("resize"));
    vi.advanceTimersByTime(50);
    expect(canvas.width).toBe(400); // Not yet resized

    cw = 430;
    window.dispatchEvent(new Event("resize"));
    vi.advanceTimersByTime(50);
    expect(canvas.width).toBe(400);

    cw = 500;
    window.dispatchEvent(new Event("resize"));
    vi.advanceTimersByTime(CONFIG.renderer.resizeDebounceMs);

    expect(canvas.width).toBe(500);
    // Snapshot captured and composited back without wiping active rings
    expect(drawImage).toHaveBeenCalled();
    expect(getLiveRingCount()).toBeGreaterThanOrEqual(1);
  });
});
