import { and, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  activityLogs,
  attendanceRecords,
  branches,
  departmentMemberships,
  departmentReports,
  departments,
  financialRecords,
  followUpLogs,
  members,
  paymentTransactions,
  qrSubmissions,
  registrationBatches,
  scheduledEmails,
} from './schema.ts';
import { isDefaultBranch } from '../lib/branchUtils.ts';

export interface BranchRecordsSummary {
  branchId: string;
  name: string;
  code: string;
  isDefault: boolean;
  status: string;
  notInSql?: boolean;
  counts: {
    members: number;
    departments: number;
    attendanceRecords: number;
    financialRecords: number;
    followUpLogs: number;
    departmentReports: number;
    paymentTransactions: number;
    scheduledEmails: number;
    registrationBatches: number;
    qrSubmissions: number;
    departmentMemberships: number;
    totalRecords: number;
  };
}

export async function getBranchRecordsSummarySql(
  targetBranchId: string
): Promise<BranchRecordsSummary | null> {
  const branchRows = await db
    .select()
    .from(branches)
    .where(eq(branches.branchId, targetBranchId))
    .limit(1);

  if (branchRows.length === 0) {
    return null;
  }

  const branch = branchRows[0];
  const isDefault = isDefaultBranch({
    branchId: branch.branchId,
    name: branch.name,
    code: branch.code,
    isDefault: branch.isDefault,
  });

  const [
    memberCountRes,
    deptCountRes,
    attCountRes,
    finCountRes,
    followUpCountRes,
    deptReportCountRes,
    paymentTxCountRes,
    emailCountRes,
    batchCountRes,
    qrSubCountRes,
    membershipCountRes,
  ] = await Promise.all([
    db.select({ count: sql<number>`count(*)::int` }).from(members).where(eq(members.branchId, targetBranchId)),
    db.select({ count: sql<number>`count(*)::int` }).from(departments).where(eq(departments.branchId, targetBranchId)),
    db.select({ count: sql<number>`count(*)::int` }).from(attendanceRecords).where(eq(attendanceRecords.branchId, targetBranchId)),
    db.select({ count: sql<number>`count(*)::int` }).from(financialRecords).where(eq(financialRecords.branchId, targetBranchId)),
    db.select({ count: sql<number>`count(*)::int` }).from(followUpLogs).where(eq(followUpLogs.branchId, targetBranchId)),
    db.select({ count: sql<number>`count(*)::int` }).from(departmentReports).where(eq(departmentReports.branchId, targetBranchId)),
    db.select({ count: sql<number>`count(*)::int` }).from(paymentTransactions).where(eq(paymentTransactions.branchId, targetBranchId)),
    db.select({ count: sql<number>`count(*)::int` }).from(scheduledEmails).where(eq(scheduledEmails.branchId, targetBranchId)),
    db.select({ count: sql<number>`count(*)::int` }).from(registrationBatches).where(eq(registrationBatches.branchId, targetBranchId)),
    db.select({ count: sql<number>`count(*)::int` }).from(qrSubmissions).where(eq(qrSubmissions.branchId, targetBranchId)),
    db.select({ count: sql<number>`count(*)::int` }).from(departmentMemberships).where(eq(departmentMemberships.branchId, targetBranchId)),
  ]);

  const counts = {
    members: memberCountRes[0]?.count ?? 0,
    departments: deptCountRes[0]?.count ?? 0,
    attendanceRecords: attCountRes[0]?.count ?? 0,
    financialRecords: finCountRes[0]?.count ?? 0,
    followUpLogs: followUpCountRes[0]?.count ?? 0,
    departmentReports: deptReportCountRes[0]?.count ?? 0,
    paymentTransactions: paymentTxCountRes[0]?.count ?? 0,
    scheduledEmails: emailCountRes[0]?.count ?? 0,
    registrationBatches: batchCountRes[0]?.count ?? 0,
    qrSubmissions: qrSubCountRes[0]?.count ?? 0,
    departmentMemberships: membershipCountRes[0]?.count ?? 0,
    totalRecords: 0,
  };

  counts.totalRecords =
    counts.members +
    counts.departments +
    counts.attendanceRecords +
    counts.financialRecords +
    counts.followUpLogs +
    counts.departmentReports +
    counts.paymentTransactions +
    counts.scheduledEmails +
    counts.registrationBatches +
    counts.qrSubmissions +
    counts.departmentMemberships;

  return {
    branchId: branch.branchId,
    name: branch.name,
    code: branch.code,
    isDefault,
    status: branch.status,
    counts,
  };
}

export interface CascadeDeleteBranchResult {
  success: boolean;
  branchId: string;
  name: string;
  notInSql?: boolean;
  deletedCounts: {
    members: number;
    departments: number;
    attendanceRecords: number;
    financialRecords: number;
    followUpLogs: number;
    departmentReports: number;
    paymentTransactions: number;
    scheduledEmails: number;
    registrationBatches: number;
    qrSubmissions: number;
    departmentMemberships: number;
    activityLogs: number;
    totalDeleted: number;
  };
}

