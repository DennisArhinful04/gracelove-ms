import { eq, inArray, or } from 'drizzle-orm';
import {
  buildMissedYouFollowupEmailHtml,
  DEFAULT_FOLLOWUP_TEMPLATE_BODY,
  DEFAULT_FOLLOWUP_TEMPLATE_SUBJECT,
  DEFAULT_INACTIVE_CARE_BODY,
  DEFAULT_INACTIVE_CARE_SUBJECT,
  evaluateMemberAttendanceRules,
  normalizeUserRole,
} from '../lib/attendanceAutomations.ts';
import type { FollowUpEmailTemplate } from '../types/chms.ts';
import { db } from './index.ts';
import { ensureBranchExistsSql, ensureSqlUser, insertActivityLogSql, upsertScheduledEmailSql } from './qrAndEmails.ts';
import { branches, followupTemplates, members } from './schema.ts';

function parseOptionalDate(raw: string | null | undefined): Date | null {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? Date.parse(`${trimmed}T10:00:00.000Z`)
    : Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : new Date(parsed);
}

export interface MemberSqlSyncInput {
  id: string;
  memberCode: string;
  branchId: string;
  branchName?: string;
  branchCode?: string;
  firstName: string;
  lastName: string;
  gender?: string;
  phone?: string;
  email?: string;
  registrationSource?: string;
  departmentOfInterest?: string;
  status?: string;
  joinDate?: string;
  lastAttendedAt?: string | null;
  oneMonthFollowupSentAt?: string | null;
  createdByUid?: string;
  createdByEmail?: string;
  createdByName?: string;
}

export async function upsertMemberSql(input: MemberSqlSyncInput) {
  if (!input.id || !input.memberCode || !input.branchId) return null;
  await ensureBranchExistsSql(input.branchId, input.branchName, input.branchCode);
  if (input.createdByUid) {
    await ensureSqlUser(
      input.createdByUid,
      input.createdByEmail || '',
      input.createdByName || ''
    );
  }

  const lastAttendedDate =
    parseOptionalDate(input.lastAttendedAt) ??
    parseOptionalDate(input.joinDate) ??
    null;
  const followupSentDate = parseOptionalDate(input.oneMonthFollowupSentAt);

  const setUpdate: Record<string, unknown> = {
    branchId: input.branchId,
    firstName: (input.firstName || 'Member').trim().slice(0, 80),
    lastName: (input.lastName || 'Member').trim().slice(0, 80),
    gender: (input.gender || 'unspecified').slice(0, 24),
    phone: (input.phone || '').trim().slice(0, 40),
    email: (input.email || '').trim().toLowerCase().slice(0, 160),
    registrationSource: (input.registrationSource || 'MANUAL').slice(0, 24),
    departmentOfInterest: (input.departmentOfInterest || '').trim().slice(0, 100),
    status: (input.status || 'active').slice(0, 24),
    updatedAt: new Date(),
  };

  if (input.lastAttendedAt !== undefined) {
    setUpdate.lastAttendedAt = lastAttendedDate;
  }
  if (input.oneMonthFollowupSentAt !== undefined) {
    setUpdate.oneMonthFollowupSentAt = followupSentDate;
  }

  const [row] = await db
    .insert(members)
    .values({
      firestoreId: input.id,
      memberCode: input.memberCode.trim().slice(0, 40),
      branchId: input.branchId,
      firstName: (input.firstName || 'Member').trim().slice(0, 80),
      lastName: (input.lastName || 'Member').trim().slice(0, 80),
      gender: (input.gender || 'unspecified').slice(0, 24),
      phone: (input.phone || '').trim().slice(0, 40),
      email: (input.email || '').trim().toLowerCase().slice(0, 160),
      registrationSource: (input.registrationSource || 'MANUAL').slice(0, 24),
      departmentOfInterest: (input.departmentOfInterest || '').trim().slice(0, 100),
      status: (input.status || 'active').slice(0, 24),
      lastAttendedAt: lastAttendedDate,
      oneMonthFollowupSentAt: followupSentDate,
      createdByUid: input.createdByUid || null,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: members.memberCode,
      set: {
        firestoreId: input.id,
        ...setUpdate,
      },
    })
    .returning();

  return row;
}

