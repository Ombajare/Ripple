/**
 * studioOnboarding.ts — Lightweight first-use Studio onboarding modal/card.
 * Lazy-loaded inside the Studio chunk only. Uses localStorage (try/catch)
 * solely to remember dismissal; zero accounts or remote analytics.
 */

export const STUDIO_ONBOARDED_KEY = "ripple_studio_onboarded_v1";

function hasSeenOnboarding(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(STUDIO_ONBOARDED_KEY) === "1";
  } catch {
    return false;
  }
}

function markOnboardingSeen(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STUDIO_ONBOARDED_KEY, "1");
    }
  } catch {
    /* private mode / quota */
  }
}

export function createStudioOnboarding(parentBar: HTMLElement) {
  const card = document.createElement("div");
  card.id = "studio-onboarding";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Ripple Studio Quick Guide");
  card.hidden = hasSeenOnboarding();
  card.style.cssText = [
    "display:flex",
    "flex-direction:column",
    "gap:6px",
    "padding:8px 10px",
    "border-radius:8px",
    "background:rgba(30,41,59,0.92)",
    "border:1px solid rgba(56,189,248,0.45)",
    "color:#f1f5f9",
    "font-size:11px",
    "line-height:1.45",
  ].join(";");

  const titleRow = document.createElement("div");
  titleRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;";

  const title = document.createElement("strong");
  title.textContent = "Welcome to Ripple Studio";
  title.style.color = "#7dd3fc";

  const btnDismiss = document.createElement("button");
  btnDismiss.type = "button";
  btnDismiss.textContent = "Got it";
  btnDismiss.style.cssText =
    "padding:4px 10px;border-radius:6px;border:1px solid #38bdf8;background:#0284c7;color:#fff;cursor:pointer;font-size:11px;min-height:26px;";
  btnDismiss.addEventListener("click", () => {
    markOnboardingSeen();
    card.hidden = true;
  });

  titleRow.append(title, btnDismiss);

  const list = document.createElement("ul");
  list.style.cssText = "margin:0;padding-left:16px;display:flex;flex-direction:column;gap:2px;";
  const tips = [
    "Trigger sounds: Tap or drag anywhere on the pond (X = pitch, Y = brightness).",
    "Record gestures: Press Rec, play on the pond, then Stop Rec to quantize into a loop.",
    "Edit notes & bars: Switch Bar 1–4 tabs, tap steps to add/select, and adjust Pitch, Vel, or Len.",
    "Tracks & instruments: Use + Track, Ren Trk, Volume, Mute/Solo, and the Voice selector.",
    "Save & reopen: Autosave keeps your work locally; open Library for search, Starters, Rename & Dup.",
    "Visual themes: Switch Deep Ocean, Aurora, or Cosmic Drift anytime without affecting audio.",
  ];
  for (const tip of tips) {
    const li = document.createElement("li");
    li.textContent = tip;
    list.appendChild(li);
  }

  card.append(titleRow, list);
  parentBar.prepend(card);

  return {
    toggle(): void {
      card.hidden = !card.hidden;
      if (card.hidden) markOnboardingSeen();
    },
    show(): void {
      card.hidden = false;
    },
    hide(): void {
      markOnboardingSeen();
      card.hidden = true;
    },
    isOpen(): boolean {
      return !card.hidden;
    },
  };
}
