import type {
  AttendanceSession,
  Budget,
  FinanceTransaction,
  PaymentMethod,
  Pledge,
  PledgeStatus,
  ServiceType,
  TransactionCategory,
} from '../types/chms';

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  sunday_service: 'Sunday Service',
  midweek_service: 'Midweek Service',
  prayer_meeting: 'Prayer Meeting',
  youth_service: 'Youth Service',
  conference: 'Conference',
  department_meeting: 'Department Meeting',
  special_programme: 'Special Programme',
};

export const INCOME_CATEGORIES: Array<{ value: TransactionCategory; label: string }> = [
  { value: 'tithe', label: 'Tithe' },
  { value: 'offering', label: 'Offering' },
  { value: 'thanksgiving', label: 'Thanksgiving' },
  { value: 'donation', label: 'Donation' },
  { value: 'project_seed', label: 'Project Seed' },
  { value: 'pledge_payment', label: 'Pledge Payment' },
  { value: 'other', label: 'Other Income' },
];

export const EXPENDITURE_CATEGORIES: Array<{ value: TransactionCategory; label: string }> = [
  { value: 'utilities', label: 'Utilities' },
  { value: 'maintenance', label: 'Maintenance & Repairs' },
  { value: 'welfare', label: 'Welfare Support' },
  { value: 'outreach', label: 'Evangelism & Outreach' },
  { value: 'equipment', label: 'Equipment & Media' },
  { value: 'salaries', label: 'Allowances & Stipends' },
  { value: 'administration', label: 'Administration' },
  { value: 'other', label: 'Other Expense' },
];

export const TRANSACTION_CATEGORY_LABELS: Record<TransactionCategory, string> = {
  tithe: 'Tithe',
  offering: 'Offering',
  thanksgiving: 'Thanksgiving',
  donation: 'Donation',
  project_seed: 'Project Seed',
  pledge_payment: 'Pledge Payment',
  welfare: 'Welfare Support',
  utilities: 'Utilities',
  maintenance: 'Maintenance & Repairs',
  outreach: 'Evangelism & Outreach',
  equipment: 'Equipment & Media',
  salaries: 'Allowances & Stipends',
  administration: 'Administration',
  other: 'Other',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  mobile_money: 'Mobile Money (MoMo)',
  bank_transfer: 'Bank Transfer',
  cheque: 'Cheque',
};

export const DEPARTMENT_CATEGORIES = [
  'Worship & Music',
  'Hospitality & Ushering',
  'Media & Technical',
  'Youth & Young Adults',
  'Children Ministry',
  'Prayer & Intercession',
  'Evangelism & Missions',
  'Men’s Fellowship',
  'Women’s Fellowship',
  'Welfare & Care',
  'Administration',
] as const;

export const NEW_CONVERTS_DEPARTMENT_NAME = 'New Converts';
export const NEW_CONVERTS_DEPARTMENT_SLUG = 'new-converts';

export function makeNewConvertsDepartmentId(branchId: string): string {
  return `dept-${branchId.trim()}-${NEW_CONVERTS_DEPARTMENT_SLUG}`;
}

export function isNewConvertsDepartment(
  deptOrId: string | { id?: string | null; name?: string | null } | null | undefined
): boolean {
  if (!deptOrId) return false;
  if (typeof deptOrId === 'string') {
    const clean = deptOrId.trim().toLowerCase();
    return clean === NEW_CONVERTS_DEPARTMENT_SLUG || /^dept-[a-z0-9_-]+-new-converts$/.test(clean);
  }
  const id = (deptOrId.id || '').trim().toLowerCase();
  const name = (deptOrId.name || '').trim().toLowerCase();
  return (
    name === NEW_CONVERTS_DEPARTMENT_NAME.toLowerCase() ||
    /^dept-[a-z0-9_-]+-new-converts$/.test(id)
  );
}

export const EVENT_CATEGORIES = [
  'Sunday Worship',
  'Revival & Conference',
  'Prayer Programme',
  'Youth & Campus',
  'Outreach & Evangelism',
  'Leadership Meeting',
  'Community & Welfare',
] as const;

export function formatGHS(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `GH₵ ${new Intl.NumberFormat('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe)}`;
}

export function roundGHS(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function generateMemberCode(year: number = new Date().getFullYear(), seed?: string): string {
  const suffix = (seed || Math.random().toString(36).slice(2, 6))
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4)
    .padEnd(4, '0');
  return `GLC-M-${year}-${suffix}`;
}

export function generateReceiptNo(year: number = new Date().getFullYear(), seed?: string): string {
  const suffix = (seed || Math.random().toString(36).slice(2, 7))
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 5)
    .padEnd(5, '0');
  return `GLC-TXN-${year}-${suffix}`;
}

export function computeAttendanceTotal(
  men: number,
  women: number,
  children: number,
  visitors: number
): number {
  return Math.max(0, Math.floor(men))
    + Math.max(0, Math.floor(women))
    + Math.max(0, Math.floor(children))
    + Math.max(0, Math.floor(visitors));
}

