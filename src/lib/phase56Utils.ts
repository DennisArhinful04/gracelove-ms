import { computeAttendanceSummary, computeFinanceSummary, roundGHS } from './phase34Utils';
import type {
  Announcement,
  AppNotification,
  AttendanceSession,
  Branch,
  ChurchEvent,
  Department,
  DepartmentMembership,
  FinanceTransaction,
  Member,
  Pledge,
  Visitor,
} from '../types/chms';

export const ANNOUNCEMENT_CATEGORIES = [
  'General Notice',
  'Service Update',
  'Event Notice',
  'Youth & Campus',
  'Prayer & Fellowship',
  'Department Notice',
  'Leadership Notice',
  'Finance Update',
] as const;

export const ANNOUNCEMENT_PRIORITY_LABELS: Record<Announcement['priority'], string> = {
  normal: 'Normal',
  important: 'Important',
  urgent: 'Urgent',
};

export interface ConsolidatedReportMetrics {
  branchId: string;
  branchName: string;
  branchCode: string;
  branchStatus: Branch['status'];
  activeMembers: number;
  totalMembers: number;
  departmentsCount: number;
  departmentAssignments: number;
  attendanceSessions: number;
  totalAttendance: number;
  averageAttendance: number;
  visitorsCount: number;
  convertedVisitors: number;
  visitorConversionRatePct: number;
  upcomingEvents: number;
  approvedIncomeGHS: number;
  approvedExpenditureGHS: number;
  netBalanceGHS: number;
  pendingTransactions: number;
  totalPledgedGHS: number;
  totalPledgePaidGHS: number;
}

export interface ConsolidatedReportSummary {
  totalBranches: number;
  totalMembers: number;
  activeMembers: number;
  maleMembers: number;
  femaleMembers: number;
  totalDepartments: number;
  totalAttendanceSessions: number;
  totalAttendance: number;
  averageAttendance: number;
  totalVisitors: number;
  convertedVisitors: number;
  visitorConversionRatePct: number;
  upcomingEvents: number;
  completedEvents: number;
  approvedIncomeGHS: number;
  approvedExpenditureGHS: number;
  netBalanceGHS: number;
  tithesAndOfferingsGHS: number;
  pendingTransactions: number;
  pledgedGHS: number;
  pledgePaidGHS: number;
  branchBreakdown: ConsolidatedReportMetrics[];
}

export function isWithinDateRange(
  dateStr: string | undefined,
  startDate: string,
  endDate: string
): boolean {
  if (!startDate && !endDate) return true;
  if (!dateStr) return false;
  if (startDate && dateStr < startDate) return false;
  if (endDate && dateStr > endDate) return false;
  return true;
}

export function filterVisibleAnnouncements(
  announcements: Announcement[],
  selectedBranchId: string,
  includeArchived = false,
  todayIso = new Date().toISOString().slice(0, 10)
): Announcement[] {
  return announcements
    .filter((a) => {
      if (!includeArchived && a.status === 'archived') return false;
      if (selectedBranchId !== 'all' && a.branchId !== 'all' && a.branchId !== selectedBranchId) {
        return false;
      }
      if (a.status === 'published' && a.expiresAt && a.expiresAt < todayIso && !includeArchived) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.publishDate.localeCompare(a.publishDate);
    });
}

export function countUnreadNotifications(
  notifications: AppNotification[],
  readIds: ReadonlySet<string>
): number {
  return notifications.reduce((acc, n) => acc + (readIds.has(n.id) ? 0 : 1), 0);
}

