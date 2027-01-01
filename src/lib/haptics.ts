export type HapticType = 'light' | 'medium' | 'success' | 'warning' | 'error';

export type HapticIntensity = 'subtle' | 'standard' | 'firm';

export type HapticPlatform = 'android' | 'ios' | 'desktop' | 'unknown';

export type HapticMethod = 'vibration' | 'native' | 'visual' | 'disabled' | 'blocked';

export interface HapticResult {
  /** True if either physical vibration/native haptic or graceful visual feedback executed. */
  ok: boolean;
  /** True strictly when physical device vibration or native haptic engine confirmed execution. */
  physicalTriggered: boolean;
  method: HapticMethod;
  platform: HapticPlatform;
  /** Plain-English truthful explanation of what happened. */
  message: string;
}

export interface HapticCapabilities {
  platform: HapticPlatform;
  iosVersion: number | null;
  isStandalonePwa: boolean;
  hasVibrationApi: boolean;
  hasNativeBridge: boolean;
  supportsPhysicalHaptics: boolean;
  autoDisabledOnDesktop: boolean;
  summary: string;
}

/**
 * Tuned short, subtle patterns suitable for Android ERM and LRA motors:
 * - light: 15ms (10–20ms range)
 * - medium: 30ms (25–40ms range)
 * - success: short double pulse
 * - warning: subtle distinct double pulse
 * - error: distinctive heavier double pulse
 */
export const HAPTIC_PATTERNS: Record<HapticType, number[]> = {
  light: [15],
  medium: [30],
  success: [20, 40, 28],
  warning: [30, 50, 30],
  error: [45, 35, 45],
};

export const INTENSITY_MULTIPLIERS: Record<HapticIntensity, number> = {
  subtle: 0.75,
  standard: 1,
  firm: 1.3,
};

export type MotionMode = 'system' | 'full' | 'reduced';
export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'glc_theme_v1';

export function resolveThemeMode(raw: unknown): ThemeMode {
  return raw === 'dark' ? 'dark' : 'light';
}

export function loadThemeMode(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    return resolveThemeMode(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'light';
  }
}

export function saveThemeMode(theme: ThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function applyThemeMode(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'dark' ? '#08100B' : '#06602B');
  }
}

export interface InteractionPreferences {
  hapticsEnabled: boolean;
  hapticIntensity: HapticIntensity;
  motionMode: MotionMode;
}

export const INTERACTION_PREFS_STORAGE_KEY = 'glc_interaction_prefs_v1';

export const DEFAULT_INTERACTION_PREFERENCES: InteractionPreferences = {
  hapticsEnabled: true,
  hapticIntensity: 'standard',
  motionMode: 'system',
};

let runtimeHapticsEnabled = true;
let runtimeHapticIntensity: HapticIntensity = 'standard';

export function setRuntimeHapticsEnabled(enabled: boolean): void {
  runtimeHapticsEnabled = enabled;
}

export function getRuntimeHapticsEnabled(): boolean {
  return runtimeHapticsEnabled;
}

export function setRuntimeHapticIntensity(intensity: HapticIntensity): void {
  runtimeHapticIntensity = intensity;
}

export function getRuntimeHapticIntensity(): HapticIntensity {
  return runtimeHapticIntensity;
}

/**
 * Scales a base vibration pattern according to user intensity preference,
 * clamping every vibration duration to safe subtle bounds (10–80ms) and gaps (20–90ms).
 */
export function scaleHapticPattern(
  type: HapticType,
  intensity: HapticIntensity = 'standard'
): number[] {
  const factor = INTENSITY_MULTIPLIERS[intensity] ?? 1;
  const base = HAPTIC_PATTERNS[type];
  return base.map((ms, idx) => {
    const isGap = idx % 2 === 1;
    const scaled = Math.round(ms * (isGap ? 1 : factor));
    return isGap
      ? Math.max(20, Math.min(90, scaled))
      : Math.max(10, Math.min(80, scaled));
  });
}

