/**
 * kidsSettings.ts — Parent-controlled Kids Edition settings (pond theme, bedtime timer).
 * Stored under its own versioned key so the original settings schema is untouched.
 * Every read/write is wrapped in try/catch for private browsing / blocked storage.
 */

export const KIDS_SETTINGS_KEY_V1 = "ripple_kids_v1";

export type PondTheme = "day" | "night";
export type KidsWorld = "pond" | "sky" | "underwater";
export const SLEEP_CHOICES: readonly number[] = [0, 10, 20, 30, 45, 60];

export interface KidsSettings {
  schemaVersion: 1;
  pond: PondTheme;
  world: KidsWorld;
  /** Bedtime timer in minutes; 0 = off. */
  sleepMinutes: number;
}

export function getDefaultKidsSettings(): KidsSettings {
  return { schemaVersion: 1, pond: "day", world: "pond", sleepMinutes: 0 };
}

export function sanitizeKidsSettings(raw: unknown): KidsSettings {
  const d = getDefaultKidsSettings();
  if (!raw || typeof raw !== "object") return d;
  const o = raw as Record<string, unknown>;
  const pond: PondTheme = o.pond === "night" || o.pond === "day" ? o.pond : d.pond;
  const world: KidsWorld =
    o.world === "sky" || o.world === "pond" || o.world === "underwater" ? o.world : d.world;
  const sleepMinutes =
    typeof o.sleepMinutes === "number" && SLEEP_CHOICES.includes(o.sleepMinutes)
      ? o.sleepMinutes
      : d.sleepMinutes;
  return { schemaVersion: 1, pond, world, sleepMinutes };
}

function storage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadKidsSettings(): KidsSettings {
  const s = storage();
  if (!s) return getDefaultKidsSettings();
  try {
    const raw = s.getItem(KIDS_SETTINGS_KEY_V1);
    return raw ? sanitizeKidsSettings(JSON.parse(raw)) : getDefaultKidsSettings();
  } catch {
    return getDefaultKidsSettings();
  }
}

export function saveKidsSettings(patch: Partial<Omit<KidsSettings, "schemaVersion">>): KidsSettings {
  const next = sanitizeKidsSettings({ ...loadKidsSettings(), ...patch });
  const s = storage();
  if (s) {
    try {
      s.setItem(KIDS_SETTINGS_KEY_V1, JSON.stringify(next));
    } catch {
      /* private mode / quota — keep going in memory */
    }
  }
  return next;
}
