import type {
  AttendanceSession,
  Branch,
  ChurchEvent,
  FinanceTransaction,
  Member,
  Visitor,
} from '../types/chms';

export interface SparkPoint {
  label: string;
  value: number;
}

export interface SemicircleSegment {
  name: string;
  value: number;
  color: string;
}

export interface AttendanceTrendPoint {
  label: string;
  total: number;
  adults: number;
  children: number;
  visitors: number;
}

export interface MonthlyGivingSummary {
  totalThisMonth: number;
  totalPreviousMonth: number;
  deltaPct: number;
  tithes: number;
  offerings: number;
  otherIncome: number;
  sparkline: SparkPoint[];
}

export const GLC_CHART_PALETTE = {
  greenDeep: '#06602B',
  greenMid: '#2E854E',
  greenLight: '#7EC496',
  greenTrack: '#E8EFEA',
  gold: '#FEBF29',
  goldSoft: '#F9D87A',
  slateMuted: '#94A3B8',
} as const;

/** Safe percentage change calculator between current and previous period values. */
export function computeDeltaPct(current: number, previous: number): number {
  if (previous <= 0) {
    return current > 0 ? 100 : 0;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/** Counts configured optional profile fields for a branch (max 7). */
export function getBranchSetupProgress(branch: Branch): {
  configured: number;
  total: number;
  pct: number;
} {
  const checks = [
    Boolean(branch.location?.trim()),
    Boolean(branch.address?.trim()),
    Boolean(branch.contactNumber?.trim()),
    Boolean(branch.email?.trim()),
    Boolean(branch.pastorName?.trim()),
    Boolean(branch.adminName?.trim()),
    Boolean(branch.openingDate?.trim()),
  ];
  const configured = checks.filter(Boolean).length;
  const total = checks.length;
  return {
    configured,
    total,
    pct: total > 0 ? Math.round((configured / total) * 100) : 0,
  };
}

/** Groups branches into Core vs Added vs Pending-Setup segments for the semicircle chart. */
export function buildBranchCategorySegments(branches: Branch[]): SemicircleSegment[] {
  const initialCount = branches.filter((b) => b.isInitialBranch).length;
  const addedCount = branches.filter((b) => !b.isInitialBranch).length;
  const needsSetupCount = branches.filter((b) => getBranchSetupProgress(b).configured < 7).length;

  const segments: SemicircleSegment[] = [
    { name: 'Core Branches', value: initialCount, color: GLC_CHART_PALETTE.greenDeep },
    { name: 'Added Branches', value: addedCount, color: GLC_CHART_PALETTE.greenMid },
    { name: 'Pending Setup', value: needsSetupCount, color: GLC_CHART_PALETTE.gold },
  ];
  return segments.filter((s) => s.value > 0);
}

/** Groups branches by lifecycle status for the rounded semicircle gauge. */
export function buildBranchStatusSegments(branches: Branch[]): {
  active: number;
  inactive: number;
  archived: number;
  total: number;
  segments: SemicircleSegment[];
} {
  const active = branches.filter((b) => b.status === 'active').length;
  const inactive = branches.filter((b) => b.status === 'inactive').length;
  const archived = branches.filter((b) => b.status === 'archived').length;
  const total = branches.length;
  const segments: SemicircleSegment[] = [
    { name: 'Active', value: active, color: GLC_CHART_PALETTE.greenDeep },
    { name: 'Inactive', value: inactive, color: GLC_CHART_PALETTE.gold },
    { name: 'Archived', value: archived, color: GLC_CHART_PALETTE.greenTrack },
  ].filter((s) => s.value > 0);
  return { active, inactive, archived, total, segments };
}

/** Builds a cumulative 6-month sparkline for registered members. */
export function buildMemberSparkline(members: Member[]): SparkPoint[] {
  const now = new Date();
  const buckets: SparkPoint[] = [];

  const parsedDates = members
    .map((m) => {
      const raw = typeof m.joinDate === 'string' && m.joinDate ? m.joinDate : typeof m.createdAt === 'string' ? m.createdAt : '';
      const d = raw ? new Date(raw) : null;
      return d && !Number.isNaN(d.getTime()) ? d : null;
    })
    .filter((d): d is Date => d !== null);

  for (let i = 5; i >= 0; i -= 1) {
    const cutoff = new Date(now.getFullYear(), now.getMonth() - i + 1, 0, 23, 59, 59);
    const label = cutoff.toLocaleDateString('en-GH', { month: 'short' });
    const count =
      parsedDates.length > 0
        ? parsedDates.filter((d) => d.getTime() <= cutoff.getTime()).length
        : i === 0
        ? members.length
        : 0;
    buckets.push({ label, value: count });
  }
  return buckets;
}

/** Builds attendance trend points from the most recent N recorded services. */
export function buildAttendanceTrend(
  sessions: AttendanceSession[],
  limit = 8
): AttendanceTrendPoint[] {
  const sorted = [...sessions]
    .filter((s) => Boolean(s.sessionDate))
    .sort((a, b) => a.sessionDate.localeCompare(b.sessionDate))
    .slice(-limit);

  return sorted.map((s) => {
    const d = new Date(s.sessionDate);
    const label = Number.isNaN(d.getTime())
      ? s.sessionDate.slice(5, 10)
      : d.toLocaleDateString('en-GH', { day: 'numeric', month: 'short' });
    return {
      label,
      total: Number(s.totalCount) || 0,
      adults: (Number(s.menCount) || 0) + (Number(s.womenCount) || 0),
      children: Number(s.childrenCount) || 0,
      visitors: Number(s.visitorsCount) || 0,
    };
  });
}

/** Builds a sparkline series for attendance totals. */
export function buildAttendanceSparkline(sessions: AttendanceSession[]): SparkPoint[] {
  const trend = buildAttendanceTrend(sessions, 6);
  if (trend.length === 0) {
    return [
      { label: 'W1', value: 0 },
      { label: 'W2', value: 0 },
      { label: 'W3', value: 0 },
      { label: 'W4', value: 0 },
    ];
  }
  return trend.map((p) => ({ label: p.label, value: p.total }));
}

/** Builds visitor trend sparkline over the last 6 months from visitDate. */
export function buildVisitorSparkline(visitors: Visitor[]): SparkPoint[] {
  const now = new Date();
  const points: SparkPoint[] = [];
  for (let i = 5; i >= 0; i -= 1) {
    const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 0, 23, 59, 59);
    const label = start.toLocaleDateString('en-GH', { month: 'short' });
    const count = visitors.filter((v) => {
      const d = new Date(v.visitDate || '');
      return !Number.isNaN(d.getTime()) && d >= start && d <= end;
    }).length;
    points.push({ label, value: count });
  }
  return points;
}

/** Summarizes approved income transactions for the current month and previous month. */
export function computeMonthlyGivingSummary(
  transactions: FinanceTransaction[],
  referenceDate: Date = new Date()
): MonthlyGivingSummary {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const prevDate = new Date(year, month - 1, 1);
  const prevYear = prevDate.getFullYear();
  const prevMonth = prevDate.getMonth();

  const approvedIncome = transactions.filter(
    (t) => t.type === 'income' && t.status === 'approved'
  );

  let totalThisMonth = 0;
  let totalPreviousMonth = 0;
  let tithes = 0;
  let offerings = 0;
  let otherIncome = 0;

  for (const t of approvedIncome) {
    const d = new Date(t.transactionDate || '');
    if (Number.isNaN(d.getTime())) continue;
    const amt = Number(t.amountGHS) || 0;
    if (d.getFullYear() === year && d.getMonth() === month) {
      totalThisMonth += amt;
      if (t.category === 'tithe') tithes += amt;
      else if (t.category === 'offering') offerings += amt;
      else otherIncome += amt;
    } else if (d.getFullYear() === prevYear && d.getMonth() === prevMonth) {
      totalPreviousMonth += amt;
    }
  }

  const sparkline: SparkPoint[] = [];
  for (let i = 5; i >= 0; i -= 1) {
    const bStart = new Date(year, month - i, 1);
    const label = bStart.toLocaleDateString('en-GH', { month: 'short' });
    const sum = approvedIncome.reduce((acc, t) => {
      const d = new Date(t.transactionDate || '');
      if (
        !Number.isNaN(d.getTime()) &&
        d.getFullYear() === bStart.getFullYear() &&
        d.getMonth() === bStart.getMonth()
      ) {
        return acc + (Number(t.amountGHS) || 0);
      }
      return acc;
    }, 0);
    sparkline.push({ label, value: Math.round(sum * 100) / 100 });
  }

  return {
    totalThisMonth: Math.round(totalThisMonth * 100) / 100,
    totalPreviousMonth: Math.round(totalPreviousMonth * 100) / 100,
    deltaPct: computeDeltaPct(totalThisMonth, totalPreviousMonth),
    tithes: Math.round(tithes * 100) / 100,
    offerings: Math.round(offerings * 100) / 100,
    otherIncome: Math.round(otherIncome * 100) / 100,
    sparkline,
  };
}

/** Returns upcoming published/scheduled/upcoming events sorted chronologically. */
export function selectUpcomingEvents(events: ChurchEvent[], limit = 5): ChurchEvent[] {
  return [...events]
    .filter((e) => {
      if (e.status === 'cancelled' || e.status === 'completed') return false;
      if (e.publicationStatus === 'draft' || e.publicationStatus === 'cancelled' || e.publicationStatus === 'completed') {
        return false;
      }
      return true;
    })
    .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''))
    .slice(0, limit);
}

/** Computes a compact readiness sparkline across branches. */
export function buildBranchReadinessSparkline(branches: Branch[]): SparkPoint[] {
  if (branches.length === 0) {
    return [
      { label: 'B1', value: 0 },
      { label: 'B2', value: 0 },
    ];
  }
  return branches.map((b) => ({
    label: b.code || b.name.slice(0, 6),
    value: getBranchSetupProgress(b).pct,
  }));
}
