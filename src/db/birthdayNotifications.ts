import crypto from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from './index';
import {
  birthdayNotificationLogs,
  birthdaySettings,
  userDeviceTokens,
  userNotificationPreferences,
} from './schema';
import {
  DEFAULT_BIRTHDAY_SETTINGS,
  normalizeReminderDays,
} from '../lib/birthdayUtils';
import type {
  BirthdayDeliveryStatus,
  BirthdayNotificationLog,
  BirthdaySettings,
  UserNotificationPreferences,
} from '../types/chms';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

export async function getBirthdaySettingsSql(): Promise<BirthdaySettings> {
  const rows = await db
    .select()
    .from(birthdaySettings)
    .where(eq(birthdaySettings.churchId, 'gracelove-chapel'))
    .limit(1);

  if (rows.length === 0) {
    return { ...DEFAULT_BIRTHDAY_SETTINGS };
  }

  const r = rows[0];
  let days: number[] = [...DEFAULT_BIRTHDAY_SETTINGS.reminderDaysBefore];
  try {
    const parsed = JSON.parse(r.reminderDaysJson);
    if (Array.isArray(parsed)) days = normalizeReminderDays(parsed);
  } catch {
    // Use default
  }

  return {
    churchId: r.churchId,
    enabled: r.enabled,
    reminderDaysBefore: days,
    sendHourAccra: r.sendHourAccra,
    includeAge: r.includeAge,
    updatedByUid: r.updatedByUid || undefined,
    updatedByName: r.updatedByName || undefined,
    updatedAt: r.updatedAt.toISOString(),
  };
}

export async function upsertBirthdaySettingsSql(args: {
  enabled: boolean;
  reminderDaysBefore: number[];
  sendHourAccra: number;
  includeAge: boolean;
  updatedByUid: string;
  updatedByName: string;
}): Promise<BirthdaySettings> {
  const days = normalizeReminderDays(args.reminderDaysBefore);
  const hour = Math.max(0, Math.min(23, Math.floor(args.sendHourAccra)));
  const now = new Date();

  await db
    .insert(birthdaySettings)
    .values({
      churchId: 'gracelove-chapel',
      enabled: Boolean(args.enabled),
      reminderDaysJson: JSON.stringify(days),
      sendHourAccra: hour,
      includeAge: Boolean(args.includeAge),
      updatedByUid: args.updatedByUid.slice(0, 128),
      updatedByName: args.updatedByName.slice(0, 120),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: birthdaySettings.churchId,
      set: {
        enabled: Boolean(args.enabled),
        reminderDaysJson: JSON.stringify(days),
        sendHourAccra: hour,
        includeAge: Boolean(args.includeAge),
        updatedByUid: args.updatedByUid.slice(0, 128),
        updatedByName: args.updatedByName.slice(0, 120),
        updatedAt: now,
      },
    });

  return getBirthdaySettingsSql();
}

export async function getUserNotificationPreferencesSql(
  uid: string
): Promise<UserNotificationPreferences> {
  const rows = await db
    .select()
    .from(userNotificationPreferences)
    .where(eq(userNotificationPreferences.uid, uid))
    .limit(1);

  if (rows.length === 0) {
    return {
      birthdayRemindersEnabled: true,
      pushNotificationsEnabled: true,
      inAppRemindersEnabled: true,
    };
  }
  const r = rows[0];
  return {
    birthdayRemindersEnabled: r.birthdayRemindersEnabled,
    pushNotificationsEnabled: r.pushNotificationsEnabled,
    inAppRemindersEnabled: r.inAppRemindersEnabled,
    updatedAt: r.updatedAt.toISOString(),
  };
}

export async function getAllDisabledBirthdayRecipientUidsSql(): Promise<Set<string>> {
  const rows = await db
    .select({ uid: userNotificationPreferences.uid })
    .from(userNotificationPreferences)
    .where(eq(userNotificationPreferences.birthdayRemindersEnabled, false));
  return new Set(rows.map((r) => r.uid));
}

