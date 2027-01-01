import { and, desc, eq, inArray, lte, or } from 'drizzle-orm';
import { db } from './index.ts';
import {
  activityLogs,
  attendanceRecords,
  branches,
  departmentMemberships,
  departments,
  members,
  qrSubmissions,
  registrationBatches,
  scheduledEmails,
  users,
} from './schema.ts';

function normalizePhone(phone: string): string {
  const digits = (phone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('233') && digits.length >= 12) {
    return `0${digits.slice(3)}`;
  }
  return digits;
}

function normalizeEmail(email: string): string {
  return (email || '').trim().toLowerCase();
}

function parseDepartmentNamesJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

function parseRecipientEmailsJson(raw: string | null | undefined): Array<{ name: string; email: string }> {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => {
        if (typeof item === 'string') return { name: 'Member', email: item.trim() };
        if (item && typeof item === 'object' && 'email' in item) {
          const obj = item as { name?: string; email?: string };
          return {
            name: String(obj.name || 'Member').trim(),
            email: String(obj.email || '').trim(),
          };
        }
        return null;
      })
      .filter((x): x is { name: string; email: string } => Boolean(x && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.email)));
  } catch {
    return [];
  }
}

function generateReferenceCode(branchCode: string): string {
  const clean = (branchCode || 'GLC').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || 'GLC';
  const ts = Date.now().toString(36).toUpperCase().slice(-4);
  const rand = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4).padEnd(4, 'X');
  return `REG-${clean}-${ts}${rand}`;
}

