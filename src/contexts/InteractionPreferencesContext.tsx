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
  applyThemeMode,
  getHapticCapabilities,
  loadInteractionPreferences,
  loadThemeMode,
  resolveElementHapticType,
  resolveReducedMotion,
  saveInteractionPreferences,
  saveThemeMode,
  setRuntimeHapticIntensity,
  setRuntimeHapticsEnabled,
  triggerHapticDetailed,
  wasHapticEventHandled,
  type HapticCapabilities,
  type HapticIntensity,
  type HapticResult,
  type HapticType,
  type InteractionPreferences,
  type MotionMode,
  type ThemeMode,
} from '../lib/haptics';

interface InteractionPreferencesContextValue {
  prefs: InteractionPreferences;
  themeMode: ThemeMode;
  isDark: boolean;
  setThemeMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  systemPrefersReduced: boolean;
  effectiveReducedMotion: boolean;
  effectiveHapticsEnabled: boolean;
  hapticsSupported: boolean;
  hapticCapabilities: HapticCapabilities;
  setHapticsEnabled: (enabled: boolean) => void;
  setHapticIntensity: (intensity: HapticIntensity) => void;
  setMotionMode: (mode: MotionMode) => void;
  haptic: (type?: HapticType, target?: HTMLElement | null) => boolean;
  testHaptic: (type?: HapticType, target?: HTMLElement | null) => HapticResult;
}

const InteractionPreferencesContext =
  createContext<InteractionPreferencesContextValue | null>(null);

export function InteractionPreferencesProvider({
  children,
}: {
  children: ReactNode;
}) {
  const hapticCapabilities = useMemo(() => getHapticCapabilities(), []);
  const autoDisabledOnDesktop = hapticCapabilities.autoDisabledOnDesktop;

  const [prefs, setPrefs] = useState<InteractionPreferences>(() => {
    const loaded = loadInteractionPreferences();
    setRuntimeHapticsEnabled(autoDisabledOnDesktop ? false : loaded.hapticsEnabled);
    setRuntimeHapticIntensity(loaded.hapticIntensity);
    return loaded;
  });

  const [themeMode, setThemeModeState] = useState<ThemeMode>(() => {
    const loaded = loadThemeMode();
    applyThemeMode(loaded);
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

  const effectiveHapticsEnabled = autoDisabledOnDesktop ? false : prefs.hapticsEnabled;

  useEffect(() => {
    setRuntimeHapticsEnabled(effectiveHapticsEnabled);
    setRuntimeHapticIntensity(prefs.hapticIntensity);
    saveInteractionPreferences(prefs);
  }, [prefs, effectiveHapticsEnabled]);

  useEffect(() => {
    applyThemeMode(themeMode);
    saveThemeMode(themeMode);
  }, [themeMode]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.glcReducedMotion = effectiveReducedMotion
      ? 'true'
      : 'false';
  }, [effectiveReducedMotion]);

  // Global synchronous tap haptic handler: triggers vibration on any tapped UI control
  // (buttons, tabs, nav items, switches, checkboxes, selects, links) in capture phase
  // before async React handlers run, while deduplicating controls that already fire haptics.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!effectiveHapticsEnabled || autoDisabledOnDesktop) return;

    const handleDocumentTap = (event: MouseEvent) => {
      if (wasHapticEventHandled(event)) return;
      const resolved = resolveElementHapticType(event.target);
      if (!resolved) return;
      triggerHapticDetailed(resolved.type, {
        enabled: true,
        intensity: prefs.hapticIntensity,
        target: resolved.element,
        event,
      });
    };

    document.addEventListener('click', handleDocumentTap, { capture: true });
    return () => {
      document.removeEventListener('click', handleDocumentTap, { capture: true });
    };
  }, [effectiveHapticsEnabled, autoDisabledOnDesktop, prefs.hapticIntensity]);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    setThemeModeState(mode);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeModeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setHapticsEnabled = useCallback(
    (hapticsEnabled: boolean) => {
      if (autoDisabledOnDesktop) return;
      setPrefs((prev) => ({ ...prev, hapticsEnabled }));
      setRuntimeHapticsEnabled(hapticsEnabled);
      if (hapticsEnabled) {
        triggerHapticDetailed('light', { enabled: true });
      }
    },
    [autoDisabledOnDesktop]
  );

  const setHapticIntensity = useCallback(
    (hapticIntensity: HapticIntensity) => {
      if (autoDisabledOnDesktop) return;
      setPrefs((prev) => ({ ...prev, hapticIntensity }));
      setRuntimeHapticIntensity(hapticIntensity);
      triggerHapticDetailed('medium', { intensity: hapticIntensity });
    },
    [autoDisabledOnDesktop]
  );

  const setMotionMode = useCallback(
    (motionMode: MotionMode) => {
      setPrefs((prev) => ({ ...prev, motionMode }));
      if (!autoDisabledOnDesktop) {
        triggerHapticDetailed('light');
      }
    },
    [autoDisabledOnDesktop]
  );

  const haptic = useCallback(
    (type: HapticType = 'light', target?: HTMLElement | null) => {
      if (autoDisabledOnDesktop) return false;
      return triggerHapticDetailed(type, {
        enabled: effectiveHapticsEnabled,
        intensity: prefs.hapticIntensity,
        target,
      }).physicalTriggered;
    },
    [autoDisabledOnDesktop, effectiveHapticsEnabled, prefs.hapticIntensity]
  );

  const testHaptic = useCallback(
    (type: HapticType = 'success', target?: HTMLElement | null) =>
      triggerHapticDetailed(type, {
        enabled: effectiveHapticsEnabled,
        intensity: prefs.hapticIntensity,
        target,
      }),
    [effectiveHapticsEnabled, prefs.hapticIntensity]
  );

  const value = useMemo<InteractionPreferencesContextValue>(
    () => ({
      prefs,
      themeMode,
      isDark: themeMode === 'dark',
      setThemeMode,
      toggleTheme,
      systemPrefersReduced,
      effectiveReducedMotion,
      effectiveHapticsEnabled,
      hapticsSupported: hapticCapabilities.supportsPhysicalHaptics,
      hapticCapabilities,
      setHapticsEnabled,
      setHapticIntensity,
      setMotionMode,
      haptic,
      testHaptic,
    }),
    [
      prefs,
      themeMode,
      setThemeMode,
      toggleTheme,
      systemPrefersReduced,
      effectiveReducedMotion,
      effectiveHapticsEnabled,
      hapticCapabilities,
      setHapticsEnabled,
      setHapticIntensity,
      setMotionMode,
      haptic,
      testHaptic,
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
