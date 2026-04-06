/**
 * Haptic feedback system using the Vibration API.
 * Provides typed haptic patterns for various user interactions.
 * Falls back gracefully on unsupported browsers/devices.
 */

type VibrationPattern = number | number[];

/**
 * Check if the Vibration API is supported.
 */
export function isVibrationSupported(): boolean {
  return typeof navigator !== "undefined" && "vibrate" in navigator;
}

/**
 * Trigger a vibration with the given pattern.
 * @param pattern - Duration in ms or array of durations/pauses.
 */
function vibrate(pattern: VibrationPattern): void {
  if (!isVibrationSupported()) return;
  navigator.vibrate(pattern);
}

/**
 * Light haptic feedback — 10ms vibration.
 * Use for: subtle taps, minor confirmations.
 */
export function hapticLight(): void {
  vibrate(10);
}

/**
 * Medium haptic feedback — 30ms vibration.
 * Use for: button presses, toggle switches.
 */
export function hapticMedium(): void {
  vibrate(30);
}

/**
 * Heavy haptic feedback — 50ms vibration.
 * Use for: important actions, long-press.
 */
export function hapticHeavy(): void {
  vibrate(50);
}

/**
 * Success haptic pattern — [10, 50, 10].
 * Use for: successful operations, message sent.
 */
export function hapticSuccess(): void {
  vibrate([10, 50, 10]);
}

/**
 * Error haptic pattern — [50, 30, 50].
 * Use for: failed operations, errors.
 */
export function hapticError(): void {
  vibrate([50, 30, 50]);
}
