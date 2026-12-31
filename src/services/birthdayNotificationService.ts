import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_BIRTHDAY_SETTINGS, normalizeReminderDays } from '../lib/birthdayUtils';
import { CHURCH_ID } from '../lib/constants';
import { auth, db, getMessagingIfSupported, handleFirestoreError, OperationType } from '../lib/firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  BirthdayNotificationLog,
  BirthdaySettings,
  Branch,
  Department,
  DepartmentMembership,
  Member,
  UserNotificationPreferences,
  UserProfile,
} from '../types/chms';

async function authedFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await auth.currentUser?.getIdToken();
  const headers = new Headers(init.headers || {});
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(url, { ...init, headers });
}

export async function fetchBirthdaySettings(): Promise<BirthdaySettings> {
  try {
    const resp = await authedFetch('/api/birthdays/settings');
    if (resp.ok) {
      const data = (await resp.json()) as { settings?: BirthdaySettings };
      if (data.settings) return data.settings;
    }
  } catch {
    // Fallback to Firestore
  }

  try {
    const snap = await getDoc(doc(db, 'birthdaySettings', CHURCH_ID));
    if (snap.exists()) {
      const d = snap.data();
      return {
        churchId: CHURCH_ID,
        enabled: Boolean(d.enabled),
        reminderDaysBefore: Array.isArray(d.reminderDaysBefore)
          ? normalizeReminderDays(d.reminderDaysBefore)
          : DEFAULT_BIRTHDAY_SETTINGS.reminderDaysBefore,
        sendHourAccra: Number.isFinite(Number(d.sendHourAccra)) ? Number(d.sendHourAccra) : 7,
        includeAge: Boolean(d.includeAge),
        updatedByUid: d.updatedByUid || '',
        updatedByName: d.updatedByName || '',
        updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : '',
      };
    }
  } catch {
    // Return defaults silently when unauthorized/offline
  }

  return { ...DEFAULT_BIRTHDAY_SETTINGS };
}

export async function saveBirthdaySettings(
  actor: UserProfile,
  settings: Omit<BirthdaySettings, 'churchId' | 'updatedAt' | 'updatedByUid' | 'updatedByName'>
): Promise<BirthdaySettings> {
  const normalizedDays = normalizeReminderDays(settings.reminderDaysBefore);
  const sendHour = Math.max(0, Math.min(23, Math.floor(settings.sendHourAccra)));
  const updatedAt = new Date().toISOString();

  const resp = await authedFetch('/api/birthdays/settings', {
    method: 'PUT',
    body: JSON.stringify({
      enabled: Boolean(settings.enabled),
      reminderDaysBefore: normalizedDays,
      sendHourAccra: sendHour,
      includeAge: Boolean(settings.includeAge),
    }),
  });
  if (!resp.ok) {
    const body = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || 'Unable to save birthday reminder settings.');
  }

  // Mirror to Firestore so Cloud Functions scheduled job uses the exact same settings
  const payload = {
    churchId: CHURCH_ID,
    enabled: Boolean(settings.enabled),
    reminderDaysBefore: normalizedDays,
    sendHourAccra: sendHour,
    includeAge: Boolean(settings.includeAge),
    updatedByUid: actor.uid,
    updatedByName: actor.displayName.slice(0, 120),
    updatedAt,
  };
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'birthdaySettings', CHURCH_ID), payload);
    batch.set(doc(db, 'auditLogs', `log-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`), {
      churchId: CHURCH_ID,
      branchId: 'headquarters',
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorName: actor.displayName.slice(0, 120),
      action: 'birthday_settings_updated',
      targetType: 'birthday_settings',
      targetId: CHURCH_ID,
      summary: `Updated birthday schedule (${normalizedDays.map((d) => (d === 0 ? 'day-of' : `${d}d`)).join(', ')}, ${String(sendHour).padStart(2, '0')}:00 GMT, ${settings.enabled ? 'enabled' : 'paused'}).`.slice(
        0,
        300
      ),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `birthdaySettings/${CHURCH_ID}`);
  }

  return payload;
}

export async function fetchBirthdayNotificationLogs(
  branchId?: string
): Promise<BirthdayNotificationLog[]> {
  const qs = branchId && branchId !== 'all' ? `?branchId=${encodeURIComponent(branchId)}` : '';
  const resp = await authedFetch(`/api/birthdays/logs${qs}`);
  if (!resp.ok) return [];
  const data = (await resp.json().catch(() => ({}))) as { logs?: BirthdayNotificationLog[] };
  return Array.isArray(data.logs) ? data.logs : [];
}

export interface RunBirthdayCheckResult {
  ok: boolean;
  checkedMembers: number;
  created: number;
  skippedDuplicate: number;
  failed: number;
  fcmConfigured: boolean;
  inAppNotifications: Array<{
    docId: string;
    branchId: string;
    memberId: string;
    recipientUid: string;
    title: string;
    message: string;
    imageUrl?: string;
  }>;
  message?: string;
}

