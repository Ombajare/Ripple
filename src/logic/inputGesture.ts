/**
 * logic/inputGesture.ts — Pure gesture classification helpers.
 */

export function isThreeFingerCount(count: number): boolean {
  return count === 3;
}

export function isDebugKeyShortcut(code: string, shiftKey: boolean): boolean {
  return code === "Backquote" || (shiftKey && code === "KeyD");
}