export function detectHapticPlatform(userAgent?: string): HapticPlatform {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  if (!ua || /^node\.js/i.test(ua)) return 'unknown';
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  // iPadOS 13+ reports Macintosh with touch points
  if (
    !userAgent &&
    typeof navigator !== 'undefined' &&
    /macintosh/i.test(ua) &&
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1
  ) {
    return 'ios';
  }
  return 'desktop';
}

export function detectIosVersion(userAgent?: string): number | null {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  const match = ua.match(/OS (\d+)[._](\d+)/i);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (!Number.isFinite(major)) return null;
  return major + (Number.isFinite(minor) ? minor / 10 : 0);
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.matchMedia?.('(display-mode: standalone)').matches === true ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

interface NativeHapticsBridge {
  impact?: (options: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => void | Promise<void>;
  notification?: (options: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }) => void | Promise<void>;
}

function getNativeHapticsBridge(): NativeHapticsBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    Capacitor?: { Plugins?: { Haptics?: NativeHapticsBridge } };
  };
  const plugin = w.Capacitor?.Plugins?.Haptics;
  if (plugin && (typeof plugin.impact === 'function' || typeof plugin.notification === 'function')) {
    return plugin;
  }
  return null;
}

export function supportsHardwareHaptics(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  );
}

export function isDesktopHapticsAutoDisabled(
  platform: HapticPlatform = detectHapticPlatform(),
  hasNativeBridge: boolean = getNativeHapticsBridge() !== null
): boolean {
  return platform === 'desktop' && !hasNativeBridge;
}