export async function markMembersPresentSql(args: {
  memberIds: string[];
  attendedAtIso?: string;
}) {
  const cleanIds = Array.from(new Set(args.memberIds.map((x) => x.trim()).filter(Boolean)));
  if (cleanIds.length === 0) return { updatedCount: 0, attendedAtIso: new Date().toISOString() };

  const attendedAt = parseOptionalDate(args.attendedAtIso) || new Date();
  const updated = await db
    .update(members)
    .set({
      lastAttendedAt: attendedAt,
      oneMonthFollowupSentAt: null,
      status: 'active',
      updatedAt: new Date(),
    })
    .where(or(inArray(members.firestoreId, cleanIds), inArray(members.memberCode, cleanIds)))
    .returning({ id: members.id, firestoreId: members.firestoreId, memberCode: members.memberCode });

  return {
    updatedCount: updated.length,
    attendedAtIso: attendedAt.toISOString(),
  };
}

export interface AutomationDispatchAdapter {
  sendEmail: (args: {
    to: string;
    toName: string;
    subject: string;
    html: string;
    text: string;
    idempotencyKey: string;
  }) => Promise<{ accepted: boolean; quotaLimited?: boolean; error?: string }>;
  isConfigured: () => boolean;
  logoAbsoluteUrl?: string;
}

const DEFAULT_TEMPLATE_KEY = 'default';

