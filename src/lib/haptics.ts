export type HapticType = 'light' | 'medium' | 'success' | 'warning' | 'error';

export const HAPTIC_PATTERNS: Record<HapticType, number[]> = {
  light: [10],
  medium: [18],
  success: [10, 35, 15],
  warning: [25, 40, 25],
  error: [35, 30, 35],
};

export type MotionMode = 'system' | 'full' | 'reduced';

export interface InteractionPreferences {
  hapticsEnabled: boolean;
  motionMode: MotionMode;
}

export const INTERACTION_PREFS_STORAGE_KEY = 'glc_interaction_prefs_v1';

export const DEFAULT_INTERACTION_PREFERENCES: InteractionPreferences = {
  hapticsEnabled: true,
  motionMode: 'system',
};

let runtimeHapticsEnabled = true;

export function setRuntimeHapticsEnabled(enabled: boolean): void {
  runtimeHapticsEnabled = enabled;
}

export function getRuntimeHapticsEnabled(): boolean {
  return runtimeHapticsEnabled;
}

export function supportsHardwareHaptics(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  );
}

export function resolveInteractionPreferences(
  raw: unknown
): InteractionPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_INTERACTION_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  const hapticsEnabled =
    typeof obj.hapticsEnabled === 'boolean'
      ? obj.hapticsEnabled
      : DEFAULT_INTERACTION_PREFERENCES.hapticsEnabled;
  const motionMode: MotionMode =
    obj.motionMode === 'system' ||
    obj.motionMode === 'full' ||
    obj.motionMode === 'reduced'
      ? obj.motionMode
      : DEFAULT_INTERACTION_PREFERENCES.motionMode;
  return { hapticsEnabled, motionMode };
}

export function resolveReducedMotion(
  mode: MotionMode,
  systemPrefersReduced: boolean
): boolean {
  if (mode === 'reduced') return true;
  if (mode === 'full') return false;
  return systemPrefersReduced;
}

export function loadInteractionPreferences(): InteractionPreferences {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_INTERACTION_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(INTERACTION_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_INTERACTION_PREFERENCES };
    return resolveInteractionPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_INTERACTION_PREFERENCES };
  }
}

export function saveInteractionPreferences(prefs: InteractionPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      INTERACTION_PREFS_STORAGE_KEY,
      JSON.stringify(prefs)
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function triggerHaptic(
  type: HapticType = 'light',
  options?: { enabled?: boolean }
): boolean {
  const isEnabled = options?.enabled ?? runtimeHapticsEnabled;
  if (!isEnabled) return false;
  if (!supportsHardwareHaptics()) return false;
  try {
    return Boolean(navigator.vibrate(HAPTIC_PATTERNS[type]));
  } catch {
    // Gracefully ignore unsupported devices or blocked vibration calls
    return false;
  }
}