export async function ensureSqlUser(uid: string, email: string, displayName = ''): Promise<void> {
  if (!uid) return;
  try {
    const normalizedEmail = (email || '').trim().toLowerCase();
    const insertRole = normalizedEmail === 'dennisarhinful04@gmail.com' ? 'super_admin' : 'general_member';
    await db
      .insert(users)
      .values({
        uid,
        email: email || `${uid}@gracelove.local`,
        displayName: displayName || '',
        role: insertRole,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          ...(email ? { email } : {}),
          ...(displayName ? { displayName } : {}),
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error('Database ensureSqlUser failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertBranchDirectorySql(args: {
  branchId: string;
  name: string;
  code: string;
  status?: string;
  departmentNames?: string[];
}) {
  try {
    const code = args.code.trim().toUpperCase();
    const deptJson = JSON.stringify(
      Array.from(new Set((args.departmentNames || []).map((d) => d.trim()).filter(Boolean))).slice(0, 40)
    );
    const [row] = await db
      .insert(branches)
      .values({
        branchId: args.branchId,
        name: args.name.trim().slice(0, 120),
        code,
        status: args.status || 'active',
        departmentNamesJson: deptJson,
      })
      .onConflictDoUpdate({
        target: branches.branchId,
        set: {
          name: args.name.trim().slice(0, 120),
          code,
          status: args.status || 'active',
          departmentNamesJson: deptJson,
        },
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Database upsertBranchDirectorySql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function ensureBranchExistsSql(branchId: string, branchName?: string, branchCode?: string) {
  if (!branchId || branchId === 'all' || branchId === 'headquarters') return;
  const existingBranch = await db
    .select()
    .from(branches)
    .where(eq(branches.branchId, branchId))
    .limit(1);
  if (existingBranch.length === 0) {
    await upsertBranchDirectorySql({
      branchId,
      name: branchName || branchId,
      code: branchCode || `GLC-${branchId.slice(0, 4).toUpperCase()}`,
      status: 'active',
    });
  }
}

export async function upsertDepartmentSql(args: {
  departmentId: string;
  branchId: string;
  branchName?: string;
  branchCode?: string;
  name: string;
  category?: string;
  status?: string;
}) {
  try {
    await ensureBranchExistsSql(args.branchId, args.branchName, args.branchCode);

    const [row] = await db
      .insert(departments)
      .values({
        departmentId: args.departmentId,
        branchId: args.branchId,
        name: args.name.trim().slice(0, 120),
        category: (args.category || 'Ministry').slice(0, 80),
        status: args.status || 'active',
      })
      .onConflictDoUpdate({
        target: departments.departmentId,
        set: {
          name: args.name.trim().slice(0, 120),
          category: (args.category || 'Ministry').slice(0, 80),
          status: args.status || 'active',
        },
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Database upsertDepartmentSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createRegistrationBatchSql(args: {
  token: string;
  branchId: string;
  branchName: string;
  branchCode: string;
  title: string;
  expiresAt?: string | null;
  createdByUid?: string;
  createdByEmail?: string;
  createdByName?: string;
}) {
  try {
    await upsertBranchDirectorySql({
      branchId: args.branchId,
      name: args.branchName,
      code: args.branchCode,
      status: 'active',
    });

    if (args.createdByUid) {
      await ensureSqlUser(args.createdByUid, args.createdByEmail || '', args.createdByName || '');
    }

    const expiresDate =
      args.expiresAt && !Number.isNaN(Date.parse(args.expiresAt)) ? new Date(args.expiresAt) : null;

    const [row] = await db
      .insert(registrationBatches)
      .values({
        token: args.token,
        branchId: args.branchId,
        title: args.title.trim().slice(0, 140),
        status: 'OPEN',
        expiresAt: expiresDate,
        createdByUid: args.createdByUid || null,
      })
      .onConflictDoUpdate({
        target: registrationBatches.token,
        set: {
          title: args.title.trim().slice(0, 140),
          status: 'OPEN',
          expiresAt: expiresDate,
        },
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Database createRegistrationBatchSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function closeRegistrationBatchSql(token: string) {
  try {
    const [row] = await db
      .update(registrationBatches)
      .set({ status: 'CLOSED' })
      .where(eq(registrationBatches.token, token))
      .returning();
    return row || null;
  } catch (error) {
    console.error('Database closeRegistrationBatchSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export interface PublicBatchLookupResult {
  token: string;
  title: string;
  status: string;
  expiresAt: string | null;
  branchId: string;
  branchCode: string;
  branchName: string;
  branchStatus: string;
  departmentNames: string[];
}

export async function getBatchByTokenSql(token: string): Promise<PublicBatchLookupResult | null> {
  try {
    const rows = await db
      .select({
        token: registrationBatches.token,
        title: registrationBatches.title,
        status: registrationBatches.status,
        expiresAt: registrationBatches.expiresAt,
        branchId: branches.branchId,
        branchCode: branches.code,
        branchName: branches.name,
        branchStatus: branches.status,
        departmentNamesJson: branches.departmentNamesJson,
      })
      .from(registrationBatches)
      .innerJoin(branches, eq(registrationBatches.branchId, branches.branchId))
      .where(eq(registrationBatches.token, token))
      .limit(1);

    if (rows.length === 0) return null;
    const r = rows[0];
    return {
      token: r.token,
      title: r.title,
      status: r.status,
      expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null,
      branchId: r.branchId,
      branchCode: r.branchCode,
      branchName: r.branchName,
      branchStatus: r.branchStatus,
      departmentNames: parseDepartmentNamesJson(r.departmentNamesJson),
    };
  } catch (error) {
    console.error('Database getBatchByTokenSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getActiveBranchByCodeSql(branchCode: string) {
  try {
    const code = branchCode.trim().toUpperCase();
    const rows = await db
      .select()
      .from(branches)
      .where(and(eq(branches.code, code), eq(branches.status, 'active')))
      .limit(1);

    if (rows.length === 0) return null;
    const b = rows[0];
    return {
      branchId: b.branchId,
      branchCode: b.code,
      branchName: b.name,
      status: b.status,
      departmentNames: parseDepartmentNamesJson(b.departmentNamesJson),
    };
  } catch (error) {
    console.error('Database getActiveBranchByCodeSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createPublicQrSubmissionSql(args: {
  source: 'BATCH_QR' | 'SINGLE_QR';
  branchId: string;
  branchCode: string;
  batchToken?: string | null;
  fullName: string;
  phone: string;
  email?: string;
  gender: string;
  departmentOfInterest?: string;
}) {
  try {
    const normPhone = normalizePhone(args.phone);
    const normEmail = normalizeEmail(args.email || '');

    const dupConditions = [];
    if (normPhone) dupConditions.push(eq(qrSubmissions.normalizedPhone, normPhone));
    if (normEmail) dupConditions.push(eq(qrSubmissions.normalizedEmail, normEmail));

    let isDuplicate = false;
    let duplicateReason: 'phone' | 'email' | 'both' | undefined;

    if (dupConditions.length > 0) {
      const existing = await db
        .select({
          normalizedPhone: qrSubmissions.normalizedPhone,
          normalizedEmail: qrSubmissions.normalizedEmail,
        })
        .from(qrSubmissions)
        .where(
          and(
            eq(qrSubmissions.branchId, args.branchId),
            dupConditions.length === 2 ? or(dupConditions[0], dupConditions[1]) : dupConditions[0]
          )
        )
        .limit(5);

      if (existing.length > 0) {
        const phoneMatched = Boolean(
          normPhone && existing.some((e) => e.normalizedPhone === normPhone)
        );
        const emailMatched = Boolean(
          normEmail && existing.some((e) => e.normalizedEmail === normEmail)
        );
        if (phoneMatched && emailMatched) {
          isDuplicate = true;
          duplicateReason = 'both';
        } else if (phoneMatched) {
          isDuplicate = true;
          duplicateReason = 'phone';
        } else if (emailMatched) {
          isDuplicate = true;
          duplicateReason = 'email';
        }
      }
    }

    const submissionId = `qrsql-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const referenceCode = generateReferenceCode(args.branchCode);
    const status = isDuplicate ? 'duplicate_flagged' : 'pending';

    const [inserted] = await db
      .insert(qrSubmissions)
      .values({
        submissionId,
        referenceCode,
        branchId: args.branchId,
        branchCode: args.branchCode.toUpperCase(),
        source: args.source,
        batchToken: args.batchToken || null,
        fullName: args.fullName.trim().slice(0, 120),
        phone: args.phone.trim().slice(0, 32),
        normalizedPhone: normPhone,
        email: (args.email || '').trim().slice(0, 160),
        normalizedEmail: normEmail,
        gender: args.gender || 'unspecified',
        departmentOfInterest: (args.departmentOfInterest || '').trim().slice(0, 100),
        status,
      })
      .returning();

    return {
      submissionId: inserted.submissionId,
      referenceCode: inserted.referenceCode,
      status: inserted.status,
      submittedAtIso: inserted.submittedAt.toISOString(),
      duplicate: isDuplicate,
      duplicateReason,
    };
  } catch (error) {
    console.error('Database createPublicQrSubmissionSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listQrSubmissionsSql(filters?: { batchToken?: string; branchId?: string }) {
  try {
    const conds = [];
    if (filters?.batchToken) {
      conds.push(eq(qrSubmissions.batchToken, filters.batchToken));
    }
    if (filters?.branchId) {
      conds.push(eq(qrSubmissions.branchId, filters.branchId));
    }

    const rows =
      conds.length > 0
        ? await db
            .select()
            .from(qrSubmissions)
            .where(conds.length === 2 ? and(conds[0], conds[1]) : conds[0])
            .orderBy(desc(qrSubmissions.submittedAt))
            .limit(250)
        : await db
            .select()
            .from(qrSubmissions)
            .orderBy(desc(qrSubmissions.submittedAt))
            .limit(250);

    return rows.map((r) => ({
      id: r.submissionId,
      referenceCode: r.referenceCode,
      churchId: 'gracelove-chapel',
      branchId: r.branchId,
      branchCode: r.branchCode,
      source: r.source as 'BATCH_QR' | 'SINGLE_QR',
      batchToken: r.batchToken || undefined,
      fullName: r.fullName,
      phone: r.phone,
      email: r.email || undefined,
      gender: r.gender as 'male' | 'female' | 'unspecified',
      departmentOfInterest: r.departmentOfInterest || undefined,
      status: r.status as 'pending' | 'imported' | 'duplicate_flagged' | 'dismissed',
      importedMemberId: r.importedMemberId || undefined,
      submittedAtIso: r.submittedAt.toISOString(),
      createdAt: r.submittedAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database listQrSubmissionsSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getQrSubmissionByIdSql(submissionId: string) {
  try {
    const rows = await db
      .select({
        submissionId: qrSubmissions.submissionId,
        branchId: qrSubmissions.branchId,
        status: qrSubmissions.status,
      })
      .from(qrSubmissions)
      .where(eq(qrSubmissions.submissionId, submissionId))
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    console.error('Database getQrSubmissionByIdSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateQrSubmissionStatusSql(args: {
  submissionId: string;
  status: 'pending' | 'imported' | 'duplicate_flagged' | 'dismissed';
  importedMemberId?: string;
}) {
  try {
    const [updated] = await db
      .update(qrSubmissions)
      .set({
        status: args.status,
        ...(args.importedMemberId ? { importedMemberId: args.importedMemberId } : {}),
      })
      .where(eq(qrSubmissions.submissionId, args.submissionId))
      .returning();
    return updated || null;
  } catch (error) {
    console.error('Database updateQrSubmissionStatusSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function syncDepartmentMembershipSql(args: {
  membershipId: string;
  branchId: string;
  branchName?: string;
  branchCode?: string;
  departmentId: string;
  departmentName: string;
  memberId: string;
  memberName: string;
  memberEmail?: string;
  roleLabel?: string;
}) {
  try {
    await upsertDepartmentSql({
      departmentId: args.departmentId,
      branchId: args.branchId,
      branchName: args.branchName,
      branchCode: args.branchCode,
      name: args.departmentName,
      status: 'active',
    });

    const [row] = await db
      .insert(departmentMemberships)
      .values({
        membershipId: args.membershipId,
        branchId: args.branchId,
        departmentId: args.departmentId,
        memberId: args.memberId,
        memberName: args.memberName.trim().slice(0, 120),
        memberEmail: (args.memberEmail || '').trim().toLowerCase().slice(0, 160),
        roleLabel: (args.roleLabel || '').trim().slice(0, 80),
      })
      .onConflictDoUpdate({
        target: departmentMemberships.membershipId,
        set: {
          memberName: args.memberName.trim().slice(0, 120),
          memberEmail: (args.memberEmail || '').trim().toLowerCase().slice(0, 160),
          roleLabel: (args.roleLabel || '').trim().slice(0, 80),
        },
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Database syncDepartmentMembershipSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function recordAttendanceBatchSql(args: {
  branchId: string;
  branchName?: string;
  branchCode?: string;
  departmentId: string;
  departmentName: string;
  sessionDate: string;
  serviceTitle: string;
  recordedByUid?: string;
  recordedByEmail?: string;
  recordedByName?: string;
  entries: Array<{ memberId: string; memberName: string; status: 'present' | 'absent' | 'excused' }>;
}) {
  try {
    if (args.departmentId) {
      await upsertDepartmentSql({
        departmentId: args.departmentId,
        branchId: args.branchId,
        branchName: args.branchName,
        branchCode: args.branchCode,
        name: args.departmentName || 'Ministry',
        status: 'active',
      });
    } else {
      await ensureBranchExistsSql(args.branchId, args.branchName, args.branchCode);
    }

    if (args.recordedByUid) {
      await ensureSqlUser(
        args.recordedByUid,
        args.recordedByEmail || '',
        args.recordedByName || ''
      );
    }

    const savedCount = args.entries.length;
    const presentIds: string[] = [];
    const scopeKey = args.departmentId || args.branchId;

    for (const entry of args.entries) {
      const recordId = `attrec-${scopeKey}-${args.sessionDate}-${entry.memberId}`.slice(0, 120);
      await db
        .insert(attendanceRecords)
        .values({
          recordId,
          branchId: args.branchId,
          departmentId: args.departmentId || '',
          sessionDate: args.sessionDate,
          serviceTitle: args.serviceTitle.trim().slice(0, 120) || 'Department Meeting',
          memberId: entry.memberId,
          memberName: entry.memberName.trim().slice(0, 120),
          status: entry.status,
          recordedByUid: args.recordedByUid || null,
        })
        .onConflictDoUpdate({
          target: attendanceRecords.recordId,
          set: {
            status: entry.status,
            serviceTitle: args.serviceTitle.trim().slice(0, 120) || 'Department Meeting',
          },
        });

      if (entry.status === 'present') {
        presentIds.push(entry.memberId);
      }
    }

    // Automatically update lastAttendedAt & reactivate / reset follow-up for PRESENT members
    const attendedAt =
      args.sessionDate && /^\d{4}-\d{2}-\d{2}$/.test(args.sessionDate)
        ? new Date(`${args.sessionDate}T10:00:00.000Z`)
        : new Date();
    if (presentIds.length > 0) {
      await db
        .update(members)
        .set({
          lastAttendedAt: attendedAt,
          oneMonthFollowupSentAt: null,
          status: 'active',
          updatedAt: new Date(),
        })
        .where(
          or(
            inArray(members.firestoreId, presentIds),
            inArray(members.memberCode, presentIds)
          )
        );
    }

    return { savedCount, presentUpdatedCount: presentIds.length };
  } catch (error) {
    console.error('Database recordAttendanceBatchSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertScheduledEmailSql(args: {
  scheduleKey: string;
  branchId: string;
  branchName: string;
  branchCode?: string;
  departmentId?: string;
  departmentName?: string;
  audienceType?: string;
  includeInactive?: boolean;
  sourceType?: string;
  recipientCount?: number;
  recipientEmails?: Array<{ name: string; email: string }>;
  subject: string;
  message: string;
  meetingDate: string;
  meetingTime: string;
  venue?: string;
  recurrence: string;
  nextRunAt: string;
  status: string;
  lastError?: string;
  lastSentCount?: number;
  createdByUid?: string;
  createdByEmail?: string;
  createdByName?: string;
}) {
  try {
    if (args.branchId && args.branchId !== 'all') {
      await ensureBranchExistsSql(args.branchId, args.branchName, args.branchCode);
    }
    if (args.departmentId && args.departmentName && args.branchId !== 'all') {
      await upsertDepartmentSql({
        departmentId: args.departmentId,
        branchId: args.branchId,
        branchName: args.branchName,
        branchCode: args.branchCode,
        name: args.departmentName,
        status: 'active',
      });
    }

    if (args.createdByUid) {
      await ensureSqlUser(args.createdByUid, args.createdByEmail || '', args.createdByName || '');
    }

    const nextDate = !Number.isNaN(Date.parse(args.nextRunAt)) ? new Date(args.nextRunAt) : new Date();
    const recJson = Array.isArray(args.recipientEmails)
      ? JSON.stringify(args.recipientEmails.slice(0, 500))
      : undefined;

    const [row] = await db
      .insert(scheduledEmails)
      .values({
        scheduleKey: args.scheduleKey,
        branchId: args.branchId,
        branchName: (args.branchName || 'GraceLove Chapel').slice(0, 120),
        departmentId: (args.departmentId || '').slice(0, 128),
        departmentName: (args.departmentName || '').slice(0, 120),
        audienceType: (args.audienceType || (args.departmentId ? 'department' : 'all_active')).slice(0, 40),
        includeInactive: Boolean(args.includeInactive),
        sourceType: (args.sourceType || 'department_reminder').slice(0, 40),
        recipientCount: String(
          typeof args.recipientCount === 'number'
            ? args.recipientCount
            : args.recipientEmails?.length || 0
        ),
        recipientEmailsJson: recJson || '[]',
        subject: args.subject.slice(0, 140),
        message: args.message.slice(0, 2000),
        meetingDate: args.meetingDate.slice(0, 20),
        meetingTime: (args.meetingTime || '09:00').slice(0, 20),
        venue: (args.venue || '').slice(0, 160),
        recurrence: args.recurrence || 'once',
        nextRunAt: nextDate,
        lastSentCount: String(args.lastSentCount || 0),
        lastError: (args.lastError || '').slice(0, 300),
        status: args.status || 'active',
        createdByUid: args.createdByUid || null,
      })
      .onConflictDoUpdate({
        target: scheduledEmails.scheduleKey,
        set: {
          branchName: (args.branchName || 'GraceLove Chapel').slice(0, 120),
          audienceType: (args.audienceType || (args.departmentId ? 'department' : 'all_active')).slice(0, 40),
          includeInactive: Boolean(args.includeInactive),
          sourceType: (args.sourceType || 'department_reminder').slice(0, 40),
          ...(typeof args.recipientCount === 'number'
            ? { recipientCount: String(args.recipientCount) }
            : {}),
          ...(recJson ? { recipientEmailsJson: recJson } : {}),
          subject: args.subject.slice(0, 140),
          message: args.message.slice(0, 2000),
          meetingDate: args.meetingDate.slice(0, 20),
          meetingTime: (args.meetingTime || '09:00').slice(0, 20),
          venue: (args.venue || '').slice(0, 160),
          recurrence: args.recurrence || 'once',
          nextRunAt: nextDate,
          ...(typeof args.lastSentCount === 'number'
            ? { lastSentCount: String(args.lastSentCount), lastSentAt: new Date() }
            : {}),
          ...(typeof args.lastError === 'string' ? { lastError: args.lastError.slice(0, 300) } : {}),
          status: args.status || 'active',
        },
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Database upsertScheduledEmailSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listDueScheduledEmailsSql(now = new Date()) {
  try {
    return await db
      .select()
      .from(scheduledEmails)
      .where(
        and(
          inArray(scheduledEmails.status, ['active', 'SCHEDULED', 'QUEUED']),
          lte(scheduledEmails.nextRunAt, now)
        )
      )
      .orderBy(scheduledEmails.nextRunAt)
      .limit(35);
  } catch (error) {
    console.error('Database listDueScheduledEmailsSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listAllScheduledEmailsSql(branchIds?: string[] | null) {
  try {
    const rows =
      branchIds && branchIds.length > 0
        ? await db
            .select()
            .from(scheduledEmails)
            .where(inArray(scheduledEmails.branchId, branchIds))
            .orderBy(desc(scheduledEmails.createdAt))
            .limit(150)
        : await db
            .select()
            .from(scheduledEmails)
            .orderBy(desc(scheduledEmails.createdAt))
            .limit(150);
    return rows;
  } catch (error) {
    console.error('Database listAllScheduledEmailsSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getDepartmentRecipientsSql(departmentId: string, includeInactive = false) {
  try {
    const rows = await db
      .select({
        memberId: departmentMemberships.memberId,
        name: departmentMemberships.memberName,
        email: departmentMemberships.memberEmail,
      })
      .from(departmentMemberships)
      .where(eq(departmentMemberships.departmentId, departmentId));

    // Check members table status so inactive members are excluded unless opted-in
    const memberIds = rows.map((r) => r.memberId).filter(Boolean);
    const statusByMemberId = new Map<string, string>();
    if (memberIds.length > 0) {
      const mRows = await db
        .select({
          firestoreId: members.firestoreId,
          status: members.status,
          email: members.email,
        })
        .from(members)
        .where(inArray(members.firestoreId, memberIds));
      for (const m of mRows) {
        if (m.firestoreId) statusByMemberId.set(m.firestoreId, m.status);
      }
    }

    const seen = new Set<string>();
    const recipients: Array<{ name: string; email: string }> = [];
    for (const r of rows) {
      const st = statusByMemberId.get(r.memberId);
      if (st === 'archived' || st === 'transferred') continue;
      if (!includeInactive && st === 'inactive') continue;

      const email = normalizeEmail(r.email);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
      if (seen.has(email)) continue;
      seen.add(email);
      recipients.push({ name: r.name, email });
    }
    return recipients;
  } catch (error) {
    console.error('Database getDepartmentRecipientsSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function resolveScheduledEmailRecipientsSql(row: {
  branchId: string;
  departmentId: string;
  audienceType: string;
  includeInactive: boolean;
  recipientEmailsJson?: string | null;
}) {
  // If explicit recipient snapshot was stored (e.g. leadership or attendance follow-up), use it cleanly
  const snapshot = parseRecipientEmailsJson(row.recipientEmailsJson);
  if (snapshot.length > 0) return snapshot;

  if (row.audienceType === 'department' && row.departmentId) {
    return getDepartmentRecipientsSql(row.departmentId, row.includeInactive);
  }

  // Otherwise resolve from active members in branch (or all branches when branchId === 'all')
  const mRows =
    row.branchId && row.branchId !== 'all'
      ? await db.select().from(members).where(eq(members.branchId, row.branchId))
      : await db.select().from(members);

  const seen = new Set<string>();
  const recipients: Array<{ name: string; email: string }> = [];
  for (const m of mRows) {
    if (m.status === 'archived' || m.status === 'transferred') continue;
    if (!row.includeInactive && m.status !== 'active') continue;
    const email = normalizeEmail(m.email);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
    if (seen.has(email)) continue;
    seen.add(email);
    recipients.push({ name: `${m.firstName} ${m.lastName}`.trim(), email });
  }
  return recipients;
}

export async function updateScheduledEmailResultSql(args: {
  id: number;
  status: string;
  lastSentCount: number;
  lastError?: string;
  nextRunAt?: Date | null;
}) {
  try {
    const [updated] = await db
      .update(scheduledEmails)
      .set({
        status: args.status,
        lastSentAt: new Date(),
        lastSentCount: String(args.lastSentCount),
        lastError: (args.lastError || '').slice(0, 300),
        ...(args.nextRunAt ? { nextRunAt: args.nextRunAt } : {}),
      })
      .where(eq(scheduledEmails.id, args.id))
      .returning();
    return updated || null;
  } catch (error) {
    console.error('Database updateScheduledEmailResultSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function insertActivityLogSql(args: {
  logId?: string;
  branchId: string;
  actorUid?: string;
  actorEmail?: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
}) {
  const logId = args.logId || `sqllog-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const [row] = await db
      .insert(activityLogs)
      .values({
        logId,
        branchId: args.branchId || 'headquarters',
        actorUid: args.actorUid || 'system-cron',
        actorEmail: args.actorEmail || 'automation@gracelove.local',
        action: args.action.slice(0, 80),
        targetType: args.targetType.slice(0, 60),
        targetId: args.targetId.slice(0, 128),
        summary: args.summary.slice(0, 300),
      })
      .onConflictDoNothing({ target: activityLogs.logId })
      .returning();
    return row || null;
  } catch (error) {
    console.error('Database insertActivityLogSql failed:', error);
    return null;
  }
}
