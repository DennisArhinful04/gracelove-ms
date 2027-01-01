import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  activityLogs,
  adminAccessAuditLogs,
  adminAccessConfig,
  adminAccessSessions,
  branches,
  departments,
  emailDeliveryRecords,
  members,
  users,
} from './schema.ts';
import {
  generateOpaqueSessionToken,
  hashAdminPassword,
  hashSessionToken,
  timingSafeSecretEqual,
  verifyAdminPasswordHash,
} from '../lib/adminAccessCrypto.ts';
import {
  clampSessionDurationMinutes,
  DEFAULT_ELIGIBLE_ROLES,
  DEFAULT_ENABLED_SECTIONS,
  DEFAULT_SESSION_DURATION_MINUTES,
  evaluateRateLimit,
  nextRateLimitFailure,
  parseEligibleRolesJson,
  parseEnabledSectionsJson,
  sanitizeEligibleRoles,
  sanitizeEnabledSections,
  type RateLimitEntry,
} from '../lib/adminAccessUtils.ts';
import type {
  AdminAccessAuditLog,
  AdminAccessConfigRecord,
  AdminAccessElevatedStatus,
  AdminAccessPanelData,
  AdminAccessSectionId,
  UserRole,
} from '../types/chms';

const CHURCH_ID = 'gracelove-chapel';

function getEnvAdminPassword(): string {
  return (process.env.ADMIN_ACCESS_PASSWORD || '').trim();
}

export async function getAdminAccessConfigSql(): Promise<AdminAccessConfigRecord> {
  const envPw = getEnvAdminPassword();
  const rows = await db
    .select()
    .from(adminAccessConfig)
    .where(eq(adminAccessConfig.churchId, CHURCH_ID))
    .limit(1);

  if (rows.length === 0) {
    return {
      churchId: CHURCH_ID,
      enabled: Boolean(envPw),
      hasPassword: Boolean(envPw),
      hasDbPassword: false,
      usesEnvPassword: Boolean(envPw),
      sessionDurationMinutes: DEFAULT_SESSION_DURATION_MINUTES,
      enabledSections: [...DEFAULT_ENABLED_SECTIONS],
      eligibleRoles: [...DEFAULT_ELIGIBLE_ROLES],
      updatedAt: '',
      updatedByName: '',
    };
  }

  const r = rows[0];
  const hasDbHash = Boolean(r.passwordHash && r.passwordHash.length > 0);
  return {
    churchId: r.churchId,
    enabled: r.enabled,
    hasPassword: Boolean(envPw) || hasDbHash,
    hasDbPassword: hasDbHash,
    usesEnvPassword: Boolean(envPw),
    sessionDurationMinutes: clampSessionDurationMinutes(r.sessionDurationMinutes),
    enabledSections: parseEnabledSectionsJson(r.enabledSectionsJson),
    eligibleRoles: parseEligibleRolesJson(r.eligibleRolesJson),
    updatedByName: r.updatedByName || '',
    updatedAt: r.updatedAt.toISOString(),
  };
}

