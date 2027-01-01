import crypto from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from './index';
import {
  birthdayNotificationLogs,
  birthdaySettings,
  branches,
  departmentMemberships,
  departments,
  members,
  pushNotificationLogs,
  userDeviceTokens,
  userNotificationPreferences,
  users,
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
      churchAnnouncementsEnabled: true,
      departmentAnnouncementsEnabled: true,
      meetingRemindersEnabled: true,
      eventRemindersEnabled: true,
      adminAlertsEnabled: true,
      memberAdminAlertsEnabled: true,
    };
  }
  const r = rows[0];
  return {
    birthdayRemindersEnabled: r.birthdayRemindersEnabled,
    pushNotificationsEnabled: r.pushNotificationsEnabled,
    inAppRemindersEnabled: r.inAppRemindersEnabled,
    churchAnnouncementsEnabled: r.churchAnnouncementsEnabled,
    departmentAnnouncementsEnabled: r.departmentAnnouncementsEnabled,
    meetingRemindersEnabled: r.meetingRemindersEnabled,
    eventRemindersEnabled: r.eventRemindersEnabled,
    adminAlertsEnabled: r.adminAlertsEnabled,
    memberAdminAlertsEnabled: r.memberAdminAlertsEnabled,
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
      churchAnnouncementsEnabled: prefs.churchAnnouncementsEnabled !== false,
      departmentAnnouncementsEnabled: prefs.departmentAnnouncementsEnabled !== false,
      meetingRemindersEnabled: prefs.meetingRemindersEnabled !== false,
      eventRemindersEnabled: prefs.eventRemindersEnabled !== false,
      adminAlertsEnabled: prefs.adminAlertsEnabled !== false,
      memberAdminAlertsEnabled: prefs.memberAdminAlertsEnabled !== false,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userNotificationPreferences.uid,
      set: {
        birthdayRemindersEnabled: Boolean(prefs.birthdayRemindersEnabled),
        pushNotificationsEnabled: Boolean(prefs.pushNotificationsEnabled),
        inAppRemindersEnabled: Boolean(prefs.inAppRemindersEnabled),
        churchAnnouncementsEnabled: prefs.churchAnnouncementsEnabled !== false,
        departmentAnnouncementsEnabled: prefs.departmentAnnouncementsEnabled !== false,
        meetingRemindersEnabled: prefs.meetingRemindersEnabled !== false,
        eventRemindersEnabled: prefs.eventRemindersEnabled !== false,
        adminAlertsEnabled: prefs.adminAlertsEnabled !== false,
        memberAdminAlertsEnabled: prefs.memberAdminAlertsEnabled !== false,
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
  channel: 'in_app' | 'fcm' | 'in_app+fcm' | 'email' | 'onesignal' | 'in_app+onesignal' | 'in_app+onesignal+email';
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
      channel: r.channel as BirthdayNotificationLog['channel'],
      errorDetails: r.errorDetails || undefined,
      attemptCount: r.attemptCount,
    };
  });
}

export async function insertPushNotificationLogSql(args: {
  category: string;
  title: string;
  message: string;
  recipientUid?: string;
  recipientRole?: string;
  branchId?: string;
  departmentId?: string;
  provider?: string;
  providerMessageId?: string;
  status: 'sent' | 'failed' | 'not_configured' | 'skipped';
  errorMessage?: string;
  createdByUid?: string;
}): Promise<void> {
  await db.insert(pushNotificationLogs).values({
    category: args.category.slice(0, 48),
    title: args.title.slice(0, 140),
    message: args.message.slice(0, 400),
    recipientUid: (args.recipientUid || '').slice(0, 128),
    recipientRole: (args.recipientRole || '').slice(0, 40),
    branchId: (args.branchId || 'headquarters').slice(0, 64),
    departmentId: (args.departmentId || '').slice(0, 128),
    provider: (args.provider || 'onesignal').slice(0, 32),
    providerMessageId: (args.providerMessageId || '').slice(0, 128),
    status: args.status,
    errorMessage: (args.errorMessage || '').slice(0, 300),
    createdByUid: (args.createdByUid || 'system').slice(0, 128),
  });
}

export async function listPushNotificationLogsSql(args: {
  recipientUid?: string;
  branchIds?: string[];
  departmentIds?: string[];
  categories?: string[];
  limit?: number;
}) {
  const filters = [];
  if (args.recipientUid) {
    filters.push(eq(pushNotificationLogs.recipientUid, args.recipientUid));
  }
  if (args.branchIds && args.branchIds.length > 0) {
    filters.push(inArray(pushNotificationLogs.branchId, args.branchIds));
  }
  if (args.departmentIds && args.departmentIds.length > 0) {
    filters.push(inArray(pushNotificationLogs.departmentId, args.departmentIds));
  }
  if (args.categories && args.categories.length > 0) {
    filters.push(inArray(pushNotificationLogs.category, args.categories));
  }

  const rows =
    filters.length > 0
      ? await db
          .select()
          .from(pushNotificationLogs)
          .where(and(...filters))
          .orderBy(desc(pushNotificationLogs.createdAt))
          .limit(args.limit ?? 80)
      : await db
          .select()
          .from(pushNotificationLogs)
          .orderBy(desc(pushNotificationLogs.createdAt))
          .limit(args.limit ?? 80);

  return rows.map((r) => ({
    id: r.id,
    category: r.category,
    title: r.title,
    message: r.message,
    recipientUid: r.recipientUid,
    recipientRole: r.recipientRole,
    branchId: r.branchId,
    departmentId: r.departmentId,
    provider: r.provider,
    providerMessageId: r.providerMessageId,
    status: r.status,
    errorMessage: r.errorMessage,
    createdByUid: r.createdByUid,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function deactivateDeviceTokensByIdsSql(ids: string[]): Promise<void> {
  const clean = Array.from(new Set(ids.map((x) => x.trim()).filter(Boolean)));
  if (clean.length === 0) return;
  const hashes = clean.map((t) => hashToken(t));
  await db
    .update(userDeviceTokens)
    .set({ active: false })
    .where(inArray(userDeviceTokens.tokenHash, hashes));
}

export async function getSqlBirthdaySnapshot() {
  const [branchRows, deptRows, dmRows, memberRows, userRows] = await Promise.all([
    db.select().from(branches),
    db.select().from(departments),
    db.select().from(departmentMemberships),
    db.select().from(members).where(eq(members.status, 'active')),
    db.select().from(users),
  ]);

  return {
    branches: branchRows.map((b) => ({ branchId: b.branchId, name: b.name })),
    departments: deptRows.map((d) => ({ id: d.departmentId, branchId: d.branchId, name: d.name })),
    memberships: dmRows.map((dm) => ({
      memberId: dm.memberId,
      branchId: dm.branchId,
      departmentId: dm.departmentId,
    })),
    members: memberRows
      .filter((m) => Boolean(m.dateOfBirth && m.dateOfBirth.trim()))
      .map((m) => ({
        id: m.firestoreId || m.memberCode,
        branchId: m.branchId,
        firstName: m.firstName,
        lastName: m.lastName,
        email: m.email || '',
        dateOfBirth: m.dateOfBirth,
        photoURL: m.photoUrl || '',
        status: m.status,
      })),
    users: userRows.map((u) => ({
      uid: u.uid,
      displayName: u.displayName || u.email,
      email: u.email,
      role: u.role,
      accountStatus: 'active',
      branchIds: [] as string[],
      departmentIds: [] as string[],
    })),
  };
}

