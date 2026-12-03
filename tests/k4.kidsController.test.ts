// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const playInstrument = vi.fn(() => 440);
const playSurprise = vi.fn(() => true);

vi.mock("../src/instruments.js", () => ({ playInstrument, playSurprise }));
vi.mock("../src/audio.js", () => ({
  getAudioLatencies: () => ({ baseLatencyMs: 0, outputLatencyMs: 0 }),
  getFrequencyForX: (x: number) => 220 + x * 440,
  getInstrumentBus: () => ({ ctx: { currentTime: 1 }, out: {}, send: {}, startTime: 1.05 }),
  getMasterVolume: () => 0.5,
  setMasterLowpass: vi.fn(),
  setMasterVolume: vi.fn(),
}));

const indexHtml = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");

describe("K12 kids controller wiring", () => {
  let nowMs = 100_000;
  let rafQueue: FrameRequestCallback[] = [];
  let dispose: (() => void) | null = null;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.innerHTML = indexHtml;
    document.documentElement.classList.add("kids");
    nowMs = 100_000;
    rafQueue = [];
    vi.spyOn(performance, "now").mockImplementation(() => nowMs);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    playInstrument.mockClear();
    playSurprise.mockClear();
  });

  afterEach(() => {
    dispose?.();
    dispose = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function boot() {
    const { initKids } = await import("../src/kids.js");
    const canvas = document.getElementById("canvas") as HTMLCanvasElement;
    const kids = initKids(canvas);
    dispose = () => kids.dispose();
    return kids;
  }

  it("plays a character instrument for a tap and refuses taps that come too fast", async () => {
    const kids = await boot();
    const first = kids.onTap(100, 200, 0, false, 400, 800);
    expect(first).not.toBeNull();
    expect(first!.scheduledTime).toBeCloseTo(1.05, 5);
    expect(playInstrument).toHaveBeenCalledTimes(1);

    nowMs += 50; // a toddler slapping the screen
    expect(kids.onTap(110, 210, 0, false, 400, 800)).toBeNull();
    expect(playInstrument).toHaveBeenCalledTimes(1);

    nowMs += 400;
    expect(kids.onTap(120, 220, 0, false, 400, 800)).not.toBeNull();
    expect(playInstrument).toHaveBeenCalledTimes(2);
  });

  it("brings a surprise sound within nine character taps, and never during drags", async () => {
    const kids = await boot();
    for (let i = 0; i < 40; i++) {
      nowMs += 400;
      kids.onTap(100, 200, 1.2, true, 400, 800); // drags only
    }
    expect(playSurprise).not.toHaveBeenCalled();

    for (let i = 0; i < 9; i++) {
      nowMs += 400;
      kids.onTap(100, 200, 0, false, 400, 800);
    }
    expect(playSurprise).toHaveBeenCalled();
  });

  it("paints the pond, keeps kids settings, and applies the night theme", async () => {
    await boot();
    expect(document.documentElement.style.background).toContain("rgb(10, 78, 110)");
    (document.querySelector('[data-pond="night"]') as HTMLButtonElement).click();
    expect(document.documentElement.style.background).toContain("rgb(0, 0, 0)");
    (document.querySelector('[data-sleep="20"]') as HTMLButtonElement).click();
    expect(JSON.parse(localStorage.getItem("ripple_kids_v1")!)).toMatchObject({ pond: "night", sleepMinutes: 20 });
    expect(document.querySelector('[data-sleep="20"]')!.getAttribute("aria-pressed")).toBe("true");
  });

  it("opens settings only after a full 3-second hold on the parent area", async () => {
    await boot();
    const zone = document.getElementById("parent-zone")!;
    const popover = document.getElementById("settings-popover")!;
    const openedByClick = vi.fn();
    document.getElementById("btn-settings")!.addEventListener("click", () => {
      popover.hidden = false;
      openedByClick();
    });

    const runFrames = () => {
      const q = rafQueue;
      rafQueue = [];
      q.forEach((cb) => cb(nowMs));
    };

    // quick tap: nothing
    zone.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true }));
    nowMs += 300;
    runFrames();
    zone.dispatchEvent(new window.PointerEvent("pointerup", { bubbles: true }));
    nowMs += 5000;
    runFrames();
    expect(openedByClick).not.toHaveBeenCalled();
    expect(document.documentElement.classList.contains("parent-open")).toBe(false);

    // full hold: opens
    zone.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true }));
    for (let i = 0; i < 4; i++) {
      nowMs += 900;
      runFrames();
    }
    expect(openedByClick).toHaveBeenCalledTimes(1);
    expect(document.documentElement.classList.contains("parent-open")).toBe(true);
  });

  it("dims, fades the volume and sleeps at bedtime, ignores touches, and wakes with a parent hold", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    const audio = await import("../src/audio.js");
    const kids = await boot();
    (document.querySelector('[data-sleep="10"]') as HTMLButtonElement).click();
    kids.onTap(100, 200, 0, false, 400, 800); // first touch starts the countdown
    const overlay = document.getElementById("sleep-overlay")!;
    expect(overlay.hidden).toBe(true);

    nowMs += 10 * 60_000 + 12_500; // ten minutes plus half of the dim-down
    vi.advanceTimersByTime(1000);
    expect(overlay.hidden).toBe(false);
    expect(Number(overlay.style.opacity)).toBeGreaterThan(0.3);
    expect(audio.setMasterVolume).toHaveBeenCalled();

    nowMs += 30_000;
    vi.advanceTimersByTime(1000);
    expect(overlay.classList.contains("asleep")).toBe(true);
    expect(overlay.style.opacity).toBe("1");
    playInstrument.mockClear();
    expect(kids.onTap(100, 200, 0, false, 400, 800)).toBeNull();
    expect(playInstrument).not.toHaveBeenCalled();

    // grown-up holds the gear: pond wakes up
    const zone = document.getElementById("parent-zone")!;
    zone.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true }));
    for (let i = 0; i < 4; i++) {
      nowMs += 900;
      const q = rafQueue;
      rafQueue = [];
      q.forEach((cb) => cb(nowMs));
    }
    expect(overlay.classList.contains("asleep")).toBe(false);
    expect(overlay.style.opacity).toBe("0");
    nowMs += 500;
    expect(kids.onTap(100, 200, 0, false, 400, 800)).not.toBeNull();
    vi.useRealTimers();
  });
});
