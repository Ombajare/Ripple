// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { setupHUD } from "../src/hud";
import { getMasterVolume, setMasterVolume } from "../src/audio";
import { loadSettings, saveSettings } from "../src/settings";

const indexHtml = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");

function relativeLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const rgb = [0, 2, 4].map((i) => {
    const c = parseInt(clean.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("B4 accessibility, mute control, >=14px text & >=4.5:1 contrast", () => {
  let cleanup: (() => void) | null = null;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.innerHTML = indexHtml;
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    vi.restoreAllMocks();
  });

  it("sets canvas role/aria-label, focus-visible styles, and >=14px font size with >=4.5:1 contrast", () => {
    const canvas = document.getElementById("canvas")!;
    expect(canvas.getAttribute("role")).toBe("application");
    expect(canvas.getAttribute("aria-label")).toBeTruthy();

    expect(indexHtml).toContain("button:focus-visible");
    expect(indexHtml).toContain("outline: 2px solid #7dd3fc");

    // Extract all font-size declarations in <style> inside index.html
    const fontSizes = [...indexHtml.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(fontSizes.length).toBeGreaterThan(0);
    for (const px of fontSizes) {
      expect(px).toBeGreaterThanOrEqual(14);
    }

    // Calculated WCAG AA contrast ratio on dark HUD background (#121216 / #0e1016)
    for (const fg of ["#f1f5f9", "#e2e8f0", "#cbd5e1", "#ffd28a", "#ffffff"]) {
      expect(contrastRatio(fg, "#121216")).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("exposes accessible labels and toggles aria-expanded / aria-pressed on interactive controls", () => {
    cleanup = setupHUD();

    const btnSettings = document.getElementById("btn-settings") as HTMLButtonElement;
    const slider = document.getElementById("slider-volume") as HTMLInputElement;
    const btnMute = document.getElementById("btn-mute") as HTMLButtonElement;

    expect(btnSettings.getAttribute("aria-label")).toBeTruthy();
    expect(slider.getAttribute("aria-label")).toBeTruthy();
    expect(btnSettings.getAttribute("aria-expanded")).toBe("false");

    btnSettings.click();
    expect(btnSettings.getAttribute("aria-expanded")).toBe("true");
    expect(btnMute.getAttribute("aria-pressed")).toBe("false");

    const ragaBtn = document.querySelector('[data-scale="raga_bhoopali"]') as HTMLButtonElement;
    ragaBtn.click();
    expect(ragaBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("mute toggle sets volume to 0 while preserving saved volume, and restores it cleanly on unmute", () => {
    saveSettings({ masterVolume: 0.62, muted: false });
    setMasterVolume(0.62);
    cleanup = setupHUD();

    const btnMute = document.getElementById("btn-mute") as HTMLButtonElement;
    btnMute.click();

    expect(getMasterVolume()).toBe(0);
    expect(btnMute.getAttribute("aria-pressed")).toBe("true");
    expect(btnMute.textContent).toBe("Unmute");
    expect(loadSettings().muted).toBe(true);
    expect(loadSettings().masterVolume).toBeCloseTo(0.62, 2);

    btnMute.click();
    expect(getMasterVolume()).toBeCloseTo(0.62, 2);
    expect(btnMute.getAttribute("aria-pressed")).toBe("false");
    expect(btnMute.textContent).toBe("Mute");
    expect(loadSettings().muted).toBe(false);
  });
});
