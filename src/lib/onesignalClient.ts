/**
 * Lightweight browser-side OneSignal Web SDK v16 loader and subscription manager.
 * Zero Firebase Cloud Messaging imports. Strictly lazy-loads the official OneSignal SDK
 * only when a public OneSignal App ID is configured.
 */

import { detectHapticPlatform, detectIosVersion, isStandalonePwa } from './haptics';

interface OneSignalPushSubscription {
  id?: string | null;
  optedIn?: boolean;
  optIn: () => Promise<void>;
  optOut: () => Promise<void>;
}

interface OneSignalNotifications {
  permission?: boolean;
  requestPermission: () => Promise<void>;
}

interface OneSignalSdk {
  init: (config: Record<string, unknown>) => Promise<void>;
  login: (externalId: string) => Promise<void>;
  logout?: () => Promise<void>;
  User: {
    PushSubscription: OneSignalPushSubscription;
  };
  Notifications: OneSignalNotifications;
}

export const DEFAULT_ONESIGNAL_APP_ID = '3127aa8e-7262-4195-9dbd-d15d3d6074a3';

declare global {
  interface Window {
    OneSignalDeferred?: Array<(oneSignal: OneSignalSdk) => void | Promise<void>>;
    OneSignal?: OneSignalSdk;
    __glcOneSignalInitAppId?: string;
  }
}

export interface PushPlatformGuide {
  platform: 'android' | 'ios' | 'desktop' | 'unknown';
  iosVersion: number | null;
  isStandalone: boolean;
  supportsWebPush: boolean;
  needsIosHomeScreenInstall: boolean;
  iosTooOld: boolean;
  browserPermission: NotificationPermission | 'unsupported';
  guidanceTitle: string;
  guidanceMessage: string;
}

export function detectPushPlatformGuide(): PushPlatformGuide {
  const platform = detectHapticPlatform();
  const iosVersion = platform === 'ios' ? detectIosVersion() : null;
  const standalone = isStandalonePwa();
  const hasWindow = typeof window !== 'undefined';
  const hasNotification = hasWindow && 'Notification' in window;
  const hasSw = hasWindow && 'serviceWorker' in navigator;
  const browserPermission: NotificationPermission | 'unsupported' = hasNotification
    ? Notification.permission
    : 'unsupported';

  const iosTooOld = platform === 'ios' && iosVersion !== null && iosVersion < 16.4;
  const needsIosHomeScreenInstall = platform === 'ios' && !standalone && !iosTooOld;

  if (iosTooOld) {
    return {
      platform,
      iosVersion,
      isStandalone: standalone,
      supportsWebPush: false,
      needsIosHomeScreenInstall: false,
      iosTooOld: true,
      browserPermission,
      guidanceTitle: 'iOS 16.4 or later required',
      guidanceMessage:
        'Web push notifications require iOS 16.4 or newer. In-app alerts remain active on this device.',
    };
  }

  if (needsIosHomeScreenInstall) {
    return {
      platform,
      iosVersion,
      isStandalone: standalone,
      supportsWebPush: false,
      needsIosHomeScreenInstall: true,
      iosTooOld: false,
      browserPermission,
      guidanceTitle: 'Add GraceLove Chapel to your Home Screen',
      guidanceMessage:
        'On iPhone/iPad (iOS 16.4+), push notifications only work after installing the app: tap Share in Safari, choose "Add to Home Screen", then open it from your Home Screen and enable notifications.',
    };
  }

  if (!hasNotification || !hasSw) {
    return {
      platform,
      iosVersion,
      isStandalone: standalone,
      supportsWebPush: false,
      needsIosHomeScreenInstall: false,
      iosTooOld: false,
      browserPermission,
      guidanceTitle: 'Browser push unavailable',
      guidanceMessage:
        'This browser does not support Web Push service workers. In-app alerts remain active.',
    };
  }

  if (browserPermission === 'denied') {
    return {
      platform,
      iosVersion,
      isStandalone: standalone,
      supportsWebPush: true,
      needsIosHomeScreenInstall: false,
      iosTooOld: false,
      browserPermission,
      guidanceTitle: 'Notifications blocked in browser settings',
      guidanceMessage:
        'You previously blocked notifications for this site. We will not prompt you again. To re-enable them, allow Notifications in your browser site settings.',
    };
  }

  return {
    platform,
    iosVersion,
    isStandalone: standalone,
    supportsWebPush: true,
    needsIosHomeScreenInstall: false,
    iosTooOld: false,
    browserPermission,
    guidanceTitle:
      platform === 'android'
        ? 'Android Web Push ready'
        : platform === 'ios'
        ? 'iOS Home Screen Push ready'
        : 'Web Push ready',
    guidanceMessage:
      browserPermission === 'granted'
        ? 'Notification permission is allowed on this device.'
        : 'Tap "Enable Push Notifications" to opt in on this device.',
  };
}

