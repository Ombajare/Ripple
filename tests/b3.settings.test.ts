// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  SETTINGS_STORAGE_KEY_V1,
  loadSettings,
  saveSettings,
  getDefaultSettings,
  type StorageLike,
} from "../src/settings.js";
import { attachInput } from "../src/input.js";

describe("Task B3 — versioned settings persistence & private-mode fallback", () => {
  afterEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("persists scale, magneticTiming, motionPreference, and masterVolume under ripple_settings_v1", () => {
    const map = new Map<string, string>();
    const mockStorage: StorageLike = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => void map.set(k, v),
    };

    expect(loadSettings(mockStorage)).toEqual(getDefaultSettings());

    saveSettings(
      {
        scaleId: "hirajoshi",
        magneticTiming: false,
        motionPreference: "reduced",
        masterVolume: 0.45,
      },
      mockStorage,
    );

    // Simulate reload reading from same storage
    const reloaded = loadSettings(mockStorage);
    expect(reloaded).toEqual({
      schemaVersion: 1,
      scaleId: "hirajoshi",
      magneticTiming: false,
      motionPreference: "reduced",
      masterVolume: 0.45,
      muted: false,
    });
  });

  it("falls back safely to defaults on missing, corrupt, invalid, or throwing storage", () => {
    const defaults = getDefaultSettings();

    // Corrupt JSON
    const corrupt: StorageLike = {
      getItem: () => "{not-valid-json",
      setItem: () => {},
    };
    expect(loadSettings(corrupt)).toEqual(defaults);

    // Partially invalid fields sanitized
    const partialInvalid: StorageLike = {
      getItem: () =>
        JSON.stringify({
          schemaVersion: 1,
          scaleId: "unknown_scale",
          magneticTiming: "yes",
          motionPreference: "warp",
          masterVolume: 5,
        }),
      setItem: () => {},
    };
    expect(loadSettings(partialInvalid)).toEqual({
      ...defaults,
      masterVolume: 1, // clamped to [0, 1]
    });

    // Throwing storage (Safari private mode / blocked cookies/storage)
    const throwing: StorageLike = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(() => loadSettings(throwing)).not.toThrow();
    expect(loadSettings(throwing)).toEqual(defaults);
    expect(() => saveSettings({ scaleId: "blues" }, throwing)).not.toThrow();
  });

  it("performs zero settings storage writes during canvas taps", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 800;
    canvas.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 400, height: 800, right: 400, bottom: 800, x: 0, y: 0, toJSON: () => {} }) as DOMRect;
    if (!canvas.setPointerCapture) canvas.setPointerCapture = vi.fn();
    document.body.appendChild(canvas);

    const cleanup = attachInput(canvas, () => {
      // Simulates tap path: settings are not touched on tap
    });
    canvas.dispatchEvent(
      new window.PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "touch",
        clientX: 100,
        clientY: 200,
      }),
    );

    const settingsWrites = setItemSpy.mock.calls.filter(([k]) => k === SETTINGS_STORAGE_KEY_V1);
    expect(settingsWrites).toHaveLength(0);
    cleanup();
  });
});
