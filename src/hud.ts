import {
  getActiveScaleId,
  getMasterVolume,
  isMagneticTimingEnabled,
  setMagneticTiming,
  setMasterVolume,
  setScale,
} from "./audio";
import { CONFIG } from "./config";
import {
  closePopover,
  createHudState,
  fadeHudIfIdle,
  togglePopover,
  wakeHud,
} from "./logic/hudState";
import { rippleEvents } from "./logic/eventBus";
import {
  getMotionPreference,
  getPerformanceState,
  MotionPreference,
  setMotionPreference,
} from "./renderer";
import { getSettings, saveSettings } from "./settings";

export function setupHUD(
  onToggleDebug?: () => void,
  onOpenSettings?: () => void,
): () => void {
  const hud = document.getElementById("hud");
  if (!hud) return () => {};

  let state = createHudState(window.location.search);
  let fadeTimer: number | null = null;

  const btnSettings = document.getElementById("btn-settings");
  const popover = document.getElementById("settings-popover");
  const btnDebug = document.getElementById("btn-debug");
  const badgePerf = document.getElementById("badge-perf");
  const sliderVolume = document.getElementById("slider-volume") as HTMLInputElement | null;
  const labelVolume = document.getElementById("label-volume");
  const btnMute = document.getElementById("btn-mute") as HTMLButtonElement | null;

  const stopProp = (e: Event) => e.stopPropagation();
  hud.addEventListener("pointerdown", stopProp);
  hud.addEventListener("pointerup", stopProp);
  hud.addEventListener("click", stopProp);

  const syncHudChrome = () => {
    if (btnSettings) {
      btnSettings.classList.toggle("faded", state.faded && !state.popoverOpen);
      btnSettings.setAttribute("aria-expanded", String(state.popoverOpen));
    }
    if (popover) {
      popover.hidden = !state.popoverOpen;
    }
    if (btnDebug) {
      btnDebug.style.display = state.debugVisible ? "inline-flex" : "none";
    }
    if (badgePerf) {
      badgePerf.style.display = state.debugVisible ? "inline-flex" : "none";
    }
  };

  const clearFadeTimer = () => {
    if (fadeTimer !== null) {
      window.clearTimeout(fadeTimer);
      fadeTimer = null;
    }
  };

  const armFadeTimer = () => {
    clearFadeTimer();
    if (state.popoverOpen) return;
    fadeTimer = window.setTimeout(() => {
      state = fadeHudIfIdle(state);
      syncHudChrome();
    }, 3_000);
  };

  const wakeAndRearm = () => {
    state = wakeHud(state);
    syncHudChrome();
    armFadeTimer();
  };

  const syncChoices = () => {
    const activeScale = getActiveScaleId();
    hud.querySelectorAll<HTMLButtonElement>("[data-scale]").forEach((btn) => {
      const selected = btn.dataset.scale === activeScale;
      btn.classList.toggle("selected", selected);
      btn.setAttribute("aria-pressed", String(selected));
    });

    const rhythmOn = isMagneticTimingEnabled();
    hud.querySelectorAll<HTMLButtonElement>("[data-rhythm]").forEach((btn) => {
      const selected = (btn.dataset.rhythm === "on") === rhythmOn;
      btn.classList.toggle("selected", selected);
      btn.setAttribute("aria-pressed", String(selected));
    });

    const motion = getMotionPreference();
    hud.querySelectorAll<HTMLButtonElement>("[data-motion]").forEach((btn) => {
      const selected = btn.dataset.motion === motion;
      btn.classList.toggle("selected", selected);
      btn.setAttribute("aria-pressed", String(selected));
    });

    const saved = getSettings();
    const isMuted = saved.muted;
    const displayVol = isMuted ? 0 : getMasterVolume();
    const pct = Math.round(displayVol * 100);
    if (sliderVolume) {
      sliderVolume.value = String(pct);
    }
    if (labelVolume) {
      labelVolume.textContent = isMuted ? "Muted" : `${pct}%`;
    }
    if (btnMute) {
      btnMute.classList.toggle("selected", isMuted);
      btnMute.setAttribute("aria-pressed", String(isMuted));
      btnMute.setAttribute("aria-label", isMuted ? "Unmute sound" : "Mute sound");
      btnMute.textContent = isMuted ? "Unmute" : "Mute";
    }
  };

  btnSettings?.addEventListener("click", () => {
    onOpenSettings?.();
    state = togglePopover(state);
    if (state.popoverOpen) {
      clearFadeTimer();
    } else {
      armFadeTimer();
    }
    syncHudChrome();
  });

  btnSettings?.addEventListener("pointerenter", wakeAndRearm);
  btnSettings?.addEventListener("focus", wakeAndRearm);

  sliderVolume?.addEventListener("input", () => {
    const pct = Math.max(0, Math.min(100, Number(sliderVolume.value)));
    const applied = setMasterVolume(pct / 100);
    saveSettings({ masterVolume: applied, muted: applied === 0 });
    syncChoices();
  });

  btnMute?.addEventListener("click", () => {
    const saved = getSettings();
    const nextMuted = !saved.muted;
    if (nextMuted) {
      setMasterVolume(0);
      saveSettings({ muted: true });
    } else {
      const restore = saved.masterVolume > 0 ? saved.masterVolume : CONFIG.audio.masterGainDefault;
      setMasterVolume(restore);
      saveSettings({ muted: false, masterVolume: restore });
    }
    syncChoices();
  });

  hud.querySelectorAll<HTMLButtonElement>("[data-scale]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const scaleId = btn.dataset.scale;
      if (!scaleId) return;
      setScale(scaleId);
      saveSettings({ scaleId });
      rippleEvents.emit("track", { name: "scale_selected", props: { scale: scaleId } });
      syncChoices();
    });
  });

  hud.querySelectorAll<HTMLButtonElement>("[data-rhythm]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const enabled = btn.dataset.rhythm === "on";
      setMagneticTiming(enabled);
      saveSettings({ magneticTiming: enabled });
      syncChoices();
    });
  });

  hud.querySelectorAll<HTMLButtonElement>("[data-motion]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.motion as MotionPreference | undefined;
      if (!mode) return;
      setMotionPreference(mode);
      saveSettings({ motionPreference: mode });
      syncChoices();
    });
  });

  btnDebug?.addEventListener("click", () => {
    onToggleDebug?.();
  });

  document.getElementById("btn-orchestra")?.addEventListener("click", () => {
    rippleEvents.emit("track", { name: "pro_feature_clicked", props: { feature_name: "orchestra" } });
  });

  const btnPro = document.getElementById("btn-pro");
  btnPro?.addEventListener("click", () => {
    btnPro.dataset.openPending = "1";
    onOpenSettings?.();
    rippleEvents.emit("track", { name: "pro_feature_clicked", props: { feature_name: "pro_pill" } });
    window.dispatchEvent(new Event("ripple:open-pro"));
  });

  const onWindowPointerDown = (e: Event) => {
    if (e.target instanceof Node && hud.contains(e.target)) return;
    if (state.popoverOpen) {
      state = closePopover(state);
      syncHudChrome();
    }
    armFadeTimer();
  };
  window.addEventListener("pointerdown", onWindowPointerDown);

  let perfInterval: number | null = null;
  if (state.debugVisible) {
    const indicatorPerf = document.getElementById("indicator-perf");
    const labelPerf = document.getElementById("label-perf");
    if (indicatorPerf && labelPerf) {
      perfInterval = window.setInterval(() => {
        const { isLowDetail, frameTimeMs } = getPerformanceState();
        indicatorPerf.classList.toggle("low", isLowDetail);
        if (isLowDetail) {
          labelPerf.textContent = "Eco Mode";
        } else {
          const fps = Math.min(60, Math.round(1000 / Math.max(1, frameTimeMs)));
          labelPerf.textContent = `${fps} fps`;
        }
      }, 500);
    }
  }

  syncChoices();
  syncHudChrome();
  armFadeTimer();

  return () => {
    clearFadeTimer();
    if (perfInterval !== null) window.clearInterval(perfInterval);
    window.removeEventListener("pointerdown", onWindowPointerDown);
  };
}