let sdkLoadPromise: Promise<OneSignalSdk | null> | null = null;
let initializedAppId: string | null = null;

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`) as HTMLScriptElement | null;
    if (existing) {
      if (existing.dataset.loaded === 'true') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load OneSignal SDK')), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.defer = true;
    script.onload = () => {
      script.dataset.loaded = 'true';
      resolve();
    };
    script.onerror = () => reject(new Error('Failed to load OneSignal SDK'));
    document.head.appendChild(script);
  });
}

/**
 * Lazily loads and initializes the official OneSignal Web SDK v16.
 * Never prompts for notification permission automatically.
 */
export async function initOneSignalClient(appId: string): Promise<OneSignalSdk | null> {
  if (typeof window === 'undefined' || !appId.trim()) return null;
  const cleanAppId = appId.trim();

  if (
    (initializedAppId === cleanAppId || window.__glcOneSignalInitAppId === cleanAppId) &&
    window.OneSignal
  ) {
    initializedAppId = cleanAppId;
    return window.OneSignal;
  }

  if (!sdkLoadPromise) {
    sdkLoadPromise = (async () => {
      window.OneSignalDeferred = window.OneSignalDeferred || [];
      const hasScriptTag = Boolean(
        document.querySelector(
          'script[src="https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js"]'
        )
      );
      if (!hasScriptTag) {
        await loadScriptOnce('https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js');
      }

      return new Promise<OneSignalSdk | null>((resolve) => {
        const timeout = window.setTimeout(() => resolve(null), 8000);
        window.OneSignalDeferred!.push(async (OneSignal) => {
          try {
            if (
              initializedAppId !== cleanAppId &&
              window.__glcOneSignalInitAppId !== cleanAppId
            ) {
              await OneSignal.init({
                appId: cleanAppId,
                serviceWorkerPath: 'OneSignalSDKWorker.js',
                serviceWorkerParam: { scope: '/' },
                notifyButton: { enable: false },
                allowLocalhostAsSecureOrigin: window.location.hostname === 'localhost',
              });
              window.__glcOneSignalInitAppId = cleanAppId;
            }
            initializedAppId = cleanAppId;
            window.clearTimeout(timeout);
            resolve(OneSignal);
          } catch {
            window.clearTimeout(timeout);
            resolve(null);
          }
        });
      });
    })();
  }

  const sdk = await sdkLoadPromise;
  if (!sdk) {
    sdkLoadPromise = null;
  }
  return sdk;
}

export async function syncOneSignalUserIdentity(
  appId: string,
  userUid: string
): Promise<{ subscriptionId: string | null; optedIn: boolean }> {
  const sdk = await initOneSignalClient(appId);
  if (!sdk) return { subscriptionId: null, optedIn: false };
  try {
    await sdk.login(userUid);
  } catch {
    // Non-fatal if already logged in or blocked
  }
  return {
    subscriptionId: sdk.User?.PushSubscription?.id || null,
    optedIn: Boolean(sdk.User?.PushSubscription?.optedIn),
  };
}

/**
 * Explicit user-initiated push subscription flow.
 * Never re-prompts users who already denied permission.
 */
export async function subscribeOneSignalDevice(args: {
  appId: string;
  userUid: string;
}): Promise<{
  ok: boolean;
  subscriptionId: string | null;
  permission: NotificationPermission | 'unsupported';
  message: string;
}> {
  const guide = detectPushPlatformGuide();
  if (!guide.supportsWebPush) {
    return {
      ok: false,
      subscriptionId: null,
      permission: guide.browserPermission,
      message: guide.guidanceMessage,
    };
  }
  if (guide.browserPermission === 'denied') {
    return {
      ok: false,
      subscriptionId: null,
      permission: 'denied',
      message: guide.guidanceMessage,
    };
  }

  const sdk = await initOneSignalClient(args.appId);
  if (!sdk) {
    return {
      ok: false,
      subscriptionId: null,
      permission: guide.browserPermission,
      message: 'Could not initialize the OneSignal Web SDK. Check your connection and OneSignal App ID.',
    };
  }

  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      await sdk.Notifications.requestPermission();
    }
    if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
      return {
        ok: false,
        subscriptionId: null,
        permission: Notification.permission,
        message: 'Notification permission was declined. In-app reminders remain active.',
      };
    }

    await sdk.User.PushSubscription.optIn();

    // Link OneSignal external_id after opt-in without letting transient alias errors block subscription.
    if (args.userUid) {
      try {
        await sdk.login(args.userUid);
      } catch {
        // Non-fatal: subscription still succeeds in OneSignal dashboard
      }
    }

    // OneSignal Web SDK v16 can assign PushSubscription.id asynchronously shortly after optIn().
    let subId = sdk.User?.PushSubscription?.id || null;
    if (!subId) {
      for (let attempt = 0; attempt < 12; attempt++) {
        await new Promise((resolve) => window.setTimeout(resolve, 250));
        subId = sdk.User?.PushSubscription?.id || null;
        if (subId) break;
      }
    }

    return {
      ok: Boolean(subId),
      subscriptionId: subId,
      permission: 'granted',
      message: subId
        ? 'Push notifications enabled on this device.'
        : 'Permission granted. Finalizing device subscription — refresh in a moment.',
    };
  } catch (err) {
    return {
      ok: false,
      subscriptionId: null,
      permission: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
      message: err instanceof Error ? err.message : 'Unable to subscribe this device.',
    };
  }
}

export async function unsubscribeOneSignalDevice(appId: string): Promise<{
  ok: boolean;
  subscriptionId: string | null;
}> {
  const sdk = await initOneSignalClient(appId);
  if (!sdk) return { ok: false, subscriptionId: null };
  const existingId = sdk.User?.PushSubscription?.id || null;
  try {
    await sdk.User.PushSubscription.optOut();
    return { ok: true, subscriptionId: existingId };
  } catch {
    return { ok: false, subscriptionId: existingId };
  }
}

export function getClientOneSignalPlatformLabel(): {
  deviceLabel: string;
  platform: 'onesignal-android' | 'onesignal-ios' | 'onesignal-web';
} {
  const platform = detectHapticPlatform();
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (platform === 'android') {
    return {
      deviceLabel: /samsung/i.test(ua) ? 'Android (Samsung Browser)' : 'Android (Chrome / Web)',
      platform: 'onesignal-android',
    };
  }
  if (platform === 'ios') {
    return {
      deviceLabel: isStandalonePwa() ? 'iPhone / iPad (Home Screen App)' : 'iPhone / iPad (Safari)',
      platform: 'onesignal-ios',
    };
  }
  if (/Mac/i.test(ua)) return { deviceLabel: 'macOS Desktop Browser', platform: 'onesignal-web' };
  if (/Win/i.test(ua)) return { deviceLabel: 'Windows Desktop Browser', platform: 'onesignal-web' };
  return { deviceLabel: 'Web Browser', platform: 'onesignal-web' };
}