export async function updateAdminAccessSettingsSql(args: {
  enabled?: boolean;
  sessionDurationMinutes?: number;
  enabledSections?: AdminAccessSectionId[];
  eligibleRoles?: UserRole[];
  newPassword?: string;
  clearPassword?: boolean;
  updatedByUid: string;
  updatedByName: string;
}): Promise<AdminAccessConfigRecord> {
  const now = new Date();
  const existingRows = await db
    .select()
    .from(adminAccessConfig)
    .where(eq(adminAccessConfig.churchId, CHURCH_ID))
    .limit(1);
  const existing = existingRows[0];

  const nextEnabled =
    args.enabled !== undefined ? Boolean(args.enabled) : existing?.enabled ?? true;
  const nextDuration =
    args.sessionDurationMinutes !== undefined
      ? clampSessionDurationMinutes(args.sessionDurationMinutes)
      : clampSessionDurationMinutes(existing?.sessionDurationMinutes);
  const nextSections =
    args.enabledSections !== undefined
      ? sanitizeEnabledSections(args.enabledSections)
      : parseEnabledSectionsJson(existing?.enabledSectionsJson);
  const nextEligibleRoles =
    args.eligibleRoles !== undefined
      ? sanitizeEligibleRoles(args.eligibleRoles)
      : parseEligibleRolesJson(existing?.eligibleRolesJson);
  const hasNewPassword = Boolean(args.newPassword && args.newPassword.trim().length > 0);
  const nextPasswordHash = args.clearPassword
    ? ''
    : hasNewPassword
    ? hashAdminPassword(String(args.newPassword))
    : existing?.passwordHash || '';

  const safeUid = args.updatedByUid.slice(0, 128);
  const safeName = (args.updatedByName || 'Super Administrator').slice(0, 120);

  await db
    .insert(adminAccessConfig)
    .values({
      churchId: CHURCH_ID,
      enabled: nextEnabled,
      passwordHash: nextPasswordHash,
      sessionDurationMinutes: nextDuration,
      enabledSectionsJson: JSON.stringify(nextSections),
      eligibleRolesJson: JSON.stringify(nextEligibleRoles),
      updatedByUid: safeUid,
      updatedByName: safeName,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: adminAccessConfig.churchId,
      set: {
        enabled: nextEnabled,
        passwordHash: nextPasswordHash,
        sessionDurationMinutes: nextDuration,
        enabledSectionsJson: JSON.stringify(nextSections),
        eligibleRolesJson: JSON.stringify(nextEligibleRoles),
        updatedByUid: safeUid,
        updatedByName: safeName,
        updatedAt: now,
      },
    });

  // Immediately revoke existing elevated sessions when disabling, rotating, or deleting the password
  if (!nextEnabled || hasNewPassword || args.clearPassword) {
    await db.update(adminAccessSessions).set({ revoked: true });
  }

  return getAdminAccessConfigSql();
}

export async function verifyAdminAccessPassword(password: string): Promise<{
  valid: boolean;
  reason?: string;
  config: AdminAccessConfigRecord;
}> {
  const envPw = getEnvAdminPassword();
  const rows = await db
    .select()
    .from(adminAccessConfig)
    .where(eq(adminAccessConfig.churchId, CHURCH_ID))
    .limit(1);

  const config = await getAdminAccessConfigSql();
  const row = rows[0];

  if (!config.enabled) {
    return { valid: false, reason: 'Admin Access is currently disabled by the Super Administrator.', config };
  }

  // Configured server env secret always takes precedence over DB hash
  if (envPw) {
    const matches = timingSafeSecretEqual(password, envPw);
    return {
      valid: matches,
      reason: matches ? undefined : 'Incorrect Admin Access Password.',
      config,
    };
  }

  if (!row || !row.passwordHash) {
    return {
      valid: false,
      reason: 'Central Admin Access Password has not been configured yet by the Super Administrator.',
      config,
    };
  }

  const matches = verifyAdminPasswordHash(password, row.passwordHash);
  return {
    valid: matches,
    reason: matches ? undefined : 'Incorrect Admin Access Password.',
    config,
  };
}

export async function createAdminSessionSql(args: {
  uid: string;
  email: string;
  durationMinutes?: number;
}): Promise<{ sessionToken: string; expiresAt: Date; durationMinutes: number }> {
  const { rawToken, tokenHash } = generateOpaqueSessionToken();
  const durationMinutes = clampSessionDurationMinutes(args.durationMinutes);
  const expiresAt = new Date(Date.now() + durationMinutes * 60_000);

  await db.insert(adminAccessSessions).values({
    sessionTokenHash: tokenHash,
    uid: args.uid.slice(0, 128),
    email: args.email.slice(0, 160),
    expiresAt,
    revoked: false,
  });

  return { sessionToken: rawToken, expiresAt, durationMinutes };
}