/**
 * Triggers the server-side idempotent birthday reminder runner (Africa/Accra timezone)
 * and mirrors newly generated in-app birthday notifications into Firestore `notifications`
 * so every General Secretary and relevant Departmental Head sees them in real time.
 */
export async function runBirthdayCheckNow(args: {
  actor: UserProfile;
  members: Member[];
  branches: Branch[];
  departments: Department[];
  memberships: DepartmentMembership[];
  users: UserProfile[];
  referenceDateIso?: string;
}): Promise<RunBirthdayCheckResult> {
  const resp = await authedFetch('/api/birthdays/run', {
    method: 'POST',
    body: JSON.stringify({
      referenceDateIso: args.referenceDateIso || undefined,
      members: args.members.map((m) => ({
        id: m.id,
        branchId: m.branchId,
        firstName: m.firstName,
        lastName: m.lastName,
        dateOfBirth: m.dateOfBirth || '',
        photoURL: m.photoURL || '',
        status: m.status,
      })),
      branches: args.branches.map((b) => ({
        branchId: b.branchId,
        name: b.name,
      })),
      departments: args.departments.map((d) => ({
        id: d.id,
        branchId: d.branchId,
        name: d.name,
      })),
      memberships: args.memberships.map((dm) => ({
        memberId: dm.memberId,
        branchId: dm.branchId,
        departmentId: dm.departmentId,
      })),
      users: args.users.map((u) => ({
        uid: u.uid,
        displayName: u.displayName,
        email: u.email,
        role: u.role,
        accountStatus: u.accountStatus,
        branchIds: u.branchIds || [],
        departmentIds: u.departmentIds || [],
        notificationPreferences: u.notificationPreferences,
      })),
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as Partial<RunBirthdayCheckResult> & {
    error?: string;
  };
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Could not run birthday notification check.');
  }

  const inAppItems = Array.isArray(data.inAppNotifications) ? data.inAppNotifications : [];

  // Write idempotent in-app notifications to Firestore so the bell & Notifications panel update live
  if (inAppItems.length > 0) {
    const chunkSize = 20;
    for (let i = 0; i < inAppItems.length; i += chunkSize) {
      const slice = inAppItems.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const item of slice) {
        const safeId = item.docId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
        batch.set(
          doc(db, 'notifications', safeId),
          {
            id: safeId,
            churchId: CHURCH_ID,
            branchId: item.branchId || 'headquarters',
            title: item.title.slice(0, 120),
            message: item.message.slice(0, 240),
            category: 'birthday',
            targetModule: 'members',
            targetId: item.memberId,
            memberId: item.memberId,
            recipientUid: item.recipientUid,
            ...(item.imageUrl ? { imageUrl: item.imageUrl.slice(0, 1000) } : {}),
            createdBy: args.actor.uid,
            createdAt: serverTimestamp(),
          },
          { merge: false }
        );
      }
      try {
        await batch.commit();
      } catch (err) {
        // Ignore duplicate-doc collisions gracefully; idempotent ledger already tracked it
        console.warn('In-app birthday notification sync note:', err);
      }
    }
  }

  return {
    ok: true,
    checkedMembers: data.checkedMembers || 0,
    created: data.created || 0,
    skippedDuplicate: data.skippedDuplicate || 0,
    failed: data.failed || 0,
    fcmConfigured: Boolean(data.fcmConfigured),
    inAppNotifications: inAppItems,
    message: data.message,
  };
}

export async function fetchMyNotificationPreferences(): Promise<UserNotificationPreferences> {
  try {
    const resp = await authedFetch('/api/notifications/preferences');
    if (resp.ok) {
      const data = (await resp.json()) as { preferences?: UserNotificationPreferences };
      if (data.preferences) return data.preferences;
    }
  } catch {
    // Fall back to defaults
  }
  return {
    birthdayRemindersEnabled: true,
    pushNotificationsEnabled: true,
    inAppRemindersEnabled: true,
  };
}

export async function saveMyNotificationPreferences(
  actor: UserProfile,
  prefs: UserNotificationPreferences
): Promise<UserNotificationPreferences> {
  const payload: UserNotificationPreferences = {
    birthdayRemindersEnabled: Boolean(prefs.birthdayRemindersEnabled),
    pushNotificationsEnabled: Boolean(prefs.pushNotificationsEnabled),
    inAppRemindersEnabled: Boolean(prefs.inAppRemindersEnabled),
    updatedAt: new Date().toISOString(),
  };

  const resp = await authedFetch('/api/notifications/preferences', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const body = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || 'Could not update notification preferences.');
  }

  // Mirror onto own user profile in Firestore (permitted self-update field only)
  try {
    await setDoc(
      doc(db, 'users', actor.uid),
      {
        notificationPreferences: payload,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${actor.uid}`);
  }

  return payload;
}

export interface PushRegistrationStatus {
  supported: boolean;
  configured: boolean;
  permission: NotificationPermission | 'unsupported';
  tokenRegistered: boolean;
  message: string;
}

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS Mobile Browser';
  if (/Android/i.test(ua)) return 'Android Mobile Browser';
  if (/Mac/i.test(ua)) return 'macOS Desktop Browser';
  if (/Win/i.test(ua)) return 'Windows Desktop Browser';
  return 'Web Browser';
}

function simpleTokenDocId(token: string): string {
  let hash = 2166136261;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fcm-${(hash >>> 0).toString(36)}-${token.slice(-10).replace(/[^a-zA-Z0-9]/g, '')}`;
}

/**
 * Checks whether Web Push / Firebase Cloud Messaging is configured and permitted on this device.
 */
export function getPushConfigurationStatus(): PushRegistrationStatus {
  const hasWindow = typeof window !== 'undefined';
  const supported = hasWindow && 'Notification' in window && 'serviceWorker' in navigator;
  const vapidKey = (import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim();
  const permission: NotificationPermission | 'unsupported' = supported
    ? Notification.permission
    : 'unsupported';

  if (!supported) {
    return {
      supported: false,
      configured: Boolean(vapidKey),
      permission,
      tokenRegistered: false,
      message: 'This browser does not support background Web Push notifications. In-app notifications remain active.',
    };
  }
  if (!vapidKey) {
    return {
      supported: true,
      configured: false,
      permission,
      tokenRegistered: false,
      message: 'Set VITE_FIREBASE_VAPID_KEY from Firebase Console to enable device push alerts. In-app reminders are active.',
    };
  }
  return {
    supported: true,
    configured: true,
    permission,
    tokenRegistered: false,
    message:
      permission === 'granted'
        ? 'Push permission granted on this device.'
        : permission === 'denied'
        ? 'Browser notifications are blocked for this site. Re-enable them in browser settings.'
        : 'Click Enable Push Notifications to register this device.',
  };
}

/**
 * Requests notification permission, registers the service worker, retrieves an FCM device token,
 * and saves it securely to both Cloud SQL and Firestore under the signed-in user's UID.
 */
export async function registerCurrentDevicePushToken(
  actor: UserProfile
): Promise<PushRegistrationStatus> {
  const base = getPushConfigurationStatus();
  if (!base.supported || !base.configured) {
    return base;
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ...base,
      permission,
      tokenRegistered: false,
      message: 'Notification permission was not granted. In-app birthday reminders will still appear.',
    };
  }

  const messaging = await getMessagingIfSupported();
  if (!messaging) {
    return {
      ...base,
      permission,
      tokenRegistered: false,
      message: 'Firebase Cloud Messaging is unavailable in this browser context.',
    };
  }

  const swReg = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
  swReg.active?.postMessage({ type: 'INIT_FIREBASE', config: firebaseConfig });

  const { getToken } = await import('firebase/messaging');
  const vapidKey = (import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim();
  const token = await getToken(messaging, {
    vapidKey,
    serviceWorkerRegistration: swReg,
  });

  if (!token) {
    return {
      ...base,
      permission,
      tokenRegistered: false,
      message: 'Could not obtain a push notification token from Firebase Cloud Messaging.',
    };
  }

  const deviceLabel = getDeviceLabel();
  const resp = await authedFetch('/api/notifications/device-tokens', {
    method: 'POST',
    body: JSON.stringify({
      token,
      deviceLabel,
      platform: 'web',
    }),
  });
  if (!resp.ok) {
    throw new Error('Could not register device notification token.');
  }

  const tokenDocId = simpleTokenDocId(token);
  await setDoc(doc(db, 'userDeviceTokens', tokenDocId), {
    id: tokenDocId,
    uid: actor.uid,
    token,
    deviceLabel,
    platform: 'web',
    active: true,
    lastSeenAt: new Date().toISOString(),
  });

  return {
    supported: true,
    configured: true,
    permission: 'granted',
    tokenRegistered: true,
    message: `Registered ${deviceLabel} for GraceLove Chapel push reminders.`,
  };
}

export async function removeDevicePushToken(token: string): Promise<void> {
  await authedFetch('/api/notifications/device-tokens', {
    method: 'DELETE',
    body: JSON.stringify({ token }),
  });
  const tokenDocId = simpleTokenDocId(token);
  try {
    await deleteDoc(doc(db, 'userDeviceTokens', tokenDocId));
  } catch {
    // Ignore missing Firestore token doc
  }
}

export async function fetchMyDeviceTokens(): Promise<
  Array<{ id: number; deviceLabel: string; platform: string; active: boolean; lastSeenAt: string; tokenPreview: string }>
> {
  try {
    const resp = await authedFetch('/api/notifications/device-tokens');
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      tokens?: Array<{
        id: number;
        deviceLabel: string;
        platform: string;
        active: boolean;
        lastSeenAt: string;
        tokenPreview: string;
      }>;
    };
    return Array.isArray(data.tokens) ? data.tokens : [];
  } catch {
    return [];
  }
}