export async function upsertUserNotificationPreferencesSql(
  uid: string,
  prefs: UserNotificationPreferences
): Promise<UserNotificationPreferences> {
  const now = new Date();
  await db
    .insert(userNotificationPreferences)
    .values({
      uid,
      birthdayRemindersEnabled: Boolean(prefs.birthdayRemindersEnabled),
      pushNotificationsEnabled: Boolean(prefs.pushNotificationsEnabled),
      inAppRemindersEnabled: Boolean(prefs.inAppRemindersEnabled),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userNotificationPreferences.uid,
      set: {
        birthdayRemindersEnabled: Boolean(prefs.birthdayRemindersEnabled),
        pushNotificationsEnabled: Boolean(prefs.pushNotificationsEnabled),
        inAppRemindersEnabled: Boolean(prefs.inAppRemindersEnabled),
        updatedAt: now,
      },
    });
  return getUserNotificationPreferencesSql(uid);
}

export async function upsertUserDeviceTokenSql(args: {
  uid: string;
  token: string;
  deviceLabel?: string;
  platform?: string;
}): Promise<void> {
  const cleanToken = args.token.trim();
  const tokenHash = hashToken(cleanToken);
  const now = new Date();

  await db
    .insert(userDeviceTokens)
    .values({
      tokenHash,
      uid: args.uid,
      token: cleanToken,
      deviceLabel: (args.deviceLabel || 'Web Browser').slice(0, 80),
      platform: (args.platform || 'web').slice(0, 24),
      active: true,
      lastSeenAt: now,
    })
    .onConflictDoUpdate({
      target: userDeviceTokens.tokenHash,
      set: {
        uid: args.uid,
        deviceLabel: (args.deviceLabel || 'Web Browser').slice(0, 80),
        platform: (args.platform || 'web').slice(0, 24),
        active: true,
        lastSeenAt: now,
      },
    });
}

export async function listUserDeviceTokensSql(uid: string) {
  const rows = await db
    .select()
    .from(userDeviceTokens)
    .where(eq(userDeviceTokens.uid, uid))
    .orderBy(desc(userDeviceTokens.lastSeenAt));
  return rows.map((r) => ({
    id: r.id,
    deviceLabel: r.deviceLabel,
    platform: r.platform,
    active: r.active,
    lastSeenAt: r.lastSeenAt.toISOString(),
    tokenPreview: r.token.length > 14 ? `…${r.token.slice(-10)}` : '…',
  }));
}

export async function getActiveDeviceTokensForUsersSql(uids: string[]) {
  if (uids.length === 0) return [];
  return db
    .select()
    .from(userDeviceTokens)
    .where(and(inArray(userDeviceTokens.uid, uids), eq(userDeviceTokens.active, true)));
}

export async function deactivateDeviceTokenSql(token: string, uid?: string): Promise<void> {
  const tokenHash = hashToken(token);
  const condition = uid
    ? and(eq(userDeviceTokens.tokenHash, tokenHash), eq(userDeviceTokens.uid, uid))
    : eq(userDeviceTokens.tokenHash, tokenHash);
  await db.update(userDeviceTokens).set({ active: false }).where(condition);
}

export async function findBirthdayLogByKeySql(idempotencyKey: string) {
  const rows = await db
    .select()
    .from(birthdayNotificationLogs)
    .where(eq(birthdayNotificationLogs.idempotencyKey, idempotencyKey))
    .limit(1);
  return rows[0] || null;
}

