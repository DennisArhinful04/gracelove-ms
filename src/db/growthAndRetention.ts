import { and, desc, eq, inArray, or } from 'drizzle-orm';
import {
  clampWorkerEvaluationScore,
  normalizeEntryCategory,
  normalizeMembershipStage,
  normalizeSpiritualPipeline,
  normalizeTitheCommitmentStatus,
  sanitizeCountInt,
  type MemberGrowthProfile,
} from '../lib/growthPipelineUtils.ts';
import { db } from './index.ts';
import { upsertMemberSql } from './membersAndAutomations.ts';
import {
  departmentReports,
  followUpLogs,
  members,
} from './schema.ts';

export async function createFollowUpLogSql(args: {
  branchId: string;
  memberId: string;
  officerId?: string;
  officerName?: string;
  contactDate: string;
  channel: string;
  outcome: string;
  notes?: string;
  nextActionDate?: string;
  createdByUid?: string;
}) {
  const random = Math.random().toString(36).slice(2, 10);
  const logId = `log-${Date.now()}-${random}`;
  const [row] = await db
    .insert(followUpLogs)
    .values({
      logId,
      branchId: args.branchId,
      memberId: args.memberId,
      officerId: args.officerId || '',
      officerName: args.officerName || '',
      contactDate: args.contactDate,
      channel: args.channel,
      outcome: args.outcome,
      notes: args.notes || '',
      nextActionDate: args.nextActionDate || '',
      createdByUid: args.createdByUid,
    })
    .returning();
  return row;
}

export async function listFollowUpLogsSql(branchId?: string) {
  if (branchId && branchId !== 'all') {
    return db.select().from(followUpLogs).where(eq(followUpLogs.branchId, branchId));
  }
  return db.select().from(followUpLogs);
}

export async function listFollowUpLogsFilteredSql(args: {
  branchIds?: string[] | null;
  memberId?: string;
}) {
  const conditions = [];
  if (args.branchIds && args.branchIds.length > 0) {
    conditions.push(inArray(followUpLogs.branchId, args.branchIds));
  }
  if (args.memberId) {
    conditions.push(eq(followUpLogs.memberId, args.memberId));
  }
  if (conditions.length > 0) {
    return db
      .select()
      .from(followUpLogs)
      .where(and(...conditions))
      .orderBy(desc(followUpLogs.createdAt))
      .limit(300);
  }
  return db.select().from(followUpLogs).orderBy(desc(followUpLogs.createdAt)).limit(300);
}

export async function upsertDepartmentReportSql(args: {
  branchId: string;
  departmentId: string;
  monthYear: string;
  activitiesText: string;
  attendanceSummaryText: string;
  evangelismSummaryText: string;
  financialSummaryText: string;
  challengesText: string;
  nextMonthPlansText: string;
  status?: string;
  reviewRemarks?: string;
  userId?: string;
  userName?: string;
}) {
  const reportId = `rep-${args.branchId}-${args.departmentId}-${args.monthYear}`;
  const [row] = await db
    .insert(departmentReports)
    .values({
      reportId,
      branchId: args.branchId,
      departmentId: args.departmentId,
      monthYear: args.monthYear,
      activitiesText: args.activitiesText,
      attendanceSummaryText: args.attendanceSummaryText,
      evangelismSummaryText: args.evangelismSummaryText,
      financialSummaryText: args.financialSummaryText,
      challengesText: args.challengesText,
      nextMonthPlansText: args.nextMonthPlansText,
      status: args.status || 'DRAFT',
      reviewRemarks: args.reviewRemarks || '',
      submittedByUid: args.userId,
      submittedByName: args.userName || '',
      ...(args.status === 'REVIEWED'
        ? { reviewedByUid: args.userId, reviewedByName: args.userName || '' }
        : {}),
    })
    .onConflictDoUpdate({
      target: departmentReports.reportId,
      set: {
        activitiesText: args.activitiesText,
        attendanceSummaryText: args.attendanceSummaryText,
        evangelismSummaryText: args.evangelismSummaryText,
        financialSummaryText: args.financialSummaryText,
        challengesText: args.challengesText,
        nextMonthPlansText: args.nextMonthPlansText,
        status: args.status || 'DRAFT',
        ...(args.reviewRemarks !== undefined ? { reviewRemarks: args.reviewRemarks } : {}),
        ...(args.status === 'REVIEWED'
          ? { reviewedByUid: args.userId, reviewedByName: args.userName || '' }
          : {}),
        updatedAt: new Date(),
      },
    })
    .returning();
  return row;
}