export async function getValidAdminSessionSql(args: {
  uid: string;
  sessionToken?: string;
}): Promise<{
  valid: boolean;
  expired?: boolean;
  expiresAt?: string;
  enabledSections: AdminAccessSectionId[];
  eligibleRoles: UserRole[];
}> {
  if (!args.sessionToken || args.sessionToken.trim().length < 16) {
    return { valid: false, enabledSections: [], eligibleRoles: [] };
  }

  const config = await getAdminAccessConfigSql();
  if (!config.enabled) {
    return { valid: false, enabledSections: [], eligibleRoles: config.eligibleRoles };
  }

  const sessionTokenHash = hashSessionToken(args.sessionToken);
  const now = new Date();

  const rows = await db
    .select()
    .from(adminAccessSessions)
    .where(
      and(
        eq(adminAccessSessions.sessionTokenHash, sessionTokenHash),
        eq(adminAccessSessions.uid, args.uid)
      )
    )
    .limit(1);

  if (rows.length === 0) {
    return { valid: false, enabledSections: [], eligibleRoles: config.eligibleRoles };
  }

  const session = rows[0];
  if (session.revoked) {
    return { valid: false, enabledSections: [], eligibleRoles: config.eligibleRoles };
  }

  if (session.expiresAt.getTime() <= now.getTime()) {
    // Mark expired session revoked once so expiration is logged cleanly once
    await db
      .update(adminAccessSessions)
      .set({ revoked: true })
      .where(
        and(
          eq(adminAccessSessions.id, session.id),
          eq(adminAccessSessions.revoked, false)
        )
      );
    return {
      valid: false,
      expired: true,
      expiresAt: session.expiresAt.toISOString(),
      enabledSections: [],
      eligibleRoles: config.eligibleRoles,
    };
  }

  return {
    valid: true,
    expiresAt: session.expiresAt.toISOString(),
    enabledSections: config.enabledSections,
    eligibleRoles: config.eligibleRoles,
  };
}

export async function revokeAdminSessionByTokenSql(args: {
  uid: string;
  sessionToken: string;
}): Promise<boolean> {
  if (!args.sessionToken || args.sessionToken.trim().length < 16) return false;
  const sessionTokenHash = hashSessionToken(args.sessionToken);
  const result = await db
    .update(adminAccessSessions)
    .set({ revoked: true })
    .where(
      and(
        eq(adminAccessSessions.sessionTokenHash, sessionTokenHash),
        eq(adminAccessSessions.uid, args.uid),
        eq(adminAccessSessions.revoked, false)
      )
    )
    .returning({ id: adminAccessSessions.id });
  return result.length > 0;
}

export async function revokeAllAdminSessionsSql(): Promise<number> {
  const now = new Date();
  const rows = await db
    .update(adminAccessSessions)
    .set({ revoked: true })
    .where(
      and(
        eq(adminAccessSessions.revoked, false),
        gt(adminAccessSessions.expiresAt, now)
      )
    )
    .returning({ id: adminAccessSessions.id });
  return rows.length;
}

export async function countActiveAdminSessionsSql(): Promise<number> {
  const now = new Date();
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(adminAccessSessions)
    .where(
      and(
        eq(adminAccessSessions.revoked, false),
        gt(adminAccessSessions.expiresAt, now)
      )
    );
  return rows[0]?.count ?? 0;
}

export async function logAdminAccessAuditSql(args: {
  uid: string;
  email: string;
  displayName: string;
  originalRole?: string;
  elevatedStatus?: AdminAccessElevatedStatus;
  success: boolean;
  reason?: string;
  ipAddress?: string;
}): Promise<void> {
  await db.insert(adminAccessAuditLogs).values({
    uid: args.uid.slice(0, 128),
    email: args.email.slice(0, 160),
    displayName: (args.displayName || '').slice(0, 120),
    originalRole: (args.originalRole || '').slice(0, 64),
    elevatedStatus: (args.elevatedStatus || (args.success ? 'granted' : 'denied')).slice(0, 40),
    success: args.success,
    reason: (args.reason || '').slice(0, 200),
    ipAddress: (args.ipAddress || '').slice(0, 64),
  });
}