export function getHapticCapabilities(userAgent?: string): HapticCapabilities {
  const platform = detectHapticPlatform(userAgent);
  const iosVersion = platform === 'ios' ? detectIosVersion(userAgent) : null;
  const hasVibrationApi = supportsHardwareHaptics();
  const hasNativeBridge = getNativeHapticsBridge() !== null;
  const standalone = isStandalonePwa();
  const autoDisabledOnDesktop = isDesktopHapticsAutoDisabled(platform, hasNativeBridge);
  // Ordinary iOS Safari and desktop web browsers do NOT trigger physical browser haptics
  const supportsPhysicalHaptics =
    !autoDisabledOnDesktop && (hasNativeBridge || (hasVibrationApi && platform !== 'ios'));

  let summary = '';
  if (hasNativeBridge) {
    summary = 'Native device haptic engine detected and active.';
  } else if (autoDisabledOnDesktop) {
    summary = 'Haptic feedback is automatically disabled on desktop web browsers.';
  } else if (platform === 'android' && hasVibrationApi) {
    summary =
      'Android browser Vibration API detected. Vibration respects your phone’s system vibration and Do Not Disturb settings.';
  } else if (platform === 'android' && !hasVibrationApi) {
    summary =
      'This Android browser does not expose the Vibration API. Subtle visual tap feedback is active instead.';
  } else if (platform === 'ios') {
    summary =
      'iOS Safari does not support browser vibration via navigator.vibrate(). Visual press animations and transitions are active instead.';
  } else {
    summary =
      'Hardware vibration is unavailable on this browser/device. Visual press animations remain active.';
  }

  return {
    platform,
    iosVersion,
    isStandalonePwa: standalone,
    hasVibrationApi,
    hasNativeBridge,
    supportsPhysicalHaptics,
    autoDisabledOnDesktop,
    summary,
  };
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
  const hapticIntensity: HapticIntensity =
    obj.hapticIntensity === 'subtle' ||
    obj.hapticIntensity === 'standard' ||
    obj.hapticIntensity === 'firm'
      ? obj.hapticIntensity
      : DEFAULT_INTERACTION_PREFERENCES.hapticIntensity;
  const motionMode: MotionMode =
    obj.motionMode === 'system' ||
    obj.motionMode === 'full' ||
    obj.motionMode === 'reduced'
      ? obj.motionMode
      : DEFAULT_INTERACTION_PREFERENCES.motionMode;
  return { hapticsEnabled, hapticIntensity, motionMode };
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

const handledHapticEvents = new WeakSet<Event>();

export function markHapticEventHandled(event?: Event | null): void {
  if (event) {
    handledHapticEvents.add(event);
  }
}

export function wasHapticEventHandled(event?: Event | null): boolean {
  return Boolean(event && handledHapticEvents.has(event));
}

const VALID_HAPTIC_TYPES: ReadonlySet<string> = new Set([
  'light',
  'medium',
  'success',
  'warning',
  'error',
]);

const INTERACTIVE_HAPTIC_SELECTOR = [
  '[data-haptic]',
  'button',
  'a[href]',
  'summary',
  'select',
  'input[type="checkbox"]',
  'input[type="radio"]',
  '[role="button"]',
  '[role="tab"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="option"]',
  'label',
].join(', ');

function isElementDisabled(el: HTMLElement): boolean {
  if (el.getAttribute('aria-disabled') === 'true') return true;
  if ('disabled' in el && Boolean((el as HTMLButtonElement).disabled)) return true;
  if (el.closest('fieldset:disabled')) return true;
  return false;
}

/**
 * Resolves the appropriate haptic pattern for any tapped interactive UI control,
 * returning null for static labels, disabled elements, or [data-haptic="false"] controls.
 */
export function resolveElementHapticType(
  target: EventTarget | null
): { element: HTMLElement; type: HapticType } | null {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return null;
  }

  if (target.closest('[data-haptic="false"]')) {
    return null;
  }

  const control = target.closest(INTERACTIVE_HAPTIC_SELECTOR);
  if (!(control instanceof HTMLElement)) {
    return null;
  }

  if (isElementDisabled(control)) {
    return null;
  }

  const explicit = control.getAttribute('data-haptic');
  if (explicit === 'false') {
    return null;
  }
  if (explicit && VALID_HAPTIC_TYPES.has(explicit)) {
    return { element: control, type: explicit as HapticType };
  }

  if (control instanceof HTMLLabelElement) {
    const associated =
      control.control ||
      control.querySelector('input[type="checkbox"], input[type="radio"], select');
    if (
      !(
        associated instanceof HTMLInputElement &&
        (associated.type === 'checkbox' || associated.type === 'radio')
      ) &&
      !(associated instanceof HTMLSelectElement)
    ) {
      return null;
    }
    if (isElementDisabled(associated)) {
      return null;
    }
    return { element: control, type: 'medium' };
  }

  if (
    control instanceof HTMLSelectElement ||
    (control instanceof HTMLInputElement &&
      (control.type === 'checkbox' || control.type === 'radio')) ||
    control.getAttribute('role') === 'switch'
  ) {
    return { element: control, type: 'medium' };
  }

  return { element: control, type: 'light' };
}

/**
 * Triggers a lightweight, compositor-only visual pulse on the active element
 * for devices without hardware vibration (e.g. iOS Safari, desktops).
 */
export function triggerVisualTapFeedback(target?: HTMLElement | null): void {
  if (typeof document === 'undefined') return;
  if (document.documentElement.dataset.glcReducedMotion === 'true') return;
  const el = target ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  if (!el) return;
  el.classList.remove('glc-tap-pulse');
  // Force reflow once so rapid taps replay cleanly
  void el.offsetWidth;
  el.classList.add('glc-tap-pulse');
  window.setTimeout(() => {
    el.classList.remove('glc-tap-pulse');
  }, 190);
}

/**
 * Centralized haptic feedback trigger with truthful diagnostics.
 * MUST be called synchronously from a user interaction handler on Android Chrome
 * so the browser's transient user-activation check allows navigator.vibrate().
 */
