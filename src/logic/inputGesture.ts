/**
 * logic/inputGesture.ts — Pure gesture classification helpers.
 */

export function isThreeFingerCount(count: number): boolean {
  return count === 3;
}

export function isDebugKeyShortcut(code: string, shiftKey: boolean): boolean {
  return code === "Backquote" || (shiftKey && code === "KeyD");
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  if (el.isContentEditable) return true;
  const tag = el.tagName?.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}