export async function upsertBirthdayLogSql(args: {
  idempotencyKey: string;
  memberId: string;
  memberName: string;
  memberPhotoUrl?: string;
  branchId: string;
  branchName: string;
  departmentNames: string[];
  birthdayDate: string;
  birthdayYear: number;
  notificationType: string;
  recipientUid: string;
  recipientName: string;
  recipientRole: string;
  scheduledDate: string;
  sentAt?: string;
  deliveryStatus: BirthdayDeliveryStatus;
  channel: 'in_app' | 'fcm' | 'in_app+fcm' | 'email';
  errorDetails?: string;
  attemptCount?: number;
}): Promise<void> {
  const now = new Date();
  await db
    .insert(birthdayNotificationLogs)
    .values({
      idempotencyKey: args.idempotencyKey.slice(0, 180),
      memberId: args.memberId.slice(0, 128),
      memberName: args.memberName.slice(0, 160),
      memberPhotoUrl: (args.memberPhotoUrl || '').slice(0, 1000),
      branchId: args.branchId.slice(0, 64),
      branchName: args.branchName.slice(0, 120),
      departmentNamesJson: JSON.stringify(args.departmentNames || []),
      birthdayDate: args.birthdayDate.slice(0, 20),
      birthdayYear: args.birthdayYear,
      notificationType: args.notificationType.slice(0, 40),
      recipientUid: args.recipientUid.slice(0, 128),
      recipientName: args.recipientName.slice(0, 120),
      recipientRole: args.recipientRole.slice(0, 40),
      scheduledDate: args.scheduledDate.slice(0, 20),
      sentAt: (args.sentAt || '').slice(0, 40),
      deliveryStatus: args.deliveryStatus,
      channel: args.channel,
      errorDetails: (args.errorDetails || '').slice(0, 300),
      attemptCount: args.attemptCount ?? 1,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: birthdayNotificationLogs.idempotencyKey,
      set: {
        sentAt: (args.sentAt || '').slice(0, 40),
        deliveryStatus: args.deliveryStatus,
        channel: args.channel,
        errorDetails: (args.errorDetails || '').slice(0, 300),
        attemptCount: args.attemptCount ?? 1,
        updatedAt: now,
      },
    });
}

export async function listBirthdayLogsSql(args: {
  branchId?: string;
  recipientUid?: string;
  limit?: number;
}): Promise<BirthdayNotificationLog[]> {
  const filters = [];
  if (args.branchId && args.branchId !== 'all') {
    filters.push(eq(birthdayNotificationLogs.branchId, args.branchId));
  }
  if (args.recipientUid) {
    filters.push(eq(birthdayNotificationLogs.recipientUid, args.recipientUid));
  }

  const query =
    filters.length > 0
      ? db
          .select()
          .from(birthdayNotificationLogs)
          .where(and(...filters))
          .orderBy(desc(birthdayNotificationLogs.updatedAt))
          .limit(args.limit ?? 100)
      : db
          .select()
          .from(birthdayNotificationLogs)
          .orderBy(desc(birthdayNotificationLogs.updatedAt))
          .limit(args.limit ?? 100);

  const rows = await query;
  return rows.map((r) => {
    let departmentNames: string[] = [];
    try {
      const parsed = JSON.parse(r.departmentNamesJson);
      if (Array.isArray(parsed)) departmentNames = parsed.map(String);
    } catch {
      departmentNames = [];
    }
    return {
      id: String(r.id),
      idempotencyKey: r.idempotencyKey,
      memberId: r.memberId,
      memberName: r.memberName,
      memberPhotoUrl: r.memberPhotoUrl || undefined,
      branchId: r.branchId,
      branchName: r.branchName,
      departmentNames,
      birthdayDate: r.birthdayDate,
      birthdayYear: r.birthdayYear,
      notificationType: r.notificationType,
      recipientUid: r.recipientUid,
      recipientName: r.recipientName,
      recipientRole: r.recipientRole,
      scheduledDate: r.scheduledDate,
      sentAt: r.sentAt || undefined,
      deliveryStatus: r.deliveryStatus as BirthdayDeliveryStatus,
      channel: r.channel as 'in_app' | 'fcm' | 'in_app+fcm' | 'email',
      errorDetails: r.errorDetails || undefined,
      attemptCount: r.attemptCount,
    };
  });
}
