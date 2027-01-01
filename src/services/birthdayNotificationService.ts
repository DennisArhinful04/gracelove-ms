import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_BIRTHDAY_SETTINGS, normalizeReminderDays } from '../lib/birthdayUtils';
import { CHURCH_ID } from '../lib/constants';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  DEFAULT_ONESIGNAL_APP_ID,
  detectPushPlatformGuide,
  getClientOneSignalPlatformLabel,
  subscribeOneSignalDevice,
  unsubscribeOneSignalDevice,
  type PushPlatformGuide,
} from '../lib/onesignalClient';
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

export type NotificationCategory =
  | 'birthday'
  | 'church_announcement'
  | 'department_announcement'
  | 'meeting_reminder'
  | 'event_reminder'
  | 'admin_alert'
  | 'member_admin';

export interface NotificationPublicConfig {
  provider: 'onesignal';
  configured: boolean;
  brevoConfigured: boolean;
  appId: string;
  sdkReady: boolean;
  missingPublicConfig: boolean;
  scheduleTimezone: 'Africa/Accra';
  defaultSendHourAccra: number;
}

export interface NotificationHistoryItem {
  id: number;
  category: string;
  title: string;
  message: string;
  recipientUid: string;
  recipientRole: string;
  branchId: string;
  provider: string;
  providerMessageId: string;
  status: string;
  errorMessage: string;
  createdAt: string;
}

export interface DeviceSubscriptionRecord {
  id: number;
  deviceLabel: string;
  platform: string;
  active: boolean;
  lastSeenAt: string;
  tokenPreview: string;
}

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

export async function fetchNotificationPublicConfig(): Promise<NotificationPublicConfig> {
  const fallbackAppId = (import.meta.env.VITE_ONESIGNAL_APP_ID || DEFAULT_ONESIGNAL_APP_ID).trim();
  try {
    const resp = await fetch('/api/notifications/config');
    if (resp.ok) {
      const data = (await resp.json()) as Partial<NotificationPublicConfig>;
      const resolvedAppId = String(data.appId || fallbackAppId || '').trim();
      return {
        provider: 'onesignal',
        configured: Boolean(data.configured),
        brevoConfigured: Boolean(data.brevoConfigured),
        appId: resolvedAppId,
        sdkReady: Boolean(resolvedAppId),
        missingPublicConfig: !resolvedAppId,
        scheduleTimezone: 'Africa/Accra',
        defaultSendHourAccra: Number.isFinite(Number(data.defaultSendHourAccra))
          ? Number(data.defaultSendHourAccra)
          : 6,
      };
    }
  } catch {
    // Fall back to public env value
  }
  return {
    provider: 'onesignal',
    configured: false,
    brevoConfigured: false,
    appId: fallbackAppId,
    sdkReady: Boolean(fallbackAppId),
    missingPublicConfig: !fallbackAppId,
    scheduleTimezone: 'Africa/Accra',
    defaultSendHourAccra: 6,
  };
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
        sendHourAccra: Number.isFinite(Number(d.sendHourAccra)) ? Number(d.sendHourAccra) : 6,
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

  // Mirror to Firestore so client views & rules stay consistent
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
  pushSent: number;
  emailsSent: number;
  skippedDuplicate: number;
  failed: number;
  onesignalConfigured: boolean;
  brevoConfigured: boolean;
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
 * via OneSignal Web Push and mirrors newly generated in-app birthday notifications
 * into Firestore `notifications` so leaders see them live inside the bell panel.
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
        email: m.email || '',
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
        console.warn('In-app birthday notification sync note:', err);
      }
    }
  }

  return {
    ok: true,
    checkedMembers: data.checkedMembers || 0,
    created: data.created || 0,
    pushSent: data.pushSent || 0,
    emailsSent: data.emailsSent || 0,
    skippedDuplicate: data.skippedDuplicate || 0,
    failed: data.failed || 0,
    onesignalConfigured: Boolean(data.onesignalConfigured),
    brevoConfigured: Boolean(data.brevoConfigured),
    inAppNotifications: inAppItems,
    message: data.message,
  };
}