export function computeAttendanceSummary(sessions: AttendanceSession[]) {
  const totalSessions = sessions.length;
  const totalAttendance = sessions.reduce((sum, s) => sum + (s.totalCount || 0), 0);
  const totalVisitors = sessions.reduce((sum, s) => sum + (s.visitorsCount || 0), 0);
  const averageAttendance = totalSessions === 0 ? 0 : Math.round(totalAttendance / totalSessions);
  return { totalSessions, totalAttendance, totalVisitors, averageAttendance };
}

export function computeFinanceSummary(transactions: FinanceTransaction[]) {
  let approvedIncome = 0;
  let approvedExpenditure = 0;
  let pendingIncome = 0;
  let pendingExpenditure = 0;
  let approvedTithes = 0;
  let approvedOfferings = 0;
  let pendingTithes = 0;
  let pendingOfferings = 0;
  let titheCount = 0;
  let offeringCount = 0;
  let tithesAndOfferings = 0;
  let pendingCount = 0;

  for (const t of transactions) {
    if (t.status === 'voided' || t.status === 'rejected') continue;
    const amt = Number.isFinite(t.amountGHS) ? t.amountGHS : 0;

    if (t.category === 'tithe') titheCount += 1;
    if (t.category === 'offering') offeringCount += 1;

    if (t.status === 'approved') {
      if (t.type === 'income') {
        approvedIncome += amt;
        if (t.category === 'tithe') {
          approvedTithes += amt;
          tithesAndOfferings += amt;
        } else if (t.category === 'offering') {
          approvedOfferings += amt;
          tithesAndOfferings += amt;
        }
      } else {
        approvedExpenditure += amt;
      }
    } else if (t.status === 'pending') {
      pendingCount += 1;
      if (t.type === 'income') {
        pendingIncome += amt;
        if (t.category === 'tithe') pendingTithes += amt;
        else if (t.category === 'offering') pendingOfferings += amt;
      } else {
        pendingExpenditure += amt;
      }
    }
  }

  return {
    approvedIncome: roundGHS(approvedIncome),
    approvedExpenditure: roundGHS(approvedExpenditure),
    netBalance: roundGHS(approvedIncome - approvedExpenditure),
    pendingIncome: roundGHS(pendingIncome),
    pendingExpenditure: roundGHS(pendingExpenditure),
    approvedTithes: roundGHS(approvedTithes),
    approvedOfferings: roundGHS(approvedOfferings),
    pendingTithes: roundGHS(pendingTithes),
    pendingOfferings: roundGHS(pendingOfferings),
    titheCount,
    offeringCount,
    tithesAndOfferings: roundGHS(tithesAndOfferings),
    pendingCount,
  };
}

export function computeNextPledgeState(
  pledgedAmountGHS: number,
  currentPaidGHS: number,
  paymentGHS: number
): { paidAmountGHS: number; status: PledgeStatus; remainingGHS: number } {
  const nextPaid = roundGHS(currentPaidGHS + paymentGHS);
  const remaining = roundGHS(Math.max(0, pledgedAmountGHS - nextPaid));
  const status: PledgeStatus =
    nextPaid >= pledgedAmountGHS ? 'fulfilled' : nextPaid > 0 ? 'partially_paid' : 'active';
  return { paidAmountGHS: nextPaid, status, remainingGHS: remaining };
}

export function computeBudgetVariance(
  budgets: Budget[],
  transactions: FinanceTransaction[]
): Array<{
  category: TransactionCategory;
  label: string;
  allocated: number;
  actual: number;
  remaining: number;
  pct: number;
}> {
  const spentByCategory = new Map<TransactionCategory, number>();
  for (const t of transactions) {
    if (t.type !== 'expenditure' || t.status !== 'approved') continue;
    spentByCategory.set(t.category, roundGHS((spentByCategory.get(t.category) || 0) + t.amountGHS));
  }

  const allocatedByCategory = new Map<TransactionCategory, number>();
  for (const b of budgets) {
    allocatedByCategory.set(
      b.category,
      roundGHS((allocatedByCategory.get(b.category) || 0) + b.allocatedAmountGHS)
    );
  }

  return Array.from(allocatedByCategory.entries()).map(([category, allocated]) => {
    const actual = spentByCategory.get(category) || 0;
    return {
      category,
      label: TRANSACTION_CATEGORY_LABELS[category] || category,
      allocated,
      actual,
      remaining: roundGHS(allocated - actual),
      pct: allocated > 0 ? Math.round((actual / allocated) * 100) : 0,
    };
  });
}

export function computePledgeSummary(pledges: Pledge[]) {
  const activePledges = pledges.filter((p) => p.status !== 'cancelled');
  const totalPledged = roundGHS(activePledges.reduce((s, p) => s + p.pledgedAmountGHS, 0));
  const totalPaid = roundGHS(activePledges.reduce((s, p) => s + p.paidAmountGHS, 0));
  const outstanding = roundGHS(Math.max(0, totalPledged - totalPaid));
  const fulfilledCount = activePledges.filter((p) => p.status === 'fulfilled').length;
  return { totalPledged, totalPaid, outstanding, count: activePledges.length, fulfilledCount };
}
