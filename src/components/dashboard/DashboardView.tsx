import {
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  History,
  Plus,
  ShieldCheck,
  UserPlus,
  Users,
  UsersRound,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { computeBranchSummary } from '../../lib/branchUtils';
import { ALL_BRANCHES_ID, CHURCH_TAGLINE, ROLE_MAP } from '../../lib/constants';
import { formatGHS } from '../../lib/phase34Utils';
import { canCreateBranch, isHQAdmin } from '../../lib/rbac';
import { formatTimestamp } from '../../lib/utils';
import type {
  AuditLog,
  Branch,
  Church,
  ModuleId,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { AnimatedNumber, FadeIn } from '../ui/MotionPrimitives';
import { useInteractionPreferences } from '../../contexts/InteractionPreferencesContext';

interface DashboardViewProps {
  church: Church | null;
  profile: UserProfile;
  branches: Branch[];
  selectedBranchId: string;
  auditLogs: AuditLog[];
  userCount: number | null;
  memberCount?: number;
  visitorCount?: number;
  attendanceAvg?: number;
  upcomingEventsCount?: number;
  netBalanceGHS?: number | null;
  pendingApprovals?: number;
  loadingAudit: boolean;
  initializing: boolean;
  onInitializeOrg: () => Promise<void>;
  onNavigate: (moduleId: ModuleId) => void;
}

function getBranchConfiguredCount(b: Branch): { configured: number; total: number } {
  const fields = [
    Boolean(b.location?.trim()),
    Boolean(b.address?.trim()),
    Boolean(b.contactNumber?.trim()),
    Boolean(b.email?.trim()),
    Boolean(b.pastorName?.trim()),
    Boolean(b.adminName?.trim()),
    Boolean(b.openingDate?.trim()),
  ];
  return { configured: fields.filter(Boolean).length, total: fields.length };
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

const ROADMAP_ITEMS: Array<{
  id: ModuleId;
  title: string;
  phase: string;
  icon: typeof UsersRound;
}> = [
  { id: 'members', title: 'Members', phase: 'Phase 3', icon: UsersRound },
  { id: 'attendance', title: 'Attendance', phase: 'Phase 3', icon: ClipboardCheck },
  { id: 'visitors', title: 'Visitors', phase: 'Phase 3', icon: UserPlus },
  { id: 'finance', title: 'Finance (GH₵)', phase: 'Phase 4', icon: Wallet },
  { id: 'events', title: 'Events', phase: 'Phase 3', icon: Calendar },
];

export function DashboardView({
  church,
  profile,
  branches,
  selectedBranchId,
  auditLogs,
  userCount,
  memberCount = 0,
  visitorCount = 0,
  attendanceAvg = 0,
  upcomingEventsCount = 0,
  netBalanceGHS = null,
  pendingApprovals = 0,
  loadingAudit,
  initializing,
  onInitializeOrg,
  onNavigate,
}: DashboardViewProps) {
  const { effectiveReducedMotion } = useInteractionPreferences();
  const hq = isHQAdmin(profile);
  const canAdd = canCreateBranch(profile);
  const isAll = selectedBranchId === ALL_BRANCHES_ID;
  const scopedBranches = isAll
    ? branches
    : branches.filter((b) => b.branchId === selectedBranchId);
  const summary = computeBranchSummary(scopedBranches);
  const activeBranch = !isAll ? scopedBranches[0] : null;
  const orgInitialized = Boolean(church?.initialized);

  const firstName = (profile.displayName || 'Administrator').trim().split(/\s+/)[0];
  const todayLabel = new Intl.DateTimeFormat('en-GH', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  const readinessChartData = scopedBranches.map((b) => {
    const { configured, total } = getBranchConfiguredCount(b);
    return {
      name: b.name.replace(' Branch', ''),
      configured,
      remaining: total - configured,
    };
  });

  const statusDistribution = [
    { name: 'Active', value: summary.active, color: '#06602B' },
    { name: 'Inactive', value: summary.inactive, color: '#FEBF29' },
    { name: 'Archived', value: summary.archived, color: '#94A3B8' },
  ].filter((item) => item.value > 0);

  const avgCompletionPct =
    scopedBranches.length === 0
      ? 0
      : Math.round(
          (scopedBranches.reduce((acc, b) => {
            const c = getBranchConfiguredCount(b);
            return acc + c.configured / c.total;
          }, 0) /
            scopedBranches.length) *
            100
        );

  return (
    <div className="space-y-6">
      {/* Executive Welcome Hero */}
      <FadeIn>
        <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-[#E2E8E2]">
          <div>
            <p className="text-xs font-medium text-[#64748B]">
              {todayLabel} · {isAll ? 'All Branches' : activeBranch?.name || 'Branch Scope'}
            </p>
            <h1 className="mt-1.5 text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-[#172B18]">
              {getGreeting()}, {firstName}
            </h1>
            <p className="mt-1 text-sm text-[#64748B]">
              {church?.tagline || CHURCH_TAGLINE}.{' '}
              {isAll
                ? 'Live multi-branch overview calculated directly from Cloud Firestore.'
                : 'Profile readiness and verified activity scoped strictly to this branch.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button variant="outline" size="md" onClick={() => onNavigate('audit')}>
              <History className="h-4 w-4 text-[#64748B]" />
              Audit Log
            </Button>
            {canAdd && orgInitialized && (
              <Button size="md" onClick={() => onNavigate('branches')}>
                <Plus className="h-4 w-4" />
                Manage Branches
              </Button>
            )}
            {hq && !orgInitialized && (
              <Button
                variant="gold"
                size="md"
                disabled={initializing}
                onClick={() => void onInitializeOrg()}
              >
                {initializing ? 'Initializing…' : 'Initialize GraceLove Chapel'}
              </Button>
            )}
          </div>
        </section>
      </FadeIn>

      {/* First-Run Initialization Banner */}
      {!orgInitialized && (
        <FadeIn delay={0.04}>
          <div className="glc-card p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#06602B]">
                <ShieldCheck className="h-4 w-4 text-[#FEBF29]" />
                <span>Phase 2 Database Initialization</span>
              </div>
              <h2 className="mt-1.5 text-lg font-semibold text-[#172B18]">
                Set up GraceLove Chapel with Duase Branch and KNUST Branch
              </h2>
              <p className="mt-1 text-sm text-[#64748B] leading-relaxed">
                This one-time action creates the organization document and initializes both
                active branches in Cloud Firestore. Optional profile details stay blank until
                configured by an authorized administrator.
              </p>
            </div>
            {hq && (
              <Button
                variant="gold"
                size="lg"
                disabled={initializing}
                onClick={() => void onInitializeOrg()}
                className="shrink-0"
              >
                {initializing ? 'Initializing…' : 'Initialize Organization'}
              </Button>
            )}
          </div>
        </FadeIn>
      )}

      {/* Asymmetric Executive KPI Grid */}
      <section
        aria-label="Key organization metrics"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-4"
      >
        {/* Dominant Brand Highlight Card */}
        <FadeIn delay={0.05} className="xl:col-span-4">
          <div
            className="h-full rounded-2xl bg-[#06602B] text-white p-6 flex flex-col justify-between gap-5 relative overflow-hidden"
            style={{ boxShadow: 'var(--glc-shadow-card)' }}
          >
            <div
              aria-hidden="true"
              className="absolute -bottom-16 -right-12 h-40 w-40 rounded-full border-[20px] border-[#FEBF29]/12 pointer-events-none"
            />
            <div className="relative z-10 flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-white/80">
                {isAll ? 'Active Branches' : 'Branch Profile Readiness'}
              </p>
              <div className="h-8 w-8 rounded-lg bg-white/10 text-[#FEBF29] flex items-center justify-center shrink-0">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              </div>
            </div>

            <div className="relative z-10">
              <div className="h-0.5 w-8 bg-[#FEBF29] rounded-full mb-3" aria-hidden="true" />
              <p className="text-4xl font-bold tracking-[-0.03em] tabular-nums">
                {isAll ? (
                  <AnimatedNumber value={summary.active} />
                ) : (
                  <>
                    <AnimatedNumber value={avgCompletionPct} />
                    <span>%</span>
                  </>
                )}
              </p>
              <p className="mt-1.5 text-xs text-white/80">
                {isAll
                  ? `${summary.initialCount} initial · ${summary.addedCount} added · ${avgCompletionPct}% avg readiness`
                  : activeBranch
                  ? `${activeBranch.name} (${activeBranch.code})`
                  : 'Select a branch to inspect details'}
              </p>
            </div>
          </div>
        </FadeIn>

        {/* Secondary Crisp White Metric Cards */}
        <FadeIn delay={0.09} className="xl:col-span-8">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 h-full">
            <div className="glc-card p-5 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#64748B]">
                  {isAll ? 'Total Branches' : 'Branch Code'}
                </p>
                <Building2 className="h-4 w-4 text-[#06602B] shrink-0" aria-hidden="true" />
              </div>
              <div>
                <p className="text-3xl font-bold tracking-[-0.025em] text-[#172B18] tabular-nums">
                  {isAll ? (
                    <AnimatedNumber value={summary.total} />
                  ) : (
                    activeBranch?.code || '—'
                  )}
                </p>
                <p className="mt-1 text-xs text-[#64748B] truncate">
                  {isAll
                    ? `${summary.inactive} inactive · ${summary.archived} archived`
                    : activeBranch
                    ? `Status: ${activeBranch.status}`
                    : 'No branch selected'}
                </p>
              </div>
            </div>

            <div className="glc-card p-5 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#64748B]">
                  {isAll ? 'Registered Users' : 'Role Scope'}
                </p>
                <Users className="h-4 w-4 text-[#06602B] shrink-0" aria-hidden="true" />
              </div>
              <div>
                <p className="text-3xl font-bold tracking-[-0.025em] text-[#172B18] tabular-nums">
                  {isAll ? (
                    userCount === null ? (
                      '—'
                    ) : (
                      <AnimatedNumber value={userCount} />
                    )
                  ) : (
                    ROLE_MAP[profile.role]?.scope || 'Branch'
                  )}
                </p>
                <p className="mt-1 text-xs text-[#64748B] truncate">
                  {isAll
                    ? userCount === null
                      ? 'Visible to HQ admins'
                      : 'Verified portal accounts'
                    : ROLE_MAP[profile.role]?.label || profile.role}
                </p>
              </div>
            </div>

            <div className="glc-card p-5 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#64748B]">
                  {netBalanceGHS === null ? 'Reporting Currency' : 'Approved Net Balance'}
                </p>
                <Wallet className="h-4 w-4 text-[#06602B] shrink-0" aria-hidden="true" />
              </div>
              <div>
                <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-[#172B18] tabular-nums truncate">
                  {netBalanceGHS === null ? (
                    church?.currencySymbol || 'GH₵'
                  ) : (
                    <AnimatedNumber value={netBalanceGHS} formatter={formatGHS} />
                  )}
                </p>
                <p className="mt-1 text-xs text-[#64748B] truncate">
                  {netBalanceGHS === null
                    ? 'Restricted to finance roles'
                    : pendingApprovals > 0
                    ? `${pendingApprovals} pending approval${pendingApprovals === 1 ? '' : 's'}`
                    : 'Ghana Cedis (GH₵) ledger'}
                </p>
              </div>
            </div>
          </div>
        </FadeIn>
      </section>

      {/* Visualizations Row: Readiness Bar Chart + Status Distribution Donut */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8 glc-card p-6 flex flex-col">
          <div className="flex items-start justify-between gap-4 mb-5">
            <div>
              <h2 className="text-base font-semibold text-[#172B18]">
                Branch Configuration Readiness
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Configured vs. pending optional profile fields across authorized branches (max 7 fields per branch)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('branches')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#06602B] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Directory
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {readinessChartData.length === 0 ? (
            <div className="flex-1 min-h-[240px] flex items-center justify-center text-sm text-[#64748B] border border-dashed border-[#E2E8E2] rounded-xl">
              Initialize branches to view configuration readiness.
            </div>
          ) : (
            <div className="flex-1 min-h-[250px] w-full">
              <ResponsiveContainer width="100%" height={250}>
                <BarChart
                  data={readinessChartData}
                  margin={{ top: 8, right: 12, left: -16, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8E2" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#172B18', fontSize: 12, fontFamily: 'Inter' }}
                    axisLine={{ stroke: '#E2E8E2' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    domain={[0, 7]}
                    tick={{ fill: '#64748B', fontSize: 12, fontFamily: 'Inter' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F5F7F5' }}
                    contentStyle={{
                      fontFamily: 'Inter, sans-serif',
                      fontSize: '12px',
                      borderRadius: '10px',
                      border: '1px solid #E2E8E2',
                      boxShadow: '0 8px 24px -10px rgba(23,43,24,0.16)',
                      color: '#172B18',
                    }}
                  />
                  <Bar
                    dataKey="configured"
                    name="Configured fields"
                    stackId="a"
                    fill="#06602B"
                    maxBarSize={48}
                    isAnimationActive={!effectiveReducedMotion}
                    animationDuration={460}
                  />
                  <Bar
                    dataKey="remaining"
                    name="Pending setup"
                    stackId="a"
                    fill="#FEBF29"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={48}
                    isAnimationActive={!effectiveReducedMotion}
                    animationDuration={460}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-5 text-xs text-[#64748B]">
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#06602B]" aria-hidden="true" />
              Configured fields
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#FEBF29]" aria-hidden="true" />
              Pending setup
            </span>
          </div>
        </div>

        {/* Status Distribution Donut */}
        <div className="xl:col-span-4 glc-card p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#172B18]">
              Branch Status Mix
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Distribution across active, inactive, and archived records
            </p>
          </div>

          {statusDistribution.length === 0 ? (
            <div className="flex-1 min-h-[200px] flex items-center justify-center text-sm text-[#64748B] border border-dashed border-[#E2E8E2] rounded-xl my-4">
              No branch records yet.
            </div>
          ) : (
            <div className="relative h-[200px] w-full my-2">
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie
                    data={statusDistribution}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={58}
                    outerRadius={82}
                    paddingAngle={2}
                    strokeWidth={0}
                    isAnimationActive={!effectiveReducedMotion}
                    animationDuration={480}
                  >
                    {statusDistribution.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      fontFamily: 'Inter, sans-serif',
                      fontSize: '12px',
                      borderRadius: '10px',
                      border: '1px solid #E2E8E2',
                      color: '#172B18',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-bold text-[#172B18] tabular-nums">
                  {summary.total}
                </span>
                <span className="text-[11px] text-[#64748B]">
                  {summary.total === 1 ? 'Branch' : 'Branches'}
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#E2E8E2] text-xs">
            {[
              { label: 'Active', value: summary.active, color: '#06602B' },
              { label: 'Inactive', value: summary.inactive, color: '#FEBF29' },
              { label: 'Archived', value: summary.archived, color: '#94A3B8' },
            ].map((item) => (
              <div key={item.label} className="text-center">
                <span className="inline-flex items-center gap-1.5 text-[#64748B]">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                  {item.label}
                </span>
                <p className="mt-0.5 text-sm font-bold text-[#172B18] tabular-nums">
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Branch Snapshot Table + Timeline Activity Feed */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-7 glc-card overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-[#E2E8E2] flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#172B18]">
                {isAll ? 'Branch Directory Snapshot' : 'Selected Branch Profile'}
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Live Firestore branch records with configuration progress
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigate('branches')}>
              View All
            </Button>
          </div>

          {scopedBranches.length === 0 ? (
            <div className="flex-1 p-10 flex items-center justify-center text-sm text-[#64748B]">
              No branch records available for your current scope.
            </div>
          ) : (
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8E2] bg-[#FAFBFA] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                    <th className="px-6 py-3">Branch</th>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Setup</th>
                    <th className="px-6 py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E2]">
                  {scopedBranches.map((branch) => {
                    const { configured, total } = getBranchConfiguredCount(branch);
                    const pct = Math.round((configured / total) * 100);
                    return (
                      <tr
                        key={branch.branchId}
                        onClick={() => onNavigate('branches')}
                        className="hover:bg-[#F5F7F5]/75 transition-colors cursor-pointer"
                      >
                        <td className="px-6 py-3.5">
                          <p className="font-semibold text-[#172B18] whitespace-nowrap">
                            {branch.name}
                          </p>
                          <p className="text-xs text-[#64748B] truncate max-w-[180px]">
                            {branch.pastorName || branch.location || 'Details pending'}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-xs font-medium text-[#172B18] tabular-nums whitespace-nowrap">
                          {branch.code}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="flex items-center gap-2.5 min-w-[110px]">
                            <div className="flex-1 h-1.5 rounded-full bg-[#E2E8E2] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#06602B] transition-all duration-300"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="text-xs text-[#64748B] tabular-nums w-8 text-right">
                              {configured}/{total}
                            </span>
                          </div>
                        </td>
                        <td className="px-6 py-3.5 text-right whitespace-nowrap">
                          <span
                            className={`text-xs font-semibold capitalize ${
                              branch.status === 'active'
                                ? 'text-[#06602B]'
                                : branch.status === 'inactive'
                                ? 'text-[#8A6100]'
                                : 'text-[#64748B]'
                            }`}
                          >
                            {branch.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Vertical Timeline Activity Feed */}
        <div className="xl:col-span-5 glc-card p-6 flex flex-col">
          <div className="flex items-start justify-between gap-4 mb-5">
            <div>
              <h2 className="text-base font-semibold text-[#172B18]">
                Activity Timeline
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Immutable entries recorded in Firestore
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('audit')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#06602B] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              View All
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {loadingAudit ? (
            <div className="space-y-3 py-2">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-12 rounded-lg bg-[#F5F7F5] animate-pulse" />
              ))}
            </div>
          ) : auditLogs.length === 0 ? (
            <div className="flex-1 min-h-[200px] flex flex-col items-center justify-center text-center border border-dashed border-[#E2E8E2] rounded-xl p-6">
              <History className="h-5 w-5 text-[#64748B] mb-2" />
              <p className="text-sm font-medium text-[#172B18]">No activity recorded yet</p>
              <p className="mt-1 text-xs text-[#64748B]">
                Organization initialization, branch edits, and access changes appear here automatically.
              </p>
            </div>
          ) : (
            <ol className="relative flex-1 space-y-4 pl-5 before:content-[''] before:absolute before:left-[6px] before:top-2 before:bottom-2 before:w-px before:bg-[#E2E8E2]">
              {auditLogs.slice(0, 6).map((entry) => (
                <li key={entry.id} className="relative">
                  <span
                    aria-hidden="true"
                    className="absolute -left-5 top-1.5 h-3 w-3 rounded-full bg-white border-2 border-[#06602B]"
                  />
                  <p className="text-sm text-[#172B18] leading-snug">{entry.summary}</p>
                  <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
                    {entry.actorName || entry.actorEmail} · {formatTimestamp(entry.createdAt)}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>

      {/* Quick Access to Live Operational Modules */}
      <section aria-label="Church management modules">
        <div className="flex items-center justify-between gap-4 mb-3">
          <h2 className="text-sm font-semibold text-[#172B18]">
            Operational Modules
          </h2>
          <span className="text-xs text-[#64748B]">
            Live branch-scoped Firestore records
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {ROADMAP_ITEMS.map((item) => {
            const Icon = item.icon;
            const subtitle =
              item.id === 'members'
                ? `${memberCount} registered`
                : item.id === 'attendance'
                ? attendanceAvg > 0
                  ? `${attendanceAvg} avg attendance`
                  : 'Log services'
                : item.id === 'visitors'
                ? `${visitorCount} logged`
                : item.id === 'finance'
                ? netBalanceGHS === null
                  ? 'Role-gated (GH₵)'
                  : pendingApprovals > 0
                  ? `${pendingApprovals} pending review`
                  : formatGHS(netBalanceGHS)
                : `${upcomingEventsCount} upcoming`;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className="glc-card-interactive p-4 text-left flex flex-col justify-between gap-3 cursor-pointer group"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="h-8 w-8 rounded-lg bg-[#ECF4EF] text-[#06602B] flex items-center justify-center shrink-0">
                    <Icon className="h-4 w-4" />
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8] group-hover:text-[#06602B] group-hover:translate-x-0.5 transition-all" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#172B18]">{item.title}</p>
                  <p className="text-[11px] text-[#64748B] mt-0.5 tabular-nums truncate">{subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
