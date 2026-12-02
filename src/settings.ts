/**
 * settings.ts — Versioned user-settings persistence (scale, grid, motion, masterVolume).
 *
 * • Stored under versioned key `ripple_settings_v1`.
 * • Every read/write is wrapped in try/catch for private browsing / blocked storage.
 * • Never written during canvas taps — only when settings explicitly change.
 */

import { CONFIG } from "./config.js";
import { SCALES, DEFAULT_SCALE_ID } from "./scales.js";
import type { MotionPreference } from "./renderer.js";

export const SETTINGS_STORAGE_KEY_V1 = "ripple_settings_v1";

export interface RippleSettings {
  schemaVersion: 1;
  scaleId: string;
  magneticTiming: boolean;
  motionPreference: MotionPreference;
  masterVolume: number;
  muted: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const VALID_MOTION: readonly MotionPreference[] = ["auto", "reduced", "standard"];

export function getDefaultSettings(): RippleSettings {
  return {
    schemaVersion: 1,
    scaleId: DEFAULT_SCALE_ID,
    magneticTiming: CONFIG.timing.magneticEnabledDefault,
    motionPreference: "auto",
    masterVolume: CONFIG.audio.masterGainDefault,
    muted: false,
  };
}

let currentSettings: RippleSettings = getDefaultSettings();

function resolveStorage(override?: StorageLike | null): StorageLike | null {
  if (override !== undefined) return override;
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function sanitizeSettings(raw: unknown): RippleSettings {
  const defaults = getDefaultSettings();
  if (!raw || typeof raw !== "object") return defaults;
  const obj = raw as Record<string, unknown>;

  const scaleId =
    typeof obj.scaleId === "string" && SCALES.some((s) => s.id === obj.scaleId)
      ? obj.scaleId
      : defaults.scaleId;

  const magneticTiming =
    typeof obj.magneticTiming === "boolean" ? obj.magneticTiming : defaults.magneticTiming;

  const motionPreference = VALID_MOTION.includes(obj.motionPreference as MotionPreference)
    ? (obj.motionPreference as MotionPreference)
    : defaults.motionPreference;

  const rawVol = obj.masterVolume;
  const masterVolume =
    typeof rawVol === "number" && Number.isFinite(rawVol)
      ? Math.max(0, Math.min(1, rawVol))
      : defaults.masterVolume;

  const muted = typeof obj.muted === "boolean" ? obj.muted : defaults.muted;

  return {
    schemaVersion: 1,
    scaleId,
    magneticTiming,
    motionPreference,
    masterVolume,
    muted,
  };
}

export function loadSettings(storage?: StorageLike | null): RippleSettings {
  const store = resolveStorage(storage);
  if (!store) {
    currentSettings = getDefaultSettings();
    return { ...currentSettings };
  }
  try {
    const raw = store.getItem(SETTINGS_STORAGE_KEY_V1);
    if (!raw) {
      currentSettings = getDefaultSettings();
      return { ...currentSettings };
    }
    currentSettings = sanitizeSettings(JSON.parse(raw));
  } catch {
    currentSettings = getDefaultSettings();
  }
  return { ...currentSettings };
}

export function saveSettings(
  patch: Partial<Omit<RippleSettings, "schemaVersion">>,
  storage?: StorageLike | null,
): RippleSettings {
  currentSettings = sanitizeSettings({ ...currentSettings, ...patch });
  const store = resolveStorage(storage);
  if (store) {
    try {
      store.setItem(SETTINGS_STORAGE_KEY_V1, JSON.stringify(currentSettings));
    } catch {
      /* private mode / quota exceeded — keep in-memory state */
    }
  }
  return { ...currentSettings };
}

export function getSettings(): Readonly<RippleSettings> {
  return { ...currentSettings };
}
