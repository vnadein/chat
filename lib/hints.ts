/**
 * One-time hint management using localStorage.
 * Each hint is shown only once per user/browser.
 */

const HINT_PREFIX = "jimmix:hint:";

export function hasSeenHint(hintId: string): boolean {
  if (typeof window === "undefined") return true;
  return localStorage.getItem(HINT_PREFIX + hintId) === "true";
}

export function markHintSeen(hintId: string): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(HINT_PREFIX + hintId, "true");
}

export function resetHint(hintId: string): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(HINT_PREFIX + hintId);
}

export function resetAllHints(): void {
  if (typeof window === "undefined") return;
  const keysToRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(HINT_PREFIX)) {
      keysToRemove.push(key);
    }
  }
  keysToRemove.forEach((key) => localStorage.removeItem(key));
}