export async function listAdminAccessAuditLogsSql(limitCount = 100): Promise<AdminAccessAuditLog[]> {
  const safeLimit = Math.max(1, Math.min(200, Math.round(limitCount)));
  const rows = await db
    .select()
    .from(adminAccessAuditLogs)
    .orderBy(desc(adminAccessAuditLogs.createdAt))
    .limit(safeLimit);

  return rows.map((r) => ({
    id: r.id,
    uid: r.uid,
    email: r.email,
    displayName: r.displayName,
    originalRole: r.originalRole || '',
    elevatedStatus: r.elevatedStatus || (r.success ? 'granted' : 'denied'),
    success: r.success,
    reason: r.reason,
    ipAddress: r.ipAddress,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function getAdminAccessPanelDataSql(args: {
  enabledSections: AdminAccessSectionId[];
  expiresAt: string;
}): Promise<AdminAccessPanelData> {
  const sectionSet = new Set(args.enabledSections);
  const payload: AdminAccessPanelData = {
    enabledSections: args.enabledSections,
    expiresAt: args.expiresAt,
  };

  if (sectionSet.has('overview')) {
    const [branchRows, deptRows, memberRows, userCountRows] = await Promise.all([
      db.select().from(branches).orderBy(branches.name),
      db
        .select({ branchId: departments.branchId, count: sql<number>`count(*)::int` })
        .from(departments)
        .groupBy(departments.branchId),
      db
        .select({
          branchId: members.branchId,
          status: members.status,
          count: sql<number>`count(*)::int`,
        })
        .from(members)
        .groupBy(members.branchId, members.status),
      db.select({ count: sql<number>`count(*)::int` }).from(users),
    ]);

    const deptByBranch = new Map<string, number>();
    let totalDepartments = 0;
    for (const d of deptRows) {
      deptByBranch.set(d.branchId, d.count);
      totalDepartments += d.count;
    }

    const memberByBranch = new Map<string, number>();
    let totalMembers = 0;
    let activeMembers = 0;
    for (const m of memberRows) {
      if (m.status === 'archived') continue;
      memberByBranch.set(m.branchId, (memberByBranch.get(m.branchId) || 0) + m.count);
      totalMembers += m.count;
      if (m.status === 'active') activeMembers += m.count;
    }

    payload.overview = {
      totalBranches: branchRows.length,
      activeBranches: branchRows.filter((b) => b.status === 'active').length,
      totalDepartments,
      totalMembers,
      activeMembers,
      totalStaffAccounts: userCountRows[0]?.count ?? 0,
      branches: branchRows.map((b) => ({
        branchId: b.branchId,
        name: b.name,
        code: b.code,
        status: b.status,
        departmentCount: deptByBranch.get(b.branchId) || 0,
        memberCount: memberByBranch.get(b.branchId) || 0,
      })),
    };
  }

  if (sectionSet.has('directory')) {
    const userRows = await db
      .select({
        uid: users.uid,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .orderBy(users.displayName)
      .limit(200);

    payload.directory = userRows.map((u) => ({
      uid: u.uid,
      email: u.email,
      displayName: u.displayName || u.email,
      role: u.role,
      updatedAt: u.updatedAt.toISOString(),
    }));
  }

  if (sectionSet.has('activity')) {
    const [actRows, emailRows] = await Promise.all([
      db
        .select()
        .from(activityLogs)
        .orderBy(desc(activityLogs.createdAt))
        .limit(40),
      db
        .select({
          id: emailDeliveryRecords.id,
          recipientEmail: emailDeliveryRecords.recipientEmail,
          memberName: emailDeliveryRecords.memberName,
          notificationType: emailDeliveryRecords.notificationType,
          status: emailDeliveryRecords.status,
          provider: emailDeliveryRecords.provider,
          createdAt: emailDeliveryRecords.createdAt,
        })
        .from(emailDeliveryRecords)
        .orderBy(desc(emailDeliveryRecords.createdAt))
        .limit(25),
    ]);

    payload.activity = {
      activityLogs: actRows.map((l) => ({
        id: l.id,
        branchId: l.branchId,
        action: l.action,
        summary: l.summary,
        actorEmail: l.actorEmail,
        createdAt: l.createdAt.toISOString(),
      })),
      emailDeliveries: emailRows.map((e) => ({
        id: e.id,
        recipientEmail: e.recipientEmail,
        subject: e.memberName
          ? `${e.memberName} (${e.notificationType})`
          : e.notificationType || 'Notification',
        status: e.status,
        provider: e.provider,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }

  if (sectionSet.has('audit')) {
    payload.audit = await listAdminAccessAuditLogsSql(50);
  }

  return payload;
}

// In-memory rate limiter for failed admin access attempts per user+IP
const failedAttempts = new Map<string, RateLimitEntry>();

export function checkAdminAccessRateLimit(identifier: string): {
  locked: boolean;
  retryAfterSeconds: number;
} {
  const result = evaluateRateLimit(failedAttempts.get(identifier));
  if (result.expiredLock) {
    failedAttempts.delete(identifier);
  }
  return { locked: result.locked, retryAfterSeconds: result.retryAfterSeconds };
}

export function recordAdminAccessFailure(identifier: string): void {
  const next = nextRateLimitFailure(failedAttempts.get(identifier));
  failedAttempts.set(identifier, next);
}

export function clearAdminAccessFailure(identifier: string): void {
  failedAttempts.delete(identifier);
}
