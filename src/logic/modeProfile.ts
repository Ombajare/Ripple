/**
 * logic/modeProfile.ts — Mode resolution and isolated configuration profiles
 * for `kids`, `pond` (Dark-Pond), and `studio` (Ripple 2.0).
 */

import { CONFIG } from "../config.js";

export type AppMode = "kids" | "pond" | "studio" | "orchestra";

export interface ModeProfile {
  mode: AppMode;
  audio: {
    masterLpHz: number;
    maxStartVolume: number | null;
  };
  renderer: {
    pondRgb: readonly [number, number, number];
    idleTimeoutMs: number;
    autoRippleMinIntervalMs: number;
    autoRippleMaxIntervalMs: number;
    fireflyScale: number;
  };
  input: {
    debugGestures: boolean;
    multiPointerDrag: boolean;
  };
  kids: {
    loadKidsModule: boolean;
    enforceSafeCeiling: boolean;
  };
}

/**
 * Resolves the active application mode from query parameters.
 * `?studio=1` selects Studio; `?kids=0` selects Dark-Pond; `?kids=1` selects Kids;
 * otherwise falls back to `kidsEnabledByDefault`.
 */
export function resolveAppMode(search: string, kidsEnabledByDefault: boolean): AppMode {
  try {
    const params = new URLSearchParams(search);
    const isOn = (k: string) => {
      const v = params.get(k);
      return v === "1" || v === "true";
    };
    if (isOn("studio")) return "studio";
    if (isOn("orchestra")) return "orchestra";
    const kidsParam = params.get("kids");
    if (kidsParam === "0" || kidsParam === "false") return "pond";
    if (isOn("kids")) return "kids";
  } catch {
    /* ignore */
  }
  return kidsEnabledByDefault ? "kids" : "pond";
}

/**
 * Returns an isolated configuration profile for the given mode so module-level
 * settings (low-pass ceiling, volume cap, pond color, idle timings, input flags)
 * never leak across modes.
 */
export function getModeProfile(mode: AppMode): ModeProfile {
  if (mode === "kids" || mode === "orchestra") {
    return {
      mode,
      audio: {
        masterLpHz: CONFIG.kids.masterLpHz,
        maxStartVolume: CONFIG.kids.maxStartVolume,
      },
      renderer: {
        pondRgb: CONFIG.kids.pondDayRgb,
        idleTimeoutMs: CONFIG.kids.idleTimeoutMs,
        autoRippleMinIntervalMs: CONFIG.kids.autoRippleMinIntervalMs,
        autoRippleMaxIntervalMs: CONFIG.kids.autoRippleMaxIntervalMs,
        fireflyScale: CONFIG.kids.fireflyScale,
      },
      input: {
        debugGestures: false,
        multiPointerDrag: true,
      },
      kids: {
        loadKidsModule: mode === "kids",
        enforceSafeCeiling: true,
      },
    };
  }

  return {
    mode,
    audio: {
      masterLpHz: CONFIG.audio.masterLpFreq,
      maxStartVolume: null,
    },
    renderer: {
      pondRgb: [0, 0, 0],
      idleTimeoutMs: CONFIG.idle.timeoutMs,
      autoRippleMinIntervalMs: CONFIG.idle.autoRippleMinIntervalMs,
      autoRippleMaxIntervalMs: CONFIG.idle.autoRippleMaxIntervalMs,
      fireflyScale: 1,
    },
    input: {
      debugGestures: true,
      multiPointerDrag: false,
    },
    kids: {
      loadKidsModule: false,
      enforceSafeCeiling: false,
    },
  };
}
