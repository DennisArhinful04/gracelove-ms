import { and, desc, eq, lte, or } from 'drizzle-orm';
import { db } from './index.ts';
import {
  attendanceRecords,
  branches,
  departmentMemberships,
  departments,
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

function generateReferenceCode(branchCode: string): string {
  const clean = (branchCode || 'GLC').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || 'GLC';
  const ts = Date.now().toString(36).toUpperCase().slice(-4);
  const rand = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4).padEnd(4, 'X');
  return `REG-${clean}-${ts}${rand}`;
}

export async function ensureSqlUser(uid: string, email: string, displayName = ''): Promise<void> {
  if (!uid) return;
  try {
    await db
      .insert(users)
      .values({ uid, email: email || `${uid}@gracelove.local`, displayName: displayName || '' })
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
    // Ensure branch FK exists
    const existingBranch = await db
      .select()
      .from(branches)
      .where(eq(branches.branchId, args.branchId))
      .limit(1);
    if (existingBranch.length === 0) {
      await upsertBranchDirectorySql({
        branchId: args.branchId,
        name: args.branchName || args.branchId,
        code: args.branchCode || `GLC-${args.branchId.slice(0, 4).toUpperCase()}`,
        status: 'active',
      });
    }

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

    // Check duplicate phone or email gracefully within the same branch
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
    await upsertDepartmentSql({
      departmentId: args.departmentId,
      branchId: args.branchId,
      branchName: args.branchName,
      branchCode: args.branchCode,
      name: args.departmentName,
      status: 'active',
    });

    if (args.recordedByUid) {
      await ensureSqlUser(
        args.recordedByUid,
        args.recordedByEmail || '',
        args.recordedByName || ''
      );
    }

    const savedCount = args.entries.length;
    for (const entry of args.entries) {
      const recordId = `attrec-${args.departmentId}-${args.sessionDate}-${entry.memberId}`.slice(0, 120);
      await db
        .insert(attendanceRecords)
        .values({
          recordId,
          branchId: args.branchId,
          departmentId: args.departmentId,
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
    }
    return { savedCount };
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
  departmentId: string;
  departmentName: string;
  subject: string;
  message: string;
  meetingDate: string;
  meetingTime: string;
  venue?: string;
  recurrence: string;
  nextRunAt: string;
  status: string;
  createdByUid?: string;
  createdByEmail?: string;
  createdByName?: string;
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

    if (args.createdByUid) {
      await ensureSqlUser(args.createdByUid, args.createdByEmail || '', args.createdByName || '');
    }

    const nextDate = !Number.isNaN(Date.parse(args.nextRunAt)) ? new Date(args.nextRunAt) : new Date();

    const [row] = await db
      .insert(scheduledEmails)
      .values({
        scheduleKey: args.scheduleKey,
        branchId: args.branchId,
        branchName: args.branchName.slice(0, 120),
        departmentId: args.departmentId,
        departmentName: args.departmentName.slice(0, 120),
        subject: args.subject.slice(0, 140),
        message: args.message.slice(0, 2000),
        meetingDate: args.meetingDate.slice(0, 20),
        meetingTime: (args.meetingTime || '09:00').slice(0, 20),
        venue: (args.venue || '').slice(0, 160),
        recurrence: args.recurrence || 'once',
        nextRunAt: nextDate,
        status: args.status || 'active',
        createdByUid: args.createdByUid || null,
      })
      .onConflictDoUpdate({
        target: scheduledEmails.scheduleKey,
        set: {
          subject: args.subject.slice(0, 140),
          message: args.message.slice(0, 2000),
          meetingDate: args.meetingDate.slice(0, 20),
          meetingTime: (args.meetingTime || '09:00').slice(0, 20),
          venue: (args.venue || '').slice(0, 160),
          recurrence: args.recurrence || 'once',
          nextRunAt: nextDate,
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
      .where(and(eq(scheduledEmails.status, 'active'), lte(scheduledEmails.nextRunAt, now)))
      .orderBy(scheduledEmails.nextRunAt)
      .limit(25);
  } catch (error) {
    console.error('Database listDueScheduledEmailsSql failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getDepartmentRecipientsSql(departmentId: string) {
  try {
    const rows = await db
      .select({
        name: departmentMemberships.memberName,
        email: departmentMemberships.memberEmail,
      })
      .from(departmentMemberships)
      .where(eq(departmentMemberships.departmentId, departmentId));

    const seen = new Set<string>();
    const recipients: Array<{ name: string; email: string }> = [];
    for (const r of rows) {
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
