/** Shared GPU-friendly spring presets and haptic helpers for ṚTA by KARM. */

export const SPRINGS = {
  snappy: { type: 'spring' as const, stiffness: 520, damping: 34, mass: 0.7 },
  bouncy: { type: 'spring' as const, stiffness: 420, damping: 24, mass: 0.75 },
  sheet: { type: 'spring' as const, stiffness: 360, damping: 34, mass: 0.9 },
  tab: { type: 'spring' as const, stiffness: 480, damping: 36, mass: 0.72 },
};

export const TIMING = {
  micro: 0.16,
  page: 0.24,
  sheet: 0.3,
};

export const PAGE_TRANSITION = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6 },
  transition: { duration: TIMING.page, ease: [0.16, 1, 0.3, 1] as const },
};

export function triggerHaptic(pattern: number | number[] = 12): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Haptics unavailable on this device
  }
}
