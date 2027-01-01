import { useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  ClipboardCheck,
  Download,
  FileBarChart2,
  Printer,
  ShieldCheck,
  UserPlus,
  UsersRound,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { useInteractionPreferences } from '../../contexts/InteractionPreferencesContext';
import { ALL_BRANCHES_ID, CHURCH_NAME, CHURCH_TAGLINE } from '../../lib/constants';
import { formatGHS } from '../../lib/phase34Utils';
import { computeConsolidatedReport } from '../../lib/phase56Utils';
import { canExportData, canViewExecutiveReports, canViewFinance } from '../../lib/rbac';
import { downloadCsv, formatDateOnly } from '../../lib/utils';
import { logReportExport } from '../../services/phase5Service';
import type {
  AttendanceSession,
  Branch,
  Church,
  ChurchEvent,
  Department,
  DepartmentMembership,
  FinanceTransaction,
  Member,
  Pledge,
  UserProfile,
  Visitor,
} from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';

interface ReportsViewProps {
  church: Church | null;
  profile: UserProfile;
  branches: Branch[];
  selectedBranchId: string;
  members: Member[];
  departments: Department[];
  memberships: DepartmentMembership[];
  attendanceSessions: AttendanceSession[];
  visitors: Visitor[];
  events: ChurchEvent[];
  transactions: FinanceTransaction[];
  pledges: Pledge[];
  onExportLogged: () => Promise<void>;
}

const inputClass =
  'h-9 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-xs text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 focus:border-[#06602B] dark:focus:border-[#5EE094]';

export function ReportsView({
  church,
  profile,
  branches,
  selectedBranchId,
  members,
  departments,
  memberships,
  attendanceSessions,
  visitors,
  events,
  transactions,
  pledges,
  onExportLogged,
}: ReportsViewProps) {
  const { isDark } = useInteractionPreferences();
  const canView = canViewExecutiveReports(profile);
  const includeFinance = canViewFinance(profile);
  const allowExport = canExportData(profile);

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const scopedBranches = useMemo(
    () =>
      selectedBranchId === ALL_BRANCHES_ID
        ? branches
        : branches.filter((b) => b.branchId === selectedBranchId),
    [branches, selectedBranchId]
  );

  const report = useMemo(() => {
    const allowedIds = new Set(scopedBranches.map((b) => b.branchId));
    return computeConsolidatedReport({
      branches: scopedBranches,
      members: members.filter((m) => allowedIds.has(m.branchId)),
      departments: departments.filter((d) => allowedIds.has(d.branchId)),
      memberships: memberships.filter((dm) => allowedIds.has(dm.branchId)),
      attendanceSessions: attendanceSessions.filter((s) => allowedIds.has(s.branchId)),
      visitors: visitors.filter((v) => allowedIds.has(v.branchId)),
      events: events.filter((e) => e.branchId === 'all' || allowedIds.has(e.branchId)),
      transactions: transactions.filter((t) => allowedIds.has(t.branchId)),
      pledges: pledges.filter((p) => allowedIds.has(p.branchId)),
      startDate,
      endDate,
      includeFinance,
    });
  }, [
    scopedBranches,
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
  ]);

  if (!canView) {
    return (
      <div className="glc-card p-12 text-center">
        <ShieldCheck className="h-7 w-7 text-[#06602B] dark:text-[#5EE094] mx-auto mb-3" />
        <h1 className="text-lg font-semibold text-[#172B18] dark:text-[#EFF6F1]">Reporting access restricted</h1>
        <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3] max-w-md mx-auto">
          Executive reporting is restricted to authorized headquarters and branch leaders.
        </p>
      </div>
    );
  }

  const scopeLabel =
    selectedBranchId === ALL_BRANCHES_ID
      ? 'Consolidated — All Authorized Branches'
      : scopedBranches[0]?.name || 'Branch Scope';

  const dateRangeLabel =
    startDate || endDate
      ? `${startDate ? formatDateOnly(startDate) : 'Earliest'} to ${
          endDate ? formatDateOnly(endDate) : 'Latest'
        }`
      : 'All recorded dates';

  const handleExportSummaryCsv = async () => {
    const headers = [
      'Branch',
      'Code',
      'Status',
      'Active Members',
      'Total Members',
      'Departments',
      'Attendance Sessions',
      'Total Attendance',
      'Avg Attendance',
      'Visitors',
      'Converted Visitors',
      'Conversion Rate (%)',
      'Upcoming Events',
      ...(includeFinance
        ? [
            'Approved Income (GHS)',
            'Approved Expenditure (GHS)',
            'Net Balance (GHS)',
            'Pending Transactions',
            'Total Pledged (GHS)',
            'Pledge Paid (GHS)',
          ]
        : []),
    ];

    const rows = report.branchBreakdown.map((b) => [
      b.branchName,
      b.branchCode,
      b.branchStatus,
      b.activeMembers,
      b.totalMembers,
      b.departmentsCount,
      b.attendanceSessions,
      b.totalAttendance,
      b.averageAttendance,
      b.visitorsCount,
      b.convertedVisitors,
      b.visitorConversionRatePct,
      b.upcomingEvents,
      ...(includeFinance
        ? [
            b.approvedIncomeGHS.toFixed(2),
            b.approvedExpenditureGHS.toFixed(2),
            b.netBalanceGHS.toFixed(2),
            b.pendingTransactions,
            b.totalPledgedGHS.toFixed(2),
            b.totalPledgePaidGHS.toFixed(2),
          ]
        : []),
    ]);

    downloadCsv(`gracelove-executive-report-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
    await logReportExport(profile, selectedBranchId, `Executive Summary CSV (${scopeLabel})`);
    await onExportLogged();
    toast.success('Executive report CSV exported and logged.');
  };

  const handlePrintPdf = async () => {
    await logReportExport(profile, selectedBranchId, `Printable Executive PDF (${scopeLabel})`);
    await onExportLogged();
    window.print();
  };

  const chartData = report.branchBreakdown.map((b) => ({
    name: b.branchName.replace(' Branch', ''),
    Members: b.activeMembers,
    AvgAttendance: b.averageAttendance,
    Visitors: b.visitorsCount,
  }));

  const financeChartData = report.branchBreakdown.map((b) => ({
    name: b.branchName.replace(' Branch', ''),
    Income: b.approvedIncomeGHS,
    Expenditure: b.approvedExpenditureGHS,
  }));

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#172B18] dark:text-[#EFF6F1]">
            Reporting Centre
          </h1>
          <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
            Consolidated multi-branch insights computed live from Firestore with printable official PDF branding.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {allowExport && (
            <Button variant="outline" onClick={() => void handleExportSummaryCsv()}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          )}
          <Button onClick={() => void handlePrintPdf()}>
            <Printer className="h-4 w-4" />
            Print / Save PDF
          </Button>
        </div>
      </div>

      {/* Date Range Controls */}
      <div className="glc-card p-4 flex flex-wrap items-center gap-3 no-print">
        <span className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">Report Period:</span>
        <div className="flex items-center gap-2">
          <label htmlFor="rpt-start" className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
            From
          </label>
          <input
            id="rpt-start"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className={inputClass}
          />
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="rpt-end" className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
            To
          </label>
          <input
            id="rpt-end"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className={inputClass}
          />
        </div>
        {(startDate || endDate) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setStartDate('');
              setEndDate('');
            }}
          >
            Clear Dates
          </Button>
        )}
        <span className="ml-auto text-xs text-[#64748B] dark:text-[#9BB0A3]">
          Scope: <strong className="text-[#172B18] dark:text-[#EFF6F1]">{scopeLabel}</strong>
        </span>
      </div>

      {/* Printable Report Surface */}
      <div className="print-surface space-y-6">
        {/* Official Report Header */}
        <div className="glc-card p-6 border-t-4 border-t-[#06602B] dark:border-t-[#22C55E] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <BrandLogo src={church?.logoUrl} size="md" />
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3]">{church?.tagline || CHURCH_TAGLINE}</p>
          </div>
          <div className="sm:text-right">
            <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[#06602B] dark:text-[#5EE094]">
              Executive Report
            </p>
            <p className="text-base font-bold text-[#172B18] dark:text-[#EFF6F1]">{scopeLabel}</p>
            <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-0.5 tabular-nums">
              Period: {dateRangeLabel} · Generated by {profile.displayName}
            </p>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="glc-card p-5">
            <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#9BB0A3]">
              <span>Active Members</span>
              <UsersRound className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
            </div>
            <p className="mt-2 text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
              {report.activeMembers}
            </p>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
              {report.totalMembers} total · {report.maleMembers}M / {report.femaleMembers}F
            </p>
          </div>

          <div className="glc-card p-5">
            <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#9BB0A3]">
              <span>Avg Service Attendance</span>
              <ClipboardCheck className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
            </div>
            <p className="mt-2 text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
              {report.averageAttendance}
            </p>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
              {report.totalAttendance} total across {report.totalAttendanceSessions} sessions
            </p>
          </div>

          <div className="glc-card p-5">
            <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#9BB0A3]">
              <span>Visitor Conversion</span>
              <UserPlus className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
            </div>
            <p className="mt-2 text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
              {report.visitorConversionRatePct}%
            </p>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
              {report.convertedVisitors} converted of {report.totalVisitors} visitors
            </p>
          </div>

          <div className="glc-card p-5">
            <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#9BB0A3]">
              <span>{includeFinance ? 'Approved Net Balance' : 'Departments & Events'}</span>
              {includeFinance ? (
                <Wallet className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
              ) : (
                <Calendar className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
              )}
            </div>
            <p className="mt-2 text-2xl font-bold text-[#172B18] dark:text-[#EFF6F1] tabular-nums truncate">
              {includeFinance ? formatGHS(report.netBalanceGHS) : report.totalDepartments}
            </p>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums truncate">
              {includeFinance
                ? `Tithes & Offerings: ${formatGHS(report.tithesAndOfferingsGHS)}`
                : `${report.upcomingEvents} upcoming · ${report.completedEvents} completed`}
            </p>
          </div>
        </section>

        {/* Charts */}
        <section className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <div className="glc-card p-6">
            <div className="flex items-center gap-2 mb-4">
              <FileBarChart2 className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
              <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                Membership, Attendance & Visitors by Branch
              </h2>
            </div>
            {chartData.length === 0 ? (
              <div className="h-[230px] flex items-center justify-center text-sm text-[#64748B] dark:text-[#9BB0A3] border border-dashed border-[#E2E8E2] dark:border-[#264232] rounded-xl">
                No branch records available.
              </div>
            ) : (
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#20372A' : '#E2E8E2'} vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: isDark ? '#EFF6F1' : '#172B18', fontSize: 12, fontFamily: '"Plus Jakarta Sans"' }} axisLine={{ stroke: isDark ? '#20372A' : '#E2E8E2' }} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fill: isDark ? '#9BB0A3' : '#64748B', fontSize: 12, fontFamily: '"Plus Jakarta Sans"' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        fontFamily: '"Plus Jakarta Sans", sans-serif',
                        fontSize: '12px',
                        borderRadius: '10px',
                        border: isDark ? '1px solid #20372A' : '1px solid #E2E8E2',
                        backgroundColor: isDark ? '#101C15' : '#FFFFFF',
                        color: isDark ? '#EFF6F1' : '#172B18',
                      }}
                    />
                    <Bar dataKey="Members" fill={isDark ? '#22C55E' : '#06602B'} radius={[4, 4, 0, 0]} maxBarSize={36} />
                    <Bar dataKey="AvgAttendance" name="Avg Attendance" fill="#FEBF29" radius={[4, 4, 0, 0]} maxBarSize={36} />
                    <Bar dataKey="Visitors" fill={isDark ? '#9BB0A3' : '#64748B'} radius={[4, 4, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {includeFinance ? (
            <div className="glc-card p-6">
              <div className="flex items-center gap-2 mb-4">
                <Wallet className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
                <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  Approved Income vs. Expenditure (GH₵)
                </h2>
              </div>
              {financeChartData.length === 0 ? (
                <div className="h-[230px] flex items-center justify-center text-sm text-[#64748B] dark:text-[#9BB0A3] border border-dashed border-[#E2E8E2] dark:border-[#264232] rounded-xl">
                  No approved financial entries available.
                </div>
              ) : (
                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={financeChartData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#20372A' : '#E2E8E2'} vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: isDark ? '#EFF6F1' : '#172B18', fontSize: 12, fontFamily: '"Plus Jakarta Sans"' }} axisLine={{ stroke: isDark ? '#20372A' : '#E2E8E2' }} tickLine={false} />
                      <YAxis tick={{ fill: isDark ? '#9BB0A3' : '#64748B', fontSize: 11, fontFamily: '"Plus Jakarta Sans"' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        formatter={(val) => formatGHS(Number(val || 0))}
                        contentStyle={{
                          fontFamily: '"Plus Jakarta Sans", sans-serif',
                          fontSize: '12px',
                          borderRadius: '10px',
                          border: isDark ? '1px solid #20372A' : '1px solid #E2E8E2',
                          backgroundColor: isDark ? '#101C15' : '#FFFFFF',
                          color: isDark ? '#EFF6F1' : '#172B18',
                        }}
                      />
                      <Bar dataKey="Income" fill={isDark ? '#22C55E' : '#06602B'} radius={[4, 4, 0, 0]} maxBarSize={40} />
                      <Bar dataKey="Expenditure" fill="#FEBF29" radius={[4, 4, 0, 0]} maxBarSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          ) : (
            <div className="glc-card p-6 flex flex-col justify-center items-center text-center">
              <ShieldCheck className="h-6 w-6 text-[#06602B] dark:text-[#5EE094] mb-2" />
              <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                Financial breakdown hidden by role
              </h2>
              <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3] max-w-sm">
                GH₵ income, expenditure, and pledge summaries appear only for authorized headquarters and branch finance roles.
              </p>
            </div>
          )}
        </section>

        {/* Consolidated Branch Comparison Table */}
        <section className="glc-card overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E2E8E2] dark:border-[#20372A] flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
              <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                Branch Performance Summary
              </h2>
            </div>
            <span className="text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
              {report.totalBranches} {report.totalBranches === 1 ? 'branch' : 'branches'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-[#FAFBFA] dark:bg-[#15241B] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] dark:text-[#9BB0A3]">
                  <th className="px-5 py-3.5">Branch</th>
                  <th className="px-4 py-3.5 text-right">Members</th>
                  <th className="px-4 py-3.5 text-right">Depts</th>
                  <th className="px-4 py-3.5 text-right">Avg Att.</th>
                  <th className="px-4 py-3.5 text-right">Visitors</th>
                  <th className="px-4 py-3.5 text-right">Events</th>
                  {includeFinance && (
                    <>
                      <th className="px-4 py-3.5 text-right">Income (GH₵)</th>
                      <th className="px-4 py-3.5 text-right">Expenses (GH₵)</th>
                      <th className="px-5 py-3.5 text-right">Net (GH₵)</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E2] dark:divide-[#20372A]">
                {report.branchBreakdown.map((row) => (
                  <tr key={row.branchId} className="hover:bg-[#F5F7F5]/70 dark:hover:bg-[#15241B]/70">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap">{row.branchName}</p>
                      <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">{row.branchCode}</p>
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-[#172B18] dark:text-[#EFF6F1] font-medium">
                      {row.activeMembers}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-[#64748B] dark:text-[#9BB0A3]">
                      {row.departmentsCount}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-[#172B18] dark:text-[#EFF6F1]">
                      {row.averageAttendance}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-[#64748B] dark:text-[#9BB0A3]">
                      {row.visitorsCount} ({row.visitorConversionRatePct}%)
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-[#64748B] dark:text-[#9BB0A3]">
                      {row.upcomingEvents}
                    </td>
                    {includeFinance && (
                      <>
                        <td className="px-4 py-3.5 text-right tabular-nums text-[#06602B] dark:text-[#5EE094] font-medium whitespace-nowrap">
                          {formatGHS(row.approvedIncomeGHS)}
                        </td>
                        <td className="px-4 py-3.5 text-right tabular-nums text-[#64748B] dark:text-[#9BB0A3] whitespace-nowrap">
                          {formatGHS(row.approvedExpenditureGHS)}
                        </td>
                        <td className="px-5 py-3.5 text-right tabular-nums font-bold text-[#172B18] dark:text-[#EFF6F1] whitespace-nowrap">
                          {formatGHS(row.netBalanceGHS)}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] flex flex-wrap items-center justify-between gap-2 pt-1">
          <span>{church?.name || CHURCH_NAME} — Official Consolidated Report</span>
          <span>Prepared in accordance with Ghana’s Data Protection Act, 2012 (Act 843)</span>
        </p>
      </div>
    </div>
  );
}