export async function listDepartmentReportsSql(branchId?: string) {
  if (branchId && branchId !== 'all') {
    return db.select().from(departmentReports).where(eq(departmentReports.branchId, branchId));
  }
  return db.select().from(departmentReports);
}

export async function listDepartmentReportsFilteredSql(args: {
  branchIds?: string[] | null;
  departmentIds?: string[] | null;
  monthYear?: string;
}) {
  const conditions = [];
  if (args.branchIds && args.branchIds.length > 0) {
    conditions.push(inArray(departmentReports.branchId, args.branchIds));
  }
  if (args.departmentIds && args.departmentIds.length > 0) {
    conditions.push(inArray(departmentReports.departmentId, args.departmentIds));
  }
  if (args.monthYear) {
    conditions.push(eq(departmentReports.monthYear, args.monthYear));
  }

  if (conditions.length > 0) {
    return db
      .select()
      .from(departmentReports)
      .where(and(...conditions))
      .orderBy(desc(departmentReports.monthYear), desc(departmentReports.updatedAt))
      .limit(300);
  }
  return db
    .select()
    .from(departmentReports)
    .orderBy(desc(departmentReports.monthYear), desc(departmentReports.updatedAt))
    .limit(300);
}

export async function getMemberBranchInSql(memberId: string): Promise<string | null> {
  const clean = memberId.trim();
  if (!clean) return null;
  const rows = await db
    .select({ branchId: members.branchId })
    .from(members)
    .where(or(eq(members.firestoreId, clean), eq(members.memberCode, clean)))
    .limit(1);
  return rows[0]?.branchId || null;
}

export async function listMembersGrowthSql(args: {
  branchIds?: string[] | null;
  includeTithe: boolean;
  includeEvaluationDetails?: boolean;
}): Promise<MemberGrowthProfile[]> {
  const showEval = args.includeEvaluationDetails !== false;
  const rows =
    args.branchIds && args.branchIds.length > 0
      ? await db
          .select()
          .from(members)
          .where(inArray(members.branchId, args.branchIds))
          .limit(500)
      : await db.select().from(members).limit(500);

  return rows.map((r) => ({
    memberId: r.firestoreId || r.memberCode,
    memberCode: r.memberCode,
    branchId: r.branchId,
    entryCategory: normalizeEntryCategory(r.entryCategory),
    conversionDate: r.conversionDate || '',
    invitedByMemberId: r.invitedByMemberId || '',
    invitedByName: r.invitedByName || '',
    assignedOfficerId: showEval ? r.assignedOfficerId || '' : '',
    discipleshipCount: r.discipleshipCount ?? 0,
    membershipStage: normalizeMembershipStage(r.membershipStage),
    ...(args.includeTithe
      ? { titheCommitmentStatus: normalizeTitheCommitmentStatus(r.titheCommitmentStatus) }
      : {}),
    workerEvaluationScore: showEval ? clampWorkerEvaluationScore(r.workerEvaluationScore) : 5,
    workerEvaluationNotes: showEval ? r.workerEvaluationNotes || '' : '',
    trainingSessionsCount: r.trainingSessionsCount ?? 0,
    spiritualPipeline: normalizeSpiritualPipeline(r.spiritualPipelineJson),
    updatedAt: r.updatedAt ? r.updatedAt.toISOString() : undefined,
  }));
}

