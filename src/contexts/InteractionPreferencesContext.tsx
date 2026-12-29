import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  loadInteractionPreferences,
  resolveReducedMotion,
  saveInteractionPreferences,
  setRuntimeHapticsEnabled,
  supportsHardwareHaptics,
  triggerHaptic,
  type HapticType,
  type InteractionPreferences,
  type MotionMode,
} from '../lib/haptics';

interface InteractionPreferencesContextValue {
  prefs: InteractionPreferences;
  systemPrefersReduced: boolean;
  effectiveReducedMotion: boolean;
  hapticsSupported: boolean;
  setHapticsEnabled: (enabled: boolean) => void;
  setMotionMode: (mode: MotionMode) => void;
  haptic: (type?: HapticType) => boolean;
}

const InteractionPreferencesContext =
  createContext<InteractionPreferencesContextValue | null>(null);

export function InteractionPreferencesProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [prefs, setPrefs] = useState<InteractionPreferences>(() => {
    const loaded = loadInteractionPreferences();
    setRuntimeHapticsEnabled(loaded.hapticsEnabled);
    return loaded;
  });

  const [systemPrefersReduced, setSystemPrefersReduced] = useState<boolean>(
    () => {
      if (typeof window === 'undefined' || !window.matchMedia) return false;
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersReduced(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const effectiveReducedMotion = resolveReducedMotion(
    prefs.motionMode,
    systemPrefersReduced
  );

  // Sync runtime haptic flag and DOM attribute for CSS reduced-motion rules
  useEffect(() => {
    setRuntimeHapticsEnabled(prefs.hapticsEnabled);
    saveInteractionPreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.glcReducedMotion = effectiveReducedMotion
      ? 'true'
      : 'false';
  }, [effectiveReducedMotion]);

  const setHapticsEnabled = useCallback((hapticsEnabled: boolean) => {
    setPrefs((prev) => ({ ...prev, hapticsEnabled }));
    setRuntimeHapticsEnabled(hapticsEnabled);
    if (hapticsEnabled) {
      triggerHaptic('light', { enabled: true });
    }
  }, []);

  const setMotionMode = useCallback((motionMode: MotionMode) => {
    setPrefs((prev) => ({ ...prev, motionMode }));
    triggerHaptic('light');
  }, []);

  const haptic = useCallback(
    (type: HapticType = 'light') =>
      triggerHaptic(type, { enabled: prefs.hapticsEnabled }),
    [prefs.hapticsEnabled]
  );

  const value = useMemo<InteractionPreferencesContextValue>(
    () => ({
      prefs,
      systemPrefersReduced,
      effectiveReducedMotion,
      hapticsSupported: supportsHardwareHaptics(),
      setHapticsEnabled,
      setMotionMode,
      haptic,
    }),
    [
      prefs,
      systemPrefersReduced,
      effectiveReducedMotion,
      setHapticsEnabled,
      setMotionMode,
      haptic,
    ]
  );

  return (
    <InteractionPreferencesContext.Provider value={value}>
      {children}
    </InteractionPreferencesContext.Provider>
  );
}

export function useInteractionPreferences(): InteractionPreferencesContextValue {
  const ctx = useContext(InteractionPreferencesContext);
  if (!ctx) {
    throw new Error(
      'useInteractionPreferences must be used within InteractionPreferencesProvider'
    );
  }
  return ctx;
}
