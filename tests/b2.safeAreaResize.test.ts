// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { initRenderer } from "../src/renderer";

const indexHtml = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");

describe("B2 safe-area & resize (pin current behaviour)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("currently lacks env(safe-area-inset-*) on HUD and resizes canvas immediately on every resize event", () => {
    expect(indexHtml).not.toContain("safe-area-inset");

    const canvas = document.createElement("canvas");
    let cw = 400;
    let ch = 600;
    Object.defineProperty(canvas, "clientWidth", { get: () => cw, configurable: true });
    Object.defineProperty(canvas, "clientHeight", { get: () => ch, configurable: true });

    const fakeCtx = {
      fillStyle: "",
      fillRect: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(canvas, "getContext").mockReturnValue(fakeCtx);

    initRenderer(canvas);
    expect(canvas.width).toBe(400);

    cw = 420;
    window.dispatchEvent(new Event("resize"));
    // Currently resizes immediately without debounce
    expect(canvas.width).toBe(420);
  });
});