export async function upsertMemberGrowthSql(args: {
  memberId: string;
  memberCode?: string;
  branchId: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string;
  entryCategory?: string;
  conversionDate?: string;
  invitedByMemberId?: string;
  invitedByName?: string;
  assignedOfficerId?: string;
  discipleshipCount?: number;
  membershipStage?: string;
  titheCommitmentStatus?: string;
  canUpdateTithe?: boolean;
  workerEvaluationScore?: number;
  workerEvaluationNotes?: string;
  trainingSessionsCount?: number;
  spiritualPipeline?: unknown;
  actorUid?: string;
  actorEmail?: string;
  actorName?: string;
}): Promise<MemberGrowthProfile | null> {
  const existing = await db
    .select()
    .from(members)
    .where(or(eq(members.firestoreId, args.memberId), eq(members.memberCode, args.memberId)))
    .limit(1);

  if (existing.length === 0) {
    await upsertMemberSql({
      id: args.memberId,
      memberCode: args.memberCode || args.memberId.slice(0, 32),
      branchId: args.branchId,
      firstName: args.firstName || 'Member',
      lastName: args.lastName || 'Profile',
      phone: args.phone || '',
      email: args.email || '',
      createdByUid: args.actorUid,
      createdByEmail: args.actorEmail,
      createdByName: args.actorName,
    });
  }

  const pipeline = normalizeSpiritualPipeline(args.spiritualPipeline);
  const updateSet: Record<string, unknown> = {
    entryCategory: normalizeEntryCategory(args.entryCategory),
    conversionDate: String(args.conversionDate || '').trim().slice(0, 20),
    invitedByMemberId: String(args.invitedByMemberId || '').trim().slice(0, 128),
    invitedByName: String(args.invitedByName || '').trim().slice(0, 120),
    assignedOfficerId: String(args.assignedOfficerId || '').trim().slice(0, 128),
    discipleshipCount: sanitizeCountInt(args.discipleshipCount),
    membershipStage: normalizeMembershipStage(args.membershipStage),
    workerEvaluationScore: clampWorkerEvaluationScore(args.workerEvaluationScore),
    workerEvaluationNotes: String(args.workerEvaluationNotes || '').trim().slice(0, 1000),
    trainingSessionsCount: sanitizeCountInt(args.trainingSessionsCount),
    spiritualPipelineJson: JSON.stringify(pipeline),
    updatedAt: new Date(),
  };

  if (args.canUpdateTithe && args.titheCommitmentStatus !== undefined) {
    updateSet.titheCommitmentStatus = normalizeTitheCommitmentStatus(args.titheCommitmentStatus);
  }

  const [updated] = await db
    .update(members)
    .set(updateSet)
    .where(or(eq(members.firestoreId, args.memberId), eq(members.memberCode, args.memberId)))
    .returning();

  if (!updated) return null;

  return {
    memberId: updated.firestoreId || updated.memberCode,
    memberCode: updated.memberCode,
    branchId: updated.branchId,
    entryCategory: normalizeEntryCategory(updated.entryCategory),
    conversionDate: updated.conversionDate || '',
    invitedByMemberId: updated.invitedByMemberId || '',
    invitedByName: updated.invitedByName || '',
    assignedOfficerId: updated.assignedOfficerId || '',
    discipleshipCount: updated.discipleshipCount ?? 0,
    membershipStage: normalizeMembershipStage(updated.membershipStage),
    ...(args.canUpdateTithe
      ? { titheCommitmentStatus: normalizeTitheCommitmentStatus(updated.titheCommitmentStatus) }
      : {}),
    workerEvaluationScore: clampWorkerEvaluationScore(updated.workerEvaluationScore),
    workerEvaluationNotes: updated.workerEvaluationNotes || '',
    trainingSessionsCount: updated.trainingSessionsCount ?? 0,
    spiritualPipeline: normalizeSpiritualPipeline(updated.spiritualPipelineJson),
    updatedAt: updated.updatedAt ? updated.updatedAt.toISOString() : undefined,
  };
}