export function computeConsolidatedReport(params: {
  branches: Branch[];
  members: Member[];
  departments: Department[];
  memberships: DepartmentMembership[];
  attendanceSessions: AttendanceSession[];
  visitors: Visitor[];
  events: ChurchEvent[];
  transactions: FinanceTransaction[];
  pledges: Pledge[];
  startDate: string;
  endDate: string;
  includeFinance: boolean;
}): ConsolidatedReportSummary {
  const {
    branches,
    members,
    departments,
    memberships,
    attendanceSessions,
    visitors,
    events,
    transactions,
    pledges,
    startDate,
    endDate,
    includeFinance,
  } = params;

  const filteredSessions = attendanceSessions.filter((s) =>
    isWithinDateRange(s.sessionDate, startDate, endDate)
  );
  const filteredVisitors = visitors.filter((v) =>
    isWithinDateRange(v.visitDate, startDate, endDate)
  );
  const filteredEvents = events.filter((e) =>
    isWithinDateRange(e.startDate, startDate, endDate)
  );
  const filteredTransactions = includeFinance
    ? transactions.filter((t) => isWithinDateRange(t.transactionDate, startDate, endDate))
    : [];
  const filteredPledges = includeFinance ? pledges : [];

  const attSummary = computeAttendanceSummary(filteredSessions);
  const finSummary = computeFinanceSummary(filteredTransactions);

  const activeMembers = members.filter((m) => m.status === 'active').length;
  const maleMembers = members.filter((m) => m.gender === 'male').length;
  const femaleMembers = members.filter((m) => m.gender === 'female').length;
  const convertedVisitors = filteredVisitors.filter((v) => v.status === 'converted').length;
  const visitorConversionRatePct =
    filteredVisitors.length > 0
      ? Math.round((convertedVisitors / filteredVisitors.length) * 100)
      : 0;

  const pledgedGHS = roundGHS(
    filteredPledges
      .filter((p) => p.status !== 'cancelled')
      .reduce((acc, p) => acc + p.pledgedAmountGHS, 0)
  );
  const pledgePaidGHS = roundGHS(
    filteredPledges
      .filter((p) => p.status !== 'cancelled')
      .reduce((acc, p) => acc + p.paidAmountGHS, 0)
  );

  const branchBreakdown: ConsolidatedReportMetrics[] = branches.map((b) => {
    const bMembers = members.filter((m) => m.branchId === b.branchId);
    const bDepts = departments.filter((d) => d.branchId === b.branchId);
    const bAssignments = memberships.filter((dm) => dm.branchId === b.branchId);
    const bSessions = filteredSessions.filter((s) => s.branchId === b.branchId);
    const bAtt = computeAttendanceSummary(bSessions);
    const bVisitors = filteredVisitors.filter((v) => v.branchId === b.branchId);
    const bConverted = bVisitors.filter((v) => v.status === 'converted').length;
    const bUpcomingEvents = filteredEvents.filter(
      (e) => e.status === 'upcoming' && (e.branchId === b.branchId || e.branchId === 'all')
    ).length;
    const bTxns = filteredTransactions.filter((t) => t.branchId === b.branchId);
    const bFin = computeFinanceSummary(bTxns);
    const bPledges = filteredPledges.filter(
      (p) => p.branchId === b.branchId && p.status !== 'cancelled'
    );

    return {
      branchId: b.branchId,
      branchName: b.name,
      branchCode: b.code,
      branchStatus: b.status,
      activeMembers: bMembers.filter((m) => m.status === 'active').length,
      totalMembers: bMembers.length,
      departmentsCount: bDepts.length,
      departmentAssignments: bAssignments.length,
      attendanceSessions: bAtt.totalSessions,
      totalAttendance: bAtt.totalAttendance,
      averageAttendance: bAtt.averageAttendance,
      visitorsCount: bVisitors.length,
      convertedVisitors: bConverted,
      visitorConversionRatePct:
        bVisitors.length > 0 ? Math.round((bConverted / bVisitors.length) * 100) : 0,
      upcomingEvents: bUpcomingEvents,
      approvedIncomeGHS: includeFinance ? bFin.approvedIncome : 0,
      approvedExpenditureGHS: includeFinance ? bFin.approvedExpenditure : 0,
      netBalanceGHS: includeFinance ? bFin.netBalance : 0,
      pendingTransactions: includeFinance ? bFin.pendingCount : 0,
      totalPledgedGHS: includeFinance
        ? roundGHS(bPledges.reduce((acc, p) => acc + p.pledgedAmountGHS, 0))
        : 0,
      totalPledgePaidGHS: includeFinance
        ? roundGHS(bPledges.reduce((acc, p) => acc + p.paidAmountGHS, 0))
        : 0,
    };
  });

  return {
    totalBranches: branches.length,
    totalMembers: members.length,
    activeMembers,
    maleMembers,
    femaleMembers,
    totalDepartments: departments.length,
    totalAttendanceSessions: attSummary.totalSessions,
    totalAttendance: attSummary.totalAttendance,
    averageAttendance: attSummary.averageAttendance,
    totalVisitors: filteredVisitors.length,
    convertedVisitors,
    visitorConversionRatePct,
    upcomingEvents: filteredEvents.filter((e) => e.status === 'upcoming').length,
    completedEvents: filteredEvents.filter((e) => e.status === 'completed').length,
    approvedIncomeGHS: includeFinance ? finSummary.approvedIncome : 0,
    approvedExpenditureGHS: includeFinance ? finSummary.approvedExpenditure : 0,
    netBalanceGHS: includeFinance ? finSummary.netBalance : 0,
    tithesAndOfferingsGHS: includeFinance ? finSummary.tithesAndOfferings : 0,
    pendingTransactions: includeFinance ? finSummary.pendingCount : 0,
    pledgedGHS,
    pledgePaidGHS,
    branchBreakdown,
  };
}