export function triggerHapticDetailed(
  type: HapticType = 'light',
  options?: {
    enabled?: boolean;
    intensity?: HapticIntensity;
    target?: HTMLElement | null;
    visualFallback?: boolean;
    userAgent?: string;
    event?: Event | null;
  }
): HapticResult {
  if (options?.event) {
    markHapticEventHandled(options.event);
  }
  const isEnabled = options?.enabled ?? runtimeHapticsEnabled;
  const intensity = options?.intensity ?? runtimeHapticIntensity;
  const platform = detectHapticPlatform(options?.userAgent);
  const nativeBridge = getNativeHapticsBridge();

  if (platform === 'desktop' && !nativeBridge) {
    return {
      ok: false,
      physicalTriggered: false,
      method: 'disabled',
      platform,
      message: 'Haptic feedback is automatically disabled on desktop web browsers.',
    };
  }

  if (!isEnabled) {
    return {
      ok: false,
      physicalTriggered: false,
      method: 'disabled',
      platform,
      message: 'Haptic feedback is turned off in your preferences.',
    };
  }

  // 1. Genuine native wrapper haptic engine (only when present)
  if (nativeBridge) {
    try {
      if (type === 'success' || type === 'warning' || type === 'error') {
        const mapped =
          type === 'success' ? 'SUCCESS' : type === 'warning' ? 'WARNING' : 'ERROR';
        if (nativeBridge.notification) {
          void nativeBridge.notification({ type: mapped });
          return {
            ok: true,
            physicalTriggered: true,
            method: 'native',
            platform,
            message: 'Native device haptic feedback triggered.',
          };
        }
      }
      if (nativeBridge.impact) {
        const style = type === 'medium' || type === 'error' ? 'MEDIUM' : 'LIGHT';
        void nativeBridge.impact({ style });
        return {
          ok: true,
          physicalTriggered: true,
          method: 'native',
          platform,
          message: 'Native device haptic feedback triggered.',
        };
      }
    } catch {
      // Fall through to web vibration / visual feedback
    }
  }

  // 2. Android / supported Web Vibration API
  if (platform !== 'ios' && supportsHardwareHaptics()) {
    const pattern = scaleHapticPattern(type, intensity);
    try {
      const invoked = navigator.vibrate(pattern);
      if (invoked) {
        return {
          ok: true,
          physicalTriggered: true,
          method: 'vibration',
          platform,
          message:
            platform === 'android'
              ? `Physical vibration triggered (${pattern.join('–')} ms). If you didn't feel it, check Android system "Touch feedback / Vibration" and Battery Saver.`
              : `Browser Vibration API accepted the pulse (${pattern.join('–')} ms). Desktop browsers usually have no physical motor.`,
        };
      }
      if (options?.visualFallback !== false) {
        triggerVisualTapFeedback(options?.target);
      }
      return {
        ok: true,
        physicalTriggered: false,
        method: 'blocked',
        platform,
        message:
          'The browser blocked physical vibration (often due to no recent tap gesture, muted vibration, or Battery Saver). Visual feedback ran instead.',
      };
    } catch {
      if (options?.visualFallback !== false) {
        triggerVisualTapFeedback(options?.target);
      }
      return {
        ok: true,
        physicalTriggered: false,
        method: 'blocked',
        platform,
        message: 'Hardware vibration threw an error in this browser. Visual feedback ran instead.',
      };
    }
  }

  // 3. iOS Safari & unsupported browser fallback: honest visual feedback
  if (options?.visualFallback !== false) {
    triggerVisualTapFeedback(options?.target);
  }
  return {
    ok: true,
    physicalTriggered: false,
    method: 'visual',
    platform,
    message:
      platform === 'ios'
        ? 'Visual tap feedback triggered only. iOS Safari does not support navigator.vibrate().'
        : 'Visual tap feedback triggered only. Physical vibration is unavailable on this browser/device.',
  };
}

/**
 * Convenience trigger returning true strictly when physical vibration/native haptic fired.
 */
export function triggerHaptic(
  type: HapticType = 'light',
  options?: { enabled?: boolean; intensity?: HapticIntensity; event?: Event | null }
): boolean {
  const res = triggerHapticDetailed(type, options);
  return res.physicalTriggered;
}