export async function cascadeDeleteBranchSql(
  targetBranchId: string,
  _actor?: { uid?: string; email?: string; name?: string }
): Promise<CascadeDeleteBranchResult> {
  // Permanent protection before querying DB
  if (isDefaultBranch({ branchId: targetBranchId })) {
    throw new Error('Default branches (KNUST and Duase) cannot be deleted.');
  }

  const branchRows = await db
    .select()
    .from(branches)
    .where(eq(branches.branchId, targetBranchId))
    .limit(1);

  if (branchRows.length === 0) {
    throw new Error('Branch not found.');
  }

  const branch = branchRows[0];

  // Permanent protection for KNUST and Duase
  if (
    isDefaultBranch({
      branchId: branch.branchId,
      name: branch.name,
      code: branch.code,
      isDefault: branch.isDefault,
    })
  ) {
    throw new Error('Default branches (KNUST and Duase) cannot be deleted.');
  }

  // Execute atomic cascade in a single database transaction
  const deletedCounts = await db.transaction(async (tx) => {
    const deletedAttendance = await tx
      .delete(attendanceRecords)
      .where(eq(attendanceRecords.branchId, targetBranchId))
      .returning({ id: attendanceRecords.id });

    const deletedFinances = await tx
      .delete(financialRecords)
      .where(eq(financialRecords.branchId, targetBranchId))
      .returning({ id: financialRecords.id });

    const deletedFollowUps = await tx
      .delete(followUpLogs)
      .where(eq(followUpLogs.branchId, targetBranchId))
      .returning({ id: followUpLogs.id });

    const deletedDeptReports = await tx
      .delete(departmentReports)
      .where(eq(departmentReports.branchId, targetBranchId))
      .returning({ id: departmentReports.id });

    const deletedPayments = await tx
      .delete(paymentTransactions)
      .where(eq(paymentTransactions.branchId, targetBranchId))
      .returning({ id: paymentTransactions.id });

    const deletedEmails = await tx
      .delete(scheduledEmails)
      .where(eq(scheduledEmails.branchId, targetBranchId))
      .returning({ id: scheduledEmails.id });

    const deletedLogs = await tx
      .delete(activityLogs)
      .where(eq(activityLogs.branchId, targetBranchId))
      .returning({ id: activityLogs.id });

    const deletedSubmissions = await tx
      .delete(qrSubmissions)
      .where(eq(qrSubmissions.branchId, targetBranchId))
      .returning({ id: qrSubmissions.id });

    const deletedBatches = await tx
      .delete(registrationBatches)
      .where(eq(registrationBatches.branchId, targetBranchId))
      .returning({ id: registrationBatches.id });

    const deletedMemberships = await tx
      .delete(departmentMemberships)
      .where(eq(departmentMemberships.branchId, targetBranchId))
      .returning({ id: departmentMemberships.id });

    const deletedMembers = await tx
      .delete(members)
      .where(eq(members.branchId, targetBranchId))
      .returning({ id: members.id });

    const deletedDepts = await tx
      .delete(departments)
      .where(eq(departments.branchId, targetBranchId))
      .returning({ id: departments.id });

    await tx.delete(branches).where(eq(branches.branchId, targetBranchId));

    return {
      members: deletedMembers.length,
      departments: deletedDepts.length,
      attendanceRecords: deletedAttendance.length,
      financialRecords: deletedFinances.length,
      followUpLogs: deletedFollowUps.length,
      departmentReports: deletedDeptReports.length,
      paymentTransactions: deletedPayments.length,
      scheduledEmails: deletedEmails.length,
      registrationBatches: deletedBatches.length,
      qrSubmissions: deletedSubmissions.length,
      departmentMemberships: deletedMemberships.length,
      activityLogs: deletedLogs.length,
      totalDeleted:
        deletedMembers.length +
        deletedDepts.length +
        deletedAttendance.length +
        deletedFinances.length +
        deletedFollowUps.length +
        deletedDeptReports.length +
        deletedPayments.length +
        deletedEmails.length +
        deletedBatches.length +
        deletedSubmissions.length +
        deletedMemberships.length +
        1,
    };
  });

  return {
    success: true,
    branchId: branch.branchId,
    name: branch.name,
    deletedCounts,
  };
}

export interface CascadeDeleteDepartmentResult {
  success: boolean;
  departmentId: string;
  notInSql?: boolean;
  deletedCounts: {
    departmentReports: number;
    departmentMemberships: number;
    scheduledEmails: number;
    departments: number;
  };
}

export async function cascadeDeleteDepartmentSql(
  departmentId: string,
  branchId?: string
): Promise<CascadeDeleteDepartmentResult> {
  const result = await db.transaction(async (tx) => {
    const reportsWhere = branchId
      ? and(eq(departmentReports.departmentId, departmentId), eq(departmentReports.branchId, branchId))
      : eq(departmentReports.departmentId, departmentId);
    const membershipsWhere = branchId
      ? and(eq(departmentMemberships.departmentId, departmentId), eq(departmentMemberships.branchId, branchId))
      : eq(departmentMemberships.departmentId, departmentId);
    const emailsWhere = branchId
      ? and(eq(scheduledEmails.departmentId, departmentId), eq(scheduledEmails.branchId, branchId))
      : eq(scheduledEmails.departmentId, departmentId);
    const deptWhere = branchId
      ? and(eq(departments.departmentId, departmentId), eq(departments.branchId, branchId))
      : eq(departments.departmentId, departmentId);

    const deletedReports = await tx
      .delete(departmentReports)
      .where(reportsWhere)
      .returning({ id: departmentReports.id });

    const deletedMemberships = await tx
      .delete(departmentMemberships)
      .where(membershipsWhere)
      .returning({ id: departmentMemberships.id });

    const deletedEmails = await tx
      .delete(scheduledEmails)
      .where(emailsWhere)
      .returning({ id: scheduledEmails.id });

    const deletedDepts = await tx
      .delete(departments)
      .where(deptWhere)
      .returning({ id: departments.id });

    return {
      departmentReports: deletedReports.length,
      departmentMemberships: deletedMemberships.length,
      scheduledEmails: deletedEmails.length,
      departments: deletedDepts.length,
    };
  });

  return {
    success: true,
    departmentId,
    notInSql: result.departments === 0,
    deletedCounts: result,
  };
}