function mapFollowUpTemplateRow(
  row: typeof followupTemplates.$inferSelect
): FollowUpEmailTemplate {
  return {
    id: row.templateKey,
    churchId: row.churchId,
    subject: row.subject,
    body: row.body,
    sendInactiveCareEmail: row.sendInactiveCareEmail,
    inactiveCareSubject: row.inactiveCareSubject || DEFAULT_INACTIVE_CARE_SUBJECT,
    inactiveCareBody: row.inactiveCareBody || DEFAULT_INACTIVE_CARE_BODY,
    updatedBy: row.updatedByUid || undefined,
    updatedByName: row.updatedByName || undefined,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getOrSeedFollowUpTemplateSql(): Promise<FollowUpEmailTemplate> {
  const existing = await db
    .select()
    .from(followupTemplates)
    .where(eq(followupTemplates.templateKey, DEFAULT_TEMPLATE_KEY))
    .limit(1);

  if (existing.length > 0) {
    return mapFollowUpTemplateRow(existing[0]);
  }

  const [inserted] = await db
    .insert(followupTemplates)
    .values({
      templateKey: DEFAULT_TEMPLATE_KEY,
      churchId: 'gracelove-chapel',
      subject: DEFAULT_FOLLOWUP_TEMPLATE_SUBJECT,
      body: DEFAULT_FOLLOWUP_TEMPLATE_BODY,
      sendInactiveCareEmail: false,
      inactiveCareSubject: DEFAULT_INACTIVE_CARE_SUBJECT,
      inactiveCareBody: DEFAULT_INACTIVE_CARE_BODY,
      updatedByName: 'System Default',
    })
    .onConflictDoNothing({ target: followupTemplates.templateKey })
    .returning();

  if (inserted) {
    return mapFollowUpTemplateRow(inserted);
  }

  const refetched = await db
    .select()
    .from(followupTemplates)
    .where(eq(followupTemplates.templateKey, DEFAULT_TEMPLATE_KEY))
    .limit(1);

  if (refetched.length > 0) {
    return mapFollowUpTemplateRow(refetched[0]);
  }

  return {
    id: DEFAULT_TEMPLATE_KEY,
    churchId: 'gracelove-chapel',
    subject: DEFAULT_FOLLOWUP_TEMPLATE_SUBJECT,
    body: DEFAULT_FOLLOWUP_TEMPLATE_BODY,
    sendInactiveCareEmail: false,
    inactiveCareSubject: DEFAULT_INACTIVE_CARE_SUBJECT,
    inactiveCareBody: DEFAULT_INACTIVE_CARE_BODY,
    updatedByName: 'System Default',
  };
}

export async function upsertFollowUpTemplateSql(input: {
  subject: string;
  body: string;
  sendInactiveCareEmail?: boolean;
  inactiveCareSubject?: string;
  inactiveCareBody?: string;
  updatedByUid?: string;
  updatedByName?: string;
}): Promise<FollowUpEmailTemplate> {
  const cleanSubject = input.subject.trim().slice(0, 180) || DEFAULT_FOLLOWUP_TEMPLATE_SUBJECT;
  const cleanBody = input.body.trim().slice(0, 4000) || DEFAULT_FOLLOWUP_TEMPLATE_BODY;
  const cleanInactiveSubject =
    (input.inactiveCareSubject || '').trim().slice(0, 180) || DEFAULT_INACTIVE_CARE_SUBJECT;
  const cleanInactiveBody =
    (input.inactiveCareBody || '').trim().slice(0, 4000) || DEFAULT_INACTIVE_CARE_BODY;

  const [row] = await db
    .insert(followupTemplates)
    .values({
      templateKey: DEFAULT_TEMPLATE_KEY,
      churchId: 'gracelove-chapel',
      subject: cleanSubject,
      body: cleanBody,
      sendInactiveCareEmail: Boolean(input.sendInactiveCareEmail),
      inactiveCareSubject: cleanInactiveSubject,
      inactiveCareBody: cleanInactiveBody,
      updatedByUid: input.updatedByUid || null,
      updatedByName: (input.updatedByName || 'Pastor').slice(0, 120),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: followupTemplates.templateKey,
      set: {
        subject: cleanSubject,
        body: cleanBody,
        sendInactiveCareEmail: Boolean(input.sendInactiveCareEmail),
        inactiveCareSubject: cleanInactiveSubject,
        inactiveCareBody: cleanInactiveBody,
        updatedByUid: input.updatedByUid || null,
        updatedByName: (input.updatedByName || 'Pastor').slice(0, 120),
        updatedAt: new Date(),
      },
    })
    .returning();

  return mapFollowUpTemplateRow(row);
}

export async function resetFollowUpTemplateSql(actor?: {
  uid?: string;
  name?: string;
}): Promise<FollowUpEmailTemplate> {
  return upsertFollowUpTemplateSql({
    subject: DEFAULT_FOLLOWUP_TEMPLATE_SUBJECT,
    body: DEFAULT_FOLLOWUP_TEMPLATE_BODY,
    sendInactiveCareEmail: false,
    inactiveCareSubject: DEFAULT_INACTIVE_CARE_SUBJECT,
    inactiveCareBody: DEFAULT_INACTIVE_CARE_BODY,
    updatedByUid: actor?.uid,
    updatedByName: actor?.name || 'System Reset',
  });
}

export async function runAttendanceAutomationsSql(args: {
  branchId?: string | null;
  churchName?: string;
  actorUid?: string;
  actorEmail?: string;
  now?: Date;
  dispatcher: AutomationDispatchAdapter;
}) {
  const now = args.now || new Date();
  const nowIso = now.toISOString();
  const dateKey = nowIso.slice(0, 10);
  const churchLabel = (args.churchName || '').trim() || 'GraceLove Chapel';

  const activeTemplate = await getOrSeedFollowUpTemplateSql();

  const branchRows = await db.select().from(branches);
  const branchNameById = new Map<string, string>();
  for (const b of branchRows) {
    branchNameById.set(b.branchId, b.name);
  }

  const memberRows =
    args.branchId && args.branchId !== 'all'
      ? await db.select().from(members).where(eq(members.branchId, args.branchId))
      : await db.select().from(members);

  const evaluation = evaluateMemberAttendanceRules(
    memberRows.map((m) => ({
      id: m.firestoreId || m.memberCode,
      branchId: m.branchId,
      firstName: m.firstName,
      lastName: m.lastName,
      email: m.email,
      status: m.status,
      lastAttendedAt: m.lastAttendedAt,
      oneMonthFollowupSentAt: m.oneMonthFollowupSentAt,
      createdAt: m.createdAt,
    })),
    now.getTime()
  );

  const memberRowByCanonicalId = new Map(
    memberRows.map((m) => [m.firestoreId || m.memberCode, m])
  );

  // Rule B: 3-Month (>= 90 days) Auto-Inactivation
  const inactivatedMembers: Array<{
    id: string;
    memberCode: string;
    branchId: string;
    fullName: string;
    daysAbsent: number;
  }> = [];

  for (const target of evaluation.threeMonthInactiveTargets) {
    const sqlRow = memberRowByCanonicalId.get(target.member.id);
    if (!sqlRow) continue;

    await db
      .update(members)
      .set({
        status: 'inactive',
        updatedAt: now,
      })
      .where(eq(members.id, sqlRow.id));

    const fullName = `${sqlRow.firstName} ${sqlRow.lastName}`.trim();
    const branchName = branchNameById.get(sqlRow.branchId) || sqlRow.branchId;
    await insertActivityLogSql({
      branchId: sqlRow.branchId,
      actorUid: args.actorUid || 'system-cron',
      actorEmail: args.actorEmail || 'automation@gracelove.local',
      action: 'member_auto_inactivated',
      targetType: 'member',
      targetId: target.member.id,
      summary: `Auto-inactivated ${fullName} (${sqlRow.memberCode}) in ${branchName} after ${target.daysAbsent} days without recorded attendance.`,
    });

    inactivatedMembers.push({
      id: target.member.id,
      memberCode: sqlRow.memberCode,
      branchId: sqlRow.branchId,
      fullName,
      daysAbsent: target.daysAbsent,
    });

    if (activeTemplate.sendInactiveCareEmail && sqlRow.email) {
      const carePayload = buildMissedYouFollowupEmailHtml({
        memberFirstName: sqlRow.firstName,
        memberFullName: fullName,
        branchName,
        churchName: churchLabel,
        daysAbsent: target.daysAbsent,
        template: {
          subject: activeTemplate.inactiveCareSubject || DEFAULT_INACTIVE_CARE_SUBJECT,
          body: activeTemplate.inactiveCareBody || DEFAULT_INACTIVE_CARE_BODY,
        },
        logoAbsoluteUrl: args.dispatcher.logoAbsoluteUrl,
      });

      let careStatus: 'SENT' | 'QUEUED' | 'FAILED' = 'QUEUED';
      let careError = '';
      if (args.dispatcher.isConfigured()) {
        const sentCare = await args.dispatcher.sendEmail({
          to: sqlRow.email,
          toName: fullName,
          subject: carePayload.subject,
          html: carePayload.html,
          text: carePayload.text,
          idempotencyKey: `inactive-care:${sqlRow.branchId}:${target.member.id}:${dateKey}`,
        });
        if (sentCare.accepted) {
          careStatus = 'SENT';
        } else if (sentCare.quotaLimited) {
          careStatus = 'QUEUED';
          careError = sentCare.error || 'Email quota reached; reactivation note queued.';
        } else {
          careStatus = 'FAILED';
          careError = sentCare.error || 'Email delivery rejected.';
        }
      } else {
        careStatus = 'QUEUED';
        careError = 'Console email fallback active (set BREVO_API_KEY and EMAIL_FROM for live delivery).';
      }

      const careKey = `care-${sqlRow.branchId}-${target.member.id.slice(0, 44)}-${dateKey}`.slice(0, 110);
      await upsertScheduledEmailSql({
        scheduleKey: careKey,
        branchId: sqlRow.branchId,
        branchName,
        departmentId: '',
        departmentName: 'Pastoral Care Reactivation',
        audienceType: 'attendance_followup',
        includeInactive: true,
        sourceType: 'attendance_followup',
        recipientCount: 1,
        recipientEmails: [{ name: fullName, email: sqlRow.email }],
        subject: carePayload.subject,
        message: carePayload.renderedBody.slice(0, 1800),
        meetingDate: dateKey,
        meetingTime: nowIso.slice(11, 16),
        venue: branchName,
        recurrence: 'once',
        nextRunAt: nowIso,
        status: careStatus,
        lastError: careError,
        lastSentCount: careStatus === 'SENT' ? 1 : 0,
        createdByUid: args.actorUid,
        createdByEmail: args.actorEmail,
      });
    }
  }

  // Rule A: 1-Month (30-89 days) Missed-You Follow-Up Email
  const followupResults: Array<{
    memberId: string;
    memberCode: string;
    branchId: string;
    branchName: string;
    fullName: string;
    email: string;
    daysAbsent: number;
    scheduleKey: string;
    subject: string;
    message: string;
    status: 'SENT' | 'QUEUED' | 'FAILED';
    oneMonthFollowupSentAt: string;
    lastError?: string;
  }> = [];

  for (const target of evaluation.oneMonthFollowupTargets) {
    const sqlRow = memberRowByCanonicalId.get(target.member.id);
    if (!sqlRow || !sqlRow.email) continue;

    const branchName = branchNameById.get(sqlRow.branchId) || 'GraceLove Chapel';
    const fullName = `${sqlRow.firstName} ${sqlRow.lastName}`.trim();
    const emailPayload = buildMissedYouFollowupEmailHtml({
      memberFirstName: sqlRow.firstName,
      memberFullName: fullName,
      branchName,
      churchName: churchLabel,
      daysAbsent: target.daysAbsent,
      template: {
        subject: activeTemplate.subject,
        body: activeTemplate.body,
      },
      logoAbsoluteUrl: args.dispatcher.logoAbsoluteUrl,
    });
    const scheduleKey = `fup-${sqlRow.branchId}-${target.member.id.slice(0, 48)}-${dateKey}`.slice(
      0,
      110
    );

    let deliveryStatus: 'SENT' | 'QUEUED' | 'FAILED' = 'QUEUED';
    let lastError = '';

    if (args.dispatcher.isConfigured()) {
      const sent = await args.dispatcher.sendEmail({
        to: sqlRow.email,
        toName: fullName,
        subject: emailPayload.subject,
        html: emailPayload.html,
        text: emailPayload.text,
        idempotencyKey: `attendance-1m:${sqlRow.branchId}:${target.member.id}:${dateKey}`,
      });
      if (sent.accepted) {
        deliveryStatus = 'SENT';
      } else if (sent.quotaLimited) {
        deliveryStatus = 'QUEUED';
        lastError = sent.error || 'Daily free email limit reached; queued.';
      } else {
        deliveryStatus = 'FAILED';
        lastError = sent.error || 'Email provider delivery rejected.';
      }
    } else {
      console.log(
        `[FollowUp Email Fallback] To: ${fullName} <${sqlRow.email}> | Subject: ${emailPayload.subject}`
      );
      deliveryStatus = 'QUEUED';
      lastError = 'Console email fallback active (set BREVO_API_KEY and EMAIL_FROM for live delivery).';
    }

    await upsertScheduledEmailSql({
      scheduleKey,
      branchId: sqlRow.branchId,
      branchName,
      departmentId: '',
      departmentName: 'Pastoral Care Follow-Up',
      audienceType: 'attendance_followup',
      includeInactive: false,
      sourceType: 'attendance_followup',
      recipientCount: 1,
      recipientEmails: [{ name: fullName, email: sqlRow.email }],
      subject: emailPayload.subject,
      message: emailPayload.renderedBody.slice(0, 1800),
      meetingDate: dateKey,
      meetingTime: nowIso.slice(11, 16),
      venue: branchName,
      recurrence: 'once',
      nextRunAt: nowIso,
      status: deliveryStatus,
      lastError,
      lastSentCount: deliveryStatus === 'SENT' ? 1 : 0,
      createdByUid: args.actorUid,
      createdByEmail: args.actorEmail,
    });

    // Mark idempotency stamp so re-running does NOT duplicate emails
    if (deliveryStatus === 'SENT' || deliveryStatus === 'QUEUED') {
      await db
        .update(members)
        .set({
          oneMonthFollowupSentAt: now,
          updatedAt: now,
        })
        .where(eq(members.id, sqlRow.id));
    }

    await insertActivityLogSql({
      branchId: sqlRow.branchId,
      actorUid: args.actorUid || 'system-cron',
      actorEmail: args.actorEmail || 'automation@gracelove.local',
      action: 'attendance_followup_sent',
      targetType: 'member',
      targetId: target.member.id,
      summary: `${deliveryStatus === 'SENT' ? 'Sent' : 'Queued'} 1-month attendance follow-up for ${fullName} (${target.daysAbsent} days without recorded attendance).`,
    });

    followupResults.push({
      memberId: target.member.id,
      memberCode: sqlRow.memberCode,
      branchId: sqlRow.branchId,
      branchName,
      fullName,
      email: sqlRow.email,
      daysAbsent: target.daysAbsent,
      scheduleKey,
      subject: emailPayload.subject,
      message: emailPayload.renderedBody.slice(0, 1800),
      status: deliveryStatus,
      oneMonthFollowupSentAt: nowIso,
      lastError,
    });
  }

  return {
    evaluatedCount: memberRows.length,
    oneMonthCount: followupResults.length,
    threeMonthInactivatedCount: inactivatedMembers.length,
    sentCount: followupResults.filter((f) => f.status === 'SENT').length,
    queuedCount: followupResults.filter((f) => f.status === 'QUEUED').length,
    failedCount: followupResults.filter((f) => f.status === 'FAILED').length,
    followups: followupResults,
    inactivatedMembers,
    runAtIso: nowIso,
    normalizedRoleCheckSample: normalizeUserRole('branch_admin'),
  };
}
