export interface HudState {
  popoverOpen: boolean;
  faded: boolean;
  debugVisible: boolean;
}

export function isDebugQueryEnabled(search: string): boolean {
  return new URLSearchParams(search).get("debug") === "1";
}

export function createHudState(search: string): HudState {
  return {
    popoverOpen: false,
    faded: false,
    debugVisible: isDebugQueryEnabled(search),
  };
}

export function togglePopover(state: HudState): HudState {
  const popoverOpen = !state.popoverOpen;
  return {
    ...state,
    popoverOpen,
    faded: popoverOpen ? false : state.faded,
  };
}

export function closePopover(state: HudState): HudState {
  if (!state.popoverOpen) return state;
  return { ...state, popoverOpen: false };
}

export function wakeHud(state: HudState): HudState {
  if (!state.faded) return state;
  return { ...state, faded: false };
}

export function fadeHudIfIdle(state: HudState): HudState {
  if (state.popoverOpen || state.faded) return state;
  return { ...state, faded: true };
}