export function defaultNotificationPreferences(): UserNotificationPreferences {
  return {
    birthdayRemindersEnabled: true,
    pushNotificationsEnabled: true,
    inAppRemindersEnabled: true,
    churchAnnouncementsEnabled: true,
    departmentAnnouncementsEnabled: true,
    meetingRemindersEnabled: true,
    eventRemindersEnabled: true,
    adminAlertsEnabled: true,
    memberAdminAlertsEnabled: true,
  };
}

export async function fetchMyNotificationPreferences(): Promise<UserNotificationPreferences> {
  try {
    const resp = await authedFetch('/api/notifications/preferences');
    if (resp.ok) {
      const data = (await resp.json()) as { preferences?: Partial<UserNotificationPreferences> };
      if (data.preferences) {
        return {
          ...defaultNotificationPreferences(),
          ...data.preferences,
        };
      }
    }
  } catch {
    // Fall back to defaults
  }
  return defaultNotificationPreferences();
}

export async function saveMyNotificationPreferences(
  actor: UserProfile,
  prefs: UserNotificationPreferences
): Promise<UserNotificationPreferences> {
  const payload: UserNotificationPreferences = {
    birthdayRemindersEnabled: prefs.birthdayRemindersEnabled !== false,
    pushNotificationsEnabled: prefs.pushNotificationsEnabled !== false,
    inAppRemindersEnabled: prefs.inAppRemindersEnabled !== false,
    churchAnnouncementsEnabled: prefs.churchAnnouncementsEnabled !== false,
    departmentAnnouncementsEnabled: prefs.departmentAnnouncementsEnabled !== false,
    meetingRemindersEnabled: prefs.meetingRemindersEnabled !== false,
    eventRemindersEnabled: prefs.eventRemindersEnabled !== false,
    adminAlertsEnabled: prefs.adminAlertsEnabled !== false,
    memberAdminAlertsEnabled: prefs.memberAdminAlertsEnabled !== false,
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
  subscriptionId?: string | null;
  platformGuide: PushPlatformGuide;
  message: string;
}

/**
 * Evaluates current OneSignal Web Push capability and platform guidance (no FCM).
 */
export function getPushConfigurationStatus(
  publicConfig?: Pick<NotificationPublicConfig, 'appId' | 'configured'> | null
): PushRegistrationStatus {
  const guide = detectPushPlatformGuide();
  const envAppId = (import.meta.env.VITE_ONESIGNAL_APP_ID || DEFAULT_ONESIGNAL_APP_ID).trim();
  const hasAppId = Boolean(publicConfig?.appId || envAppId);
  const serverReady = Boolean(publicConfig?.configured && hasAppId);

  if (!guide.supportsWebPush) {
    return {
      supported: false,
      configured: hasAppId,
      permission: guide.browserPermission,
      tokenRegistered: false,
      platformGuide: guide,
      message: guide.guidanceMessage,
    };
  }

  if (!hasAppId) {
    return {
      supported: true,
      configured: false,
      permission: guide.browserPermission,
      tokenRegistered: false,
      platformGuide: guide,
      message:
        'Push notifications are not enabled on the server yet. In-app reminders remain active.',
    };
  }

  if (!serverReady && publicConfig) {
    return {
      supported: true,
      configured: hasAppId,
      permission: guide.browserPermission,
      tokenRegistered: false,
      platformGuide: guide,
      message:
        'You can enable push notifications for this browser right now. In-app reminders remain active.',
    };
  }

  return {
    supported: true,
    configured: hasAppId,
    permission: guide.browserPermission,
    tokenRegistered: false,
    platformGuide: guide,
    message: guide.guidanceMessage,
  };
}

/**
 * Explicitly registers the current device via OneSignal Web SDK v16 and saves
 * the subscription ID in Cloud SQL under the signed-in user's UID.
 */
export async function registerCurrentDevicePushToken(
  actor: UserProfile,
  publicConfig?: Pick<NotificationPublicConfig, 'appId' | 'configured'> | null
): Promise<PushRegistrationStatus> {
  const base = getPushConfigurationStatus(publicConfig);
  const appId = (
    publicConfig?.appId ||
    import.meta.env.VITE_ONESIGNAL_APP_ID ||
    DEFAULT_ONESIGNAL_APP_ID
  ).trim();

  if (!base.supported || !appId) {
    return base;
  }

  const subResult = await subscribeOneSignalDevice({
    appId,
    userUid: actor.uid,
  });

  if (!subResult.ok || !subResult.subscriptionId) {
    return {
      ...base,
      permission: subResult.permission,
      tokenRegistered: false,
      subscriptionId: subResult.subscriptionId,
      message: subResult.message,
    };
  }

  const { deviceLabel, platform } = getClientOneSignalPlatformLabel();
  const resp = await authedFetch('/api/notifications/subscriptions', {
    method: 'POST',
    body: JSON.stringify({
      subscriptionId: subResult.subscriptionId,
      deviceLabel,
      platform,
    }),
  });
  if (!resp.ok) {
    throw new Error('Could not save your OneSignal device subscription.');
  }

  return {
    ...base,
    supported: true,
    configured: true,
    permission: 'granted',
    tokenRegistered: true,
    subscriptionId: subResult.subscriptionId,
    message: `Subscribed ${deviceLabel} for GraceLove Chapel OneSignal push notifications.`,
  };
}

export async function unsubscribeCurrentDevicePush(
  appId: string,
  knownSubscriptionId?: string | null
): Promise<{ ok: boolean; subscriptionId: string | null }> {
  const result = appId ? await unsubscribeOneSignalDevice(appId) : { ok: true, subscriptionId: knownSubscriptionId || null };
  const targetId = result.subscriptionId || knownSubscriptionId || null;
  if (targetId) {
    await authedFetch('/api/notifications/subscriptions', {
      method: 'DELETE',
      body: JSON.stringify({ subscriptionId: targetId }),
    }).catch(() => undefined);
  }
  return { ok: result.ok, subscriptionId: targetId };
}

export async function removeDevicePushToken(token: string): Promise<void> {
  await authedFetch('/api/notifications/subscriptions', {
    method: 'DELETE',
    body: JSON.stringify({ subscriptionId: token }),
  });
}

export async function fetchMyDeviceTokens(): Promise<DeviceSubscriptionRecord[]> {
  try {
    const resp = await authedFetch('/api/notifications/subscriptions');
    if (!resp.ok) return [];
    const data = (await resp.json()) as { subscriptions?: DeviceSubscriptionRecord[] };
    return Array.isArray(data.subscriptions) ? data.subscriptions : [];
  } catch {
    return [];
  }
}

export async function sendTestPushNotification(args?: {
  category?: NotificationCategory;
  subscriptionId?: string | null;
}): Promise<{ ok: boolean; configured: boolean; message: string; providerMessageId?: string }> {
  const resp = await authedFetch('/api/notifications/test', {
    method: 'POST',
    body: JSON.stringify({
      category: args?.category || 'church_announcement',
      subscriptionId: args?.subscriptionId || undefined,
    }),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    configured?: boolean;
    message?: string;
    error?: string;
    providerMessageId?: string;
  };
  if (!resp.ok && resp.status !== 200) {
    return {
      ok: false,
      configured: Boolean(data.configured),
      message: data.error || data.message || 'Could not send test notification.',
    };
  }
  return {
    ok: Boolean(data.ok),
    configured: Boolean(data.configured),
    message: data.message || 'Test notification request completed.',
    providerMessageId: data.providerMessageId,
  };
}

export async function fetchNotificationHistory(): Promise<{
  scope: 'system' | 'secretary' | 'department' | 'self';
  items: NotificationHistoryItem[];
}> {
  try {
    const resp = await authedFetch('/api/notifications/history');
    if (!resp.ok) return { scope: 'self', items: [] };
    const data = (await resp.json()) as {
      scope?: 'system' | 'secretary' | 'department' | 'self';
      items?: NotificationHistoryItem[];
    };
    return {
      scope: data.scope || 'self',
      items: Array.isArray(data.items) ? data.items : [],
    };
  } catch {
    return { scope: 'self', items: [] };
  }
}

export async function sendTestBirthdayEmail(): Promise<{
  ok: boolean;
  configured: boolean;
  message: string;
}> {
  const resp = await authedFetch('/api/notifications/test-email', {
    method: 'POST',
  });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    configured?: boolean;
    message?: string;
    error?: string;
  };
  if (!resp.ok || !data.ok) {
    return {
      ok: false,
      configured: Boolean(data.configured),
      message: data.error || data.message || 'Unable to send test email.',
    };
  }
  return {
    ok: true,
    configured: true,
    message: data.message || 'Test email sent to your inbox.',
  };
}
