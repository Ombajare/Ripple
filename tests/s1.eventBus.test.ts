// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createEventBus, rippleEvents } from "../src/logic/eventBus";
import { initRenderer, spawnRing } from "../src/renderer";

describe("S1 typed event bus decoupling", () => {
  afterEach(() => {
    rippleEvents.clear();
    vi.restoreAllMocks();
  });

  it("delivers typed ringBorn and ringsCrossed events and supports unsubscribe", () => {
    const bus = createEventBus<{
      ringBorn: { id: number; freq: number };
      ringsCrossed: { lowerFreq: number; handled: boolean };
    }>();

    const seen: number[] = [];
    const unsub = bus.on("ringBorn", (e) => seen.push(e.id));
    bus.emit("ringBorn", { id: 1, freq: 220 });
    unsub();
    bus.emit("ringBorn", { id: 2, freq: 330 });

    expect(seen).toEqual([1]);

    bus.on("ringsCrossed", (e) => {
      e.handled = e.lowerFreq > 0;
    });
    const payload = { lowerFreq: 440, handled: false };
    bus.emit("ringsCrossed", payload);
    expect(payload.handled).toBe(true);
  });

  it("renderer.ts has zero imports from audio.ts and emits ringBorn on spawnRing", () => {
    const rendererSrc = fs.readFileSync(path.resolve(__dirname, "../src/renderer.ts"), "utf8");
    expect(rendererSrc).not.toMatch(/from\s+["']\.\/audio(\.js)?["']/);

    const canvas = document.createElement("canvas");
    Object.defineProperty(canvas, "clientWidth", { get: () => 400, configurable: true });
    Object.defineProperty(canvas, "clientHeight", { get: () => 600, configurable: true });
    vi.spyOn(canvas, "getContext").mockReturnValue({
      fillStyle: "",
      fillRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D);

    initRenderer(canvas);
    const bornSpy = vi.fn((e) => {
      e.freq = 392;
    });
    rippleEvents.on("ringBorn", bornSpy);

    spawnRing(200, 300);
    expect(bornSpy).toHaveBeenCalledTimes(1);
    expect(bornSpy.mock.calls[0]?.[0]).toMatchObject({ x: 200, y: 300, xNorm: 0.5, isQuiet: false });
  });
});
