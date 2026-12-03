/**
 * kidsMode.ts — Pure helpers for the Kids Edition (ages 1–4).
 *
 * Kids mode is ON by default. `?kids=0` restores the original adult experience
 * (handy for development); `?kids=1` forces it on.
 */

export function resolveKidsMode(search: string, enabledByDefault: boolean): boolean {
  let value: string | null = null;
  try {
    value = new URLSearchParams(search).get("kids");
  } catch {
    value = null;
  }
  if (value === "0" || value === "false") return false;
  if (value === "1" || value === "true") return true;
  return enabledByDefault;
}

/**
 * Kids mode never starts louder than `cap`, whatever was saved before.
 * A parent can still raise the slider during a session; it is re-capped next launch.
 */
export function kidsStartVolume(storedVolume: number, cap: number): number {
  if (!Number.isFinite(storedVolume)) return cap;
  return Math.max(0, Math.min(storedVolume, cap));
}
