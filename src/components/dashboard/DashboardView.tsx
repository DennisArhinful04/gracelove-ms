import { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Cake,
  Calendar,
  History,
  KeyRound,
  Lock,
  MapPin,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  canViewMemberBirthday,
  computeBirthdayTiming,
  formatBirthdayDisplay,
} from '../../lib/birthdayUtils';
import { computeBranchSummary } from '../../lib/branchUtils';
import { ALL_BRANCHES_ID, CHURCH_TAGLINE, ROLE_MAP } from '../../lib/constants';
import {
  buildAttendanceSparkline,
  buildAttendanceTrend,
  buildBranchStatusSegments,
  buildMemberSparkline,
  buildVisitorSparkline,
  computeMonthlyGivingSummary,
  GLC_CHART_PALETTE,
  selectUpcomingEvents,
} from '../../lib/dashboardCharts';
import { formatGHS } from '../../lib/phase34Utils';
import {
  canBypassAdminAccessPassword,
  canCreateBranch,
  canManageFollowUpTemplates,
  canViewFinance,
  canViewInactivityAlerts,
  isHQAdmin,
  isHQViewer,
} from '../../lib/rbac';
import { downloadCsv, formatDateOnly, formatTimestamp } from '../../lib/utils';
import type {
  AdminAccessSessionState,
  AppNotification,
  AttendanceSession,
  AuditLog,
  Branch,
  Church,
  ChurchEvent,
  DepartmentMembership,
  FinanceTransaction,
  Member,
  ModuleId,
  UserProfile,
  Visitor,
} from '../../types/chms';
import { useInteractionPreferences } from '../../contexts/InteractionPreferencesContext';
import { Button } from '../ui/Button';
import { FadeIn } from '../ui/MotionPrimitives';
import {
  CollapsibleOverviewCard,
  SaasPageHeader,
  SemicircleGaugeChart,
  SoftStatusLabel,
  SparklineStatCard,
} from '../ui/SaasPrimitives';
import { UserAvatar } from '../ui/UserAvatar';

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
  members?: Member[];
  visitors?: Visitor[];
  attendanceSessions?: AttendanceSession[];
  events?: ChurchEvent[];
  transactions?: FinanceTransaction[];
  notifications?: AppNotification[];
  memberships?: DepartmentMembership[];
  loadingAudit: boolean;
  initializing: boolean;
  adminSession?: AdminAccessSessionState | null;
  onLockAdminAccess?: () => Promise<void>;
  onInitializeOrg: () => Promise<void>;
  onNavigate: (moduleId: ModuleId) => void;
  onOpenMemberProfile?: (memberId: string) => void;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function DashboardView({
  church,
  profile,
  branches,
  selectedBranchId,
  auditLogs,
  memberCount = 0,
  visitorCount = 0,
  attendanceAvg = 0,
  netBalanceGHS = null,
  pendingApprovals = 0,
  members = [],
  visitors = [],
  attendanceSessions = [],
  events = [],
  transactions = [],
  notifications = [],
  memberships = [],
  loadingAudit,
  initializing,
  adminSession = null,
  onLockAdminAccess,
  onInitializeOrg,
  onNavigate,
  onOpenMemberProfile,
}: DashboardViewProps) {
  const { effectiveReducedMotion, isDark } = useInteractionPreferences();
  const hq = isHQAdmin(profile);
  const canAdd = canCreateBranch(profile);
  const financeAllowed = canViewFinance(profile);
  const showInactivityAlerts = canViewInactivityAlerts(profile);
  const canEditTemplates = canManageFollowUpTemplates(profile);
  const isAll = selectedBranchId === ALL_BRANCHES_ID;
  const scopedBranches = useMemo(
    () => (isAll ? branches : branches.filter((b) => b.branchId === selectedBranchId)),
    [branches, isAll, selectedBranchId]
  );
  const activeBranch = !isAll ? scopedBranches[0] : null;
  const orgInitialized = Boolean(church?.initialized);
  const branchSummary = useMemo(() => computeBranchSummary(scopedBranches), [scopedBranches]);
  const branchStatusData = useMemo(() => buildBranchStatusSegments(scopedBranches), [scopedBranches]);

  const inactiveMembersCount = useMemo(
    () => members.filter((m) => m.status === 'inactive').length,
    [members]
  );

  const recentInactivityAlerts = useMemo(
    () =>
      notifications.filter(
        (n) => n.category === 'system' && n.targetModule === 'members'
      ),
    [notifications]
  );

  const recentAutoInactivatedAudits = useMemo(
    () => auditLogs.filter((l) => l.action === 'member_auto_inactivated'),
    [auditLogs]
  );

  const memberSpark = useMemo(() => buildMemberSparkline(members), [members]);
  const attendanceTrend = useMemo(
    () => buildAttendanceTrend(attendanceSessions, 8),
    [attendanceSessions]
  );
  const attendanceSpark = useMemo(
    () => buildAttendanceSparkline(attendanceSessions),
    [attendanceSessions]
  );
  const visitorSpark = useMemo(() => buildVisitorSparkline(visitors), [visitors]);
  const givingSummary = useMemo(
    () => computeMonthlyGivingSummary(transactions),
    [transactions]
  );
  const upcomingEvents = useMemo(() => selectUpcomingEvents(events, 5), [events]);

  const canSeeBirthdaysCard =
    isHQViewer(profile) ||
    profile.role === 'general_secretary' ||
    profile.role === 'branch_pastor' ||
    profile.role === 'department_head';

  const upcomingBirthdays = useMemo(() => {
    if (!canSeeBirthdaysCard) return [];
    const list: Array<{ member: Member; fullName: string; daysUntil: number }> = [];
    for (const m of members) {
      if (m.status === 'archived' || !m.dateOfBirth) continue;
      if (!canViewMemberBirthday(profile, m, memberships)) continue;
      const timing = computeBirthdayTiming(m.dateOfBirth);
      if (!timing || timing.daysUntil > 7) continue;
      list.push({
        member: m,
        fullName: `${m.firstName} ${m.lastName}`.trim(),
        daysUntil: timing.daysUntil,
      });
    }
    return list.sort((a, b) => a.daysUntil - b.daysUntil || a.fullName.localeCompare(b.fullName));
  }, [canSeeBirthdaysCard, members, profile, memberships]);

  const latestAttendanceTotal =
    attendanceTrend.length > 0 ? attendanceTrend[attendanceTrend.length - 1].total : attendanceAvg;
  const prevAttendanceTotal =
    attendanceTrend.length > 1 ? attendanceTrend[attendanceTrend.length - 2].total : 0;
  const attendanceDeltaPct =
    prevAttendanceTotal > 0
      ? Math.round(((latestAttendanceTotal - prevAttendanceTotal) / prevAttendanceTotal) * 1000) / 10
      : null;

  const firstName = (profile.displayName || 'Administrator').trim().split(/\s+/)[0];
  const scopeLabel = isAll ? 'All Branches' : activeBranch?.name || 'Branch Scope';
  const roleTitle = ROLE_MAP[profile.role]?.label || profile.role;
  const dashboardLabel = `${roleTitle} Dashboard`;
  const bypassesAdminPassword = canBypassAdminAccessPassword(profile);

  const handleExportSummary = () => {
    downloadCsv(
      `gracelove-dashboard-summary-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Metric', 'Scope', 'Value'],
      [
        ['Total Members', scopeLabel, String(memberCount)],
        ['Average Service Attendance', scopeLabel, String(attendanceAvg)],
        ['Latest Service Attendance', scopeLabel, String(latestAttendanceTotal)],
        [
          'Approved Giving This Month (GH₵)',
          scopeLabel,
          financeAllowed ? String(givingSummary.totalThisMonth) : 'Restricted',
        ],
        ['New Visitors Logged', scopeLabel, String(visitorCount)],
        ['Active Branches', scopeLabel, String(branchSummary.active)],
        ['Upcoming Events', scopeLabel, String(upcomingEvents.length)],
      ]
    );
  };

  return (
    <div className="space-y-6">
      {/* Page Header: Breadcrumbs + Title + Primary CTA */}
      <FadeIn>
        <SaasPageHeader
          breadcrumbs={[
            { label: church?.name || 'GraceLove Chapel' },
            { label: dashboardLabel },
          ]}
          title={`${getGreeting()}, ${firstName}`}
          description={`${roleTitle} · ${church?.tagline || CHURCH_TAGLINE}. Overview of members, attendance, giving, and upcoming programmes for ${scopeLabel}.`}
          actions={
            <>
              {hq && !orgInitialized ? (
                <Button
                  variant="gold"
                  size="md"
                  disabled={initializing}
                  onClick={() => void onInitializeOrg()}
                >
                  {initializing ? 'Initializing…' : 'Initialize GraceLove Chapel'}
                </Button>
              ) : (
                <>
                  <Button variant="outline" size="md" onClick={() => onNavigate('attendance')}>
                    Record Attendance
                  </Button>
                  {canAdd ? (
                    <Button size="md" onClick={() => onNavigate('branches')}>
                      <Plus className="h-4 w-4" />
                      Add Location
                    </Button>
                  ) : (
                    <Button size="md" onClick={() => onNavigate('members')}>
                      <Plus className="h-4 w-4" />
                      Members
                    </Button>
                  )}
                </>
              )}
            </>
          }
        />
      </FadeIn>

      {/* Admin Access Quick-Access Card: prompt ONLY for non-bypass roles; Super Admin gets Settings link; Head Pastor bypasses cleanly */}
      {!bypassesAdminPassword && (
        <FadeIn delay={0.03}>
          <section
            aria-label="Admin Access quick entry"
            className={`rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_1px_3px_rgba(23,43,24,0.03)] ${
              adminSession
                ? 'bg-[#ECF4EF] dark:bg-[#06602B]/25 border-[#06602B]/30 dark:border-[#199E4E]/45'
                : 'bg-white dark:bg-[#101C15] border-[#E2E8E2] dark:border-[#20372A]'
            }`}
          >
            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
              <div
                className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 ${
                  adminSession
                    ? 'bg-[#06602B] text-[#FEBF29]'
                    : 'bg-[#ECF4EF] dark:bg-[#15241B] border border-[#DCE6DE] dark:border-[#20372A] text-[#06602B] dark:text-[#FEBF29]'
                }`}
              >
                {adminSession ? (
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <KeyRound className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-[#172B18] dark:text-[#EFF6F1]">Admin Access</h2>
                  <SoftStatusLabel tone={adminSession ? 'green' : 'gold'}>
                    {adminSession ? 'Admin Access Active' : 'Password Protected'}
                  </SoftStatusLabel>
                </div>
                <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
                  {adminSession
                    ? 'Elevated session is active. Your original account role remains preserved.'
                    : 'Authorised staff can unlock restricted church management information using the central Admin Access Password.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {adminSession && onLockAdminAccess && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void onLockAdminAccess()}
                >
                  <Lock className="h-3.5 w-3.5" />
                  Lock Admin Access
                </Button>
              )}
              <Button
                type="button"
                variant={adminSession ? 'primary' : 'outline'}
                size="sm"
                onClick={() => onNavigate('admin-access')}
              >
                <KeyRound className="h-3.5 w-3.5" />
                {adminSession ? 'Open Admin Panel' : 'Open Admin Access'}
              </Button>
            </div>
          </section>
        </FadeIn>
      )}

      {hq && (
        <FadeIn delay={0.03}>
          <section
            aria-label="Super Administrator access control"
            className="rounded-xl border border-[#06602B]/20 dark:border-[#199E4E]/40 bg-[#ECF4EF]/70 dark:bg-[#06602B]/20 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-[#06602B] text-[#FEBF29] flex items-center justify-center shrink-0">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[#172B18] dark:text-[#EFF6F1]">Super Administrator Authority</span>
                  <SoftStatusLabel tone="gold">Direct Full Access</SoftStatusLabel>
                </div>
                <p className="text-[11px] text-[#475569] dark:text-[#B4C6BB] leading-relaxed sm:truncate">
                  Full system control active. Configure Admin Access passwords and eligible roles in Settings.
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onNavigate('settings')}
              className="shrink-0"
            >
              <KeyRound className="h-3.5 w-3.5 text-[#06602B] dark:text-[#FEBF29]" />
              Admin Access Settings
            </Button>
          </section>
        </FadeIn>
      )}

      {/* First-Run Initialization Prompt */}
      {!orgInitialized && (
        <FadeIn delay={0.04}>
          <div className="bg-white dark:bg-[#101C15] border border-[#F5DF9A] dark:border-[#FEBF29]/40 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-[0_1px_3px_rgba(23,43,24,0.03)]">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#8A6100] dark:text-[#FEBF29]">
                <ShieldCheck className="h-4 w-4 text-[#FEBF29]" />
                <span>Organization Setup Required</span>
              </div>
              <h2 className="mt-1 text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                Set up GraceLove Chapel with Duase Branch and KNUST Branch
              </h2>
              <p className="mt-1 text-sm text-[#64748B] dark:text-[#9BB0A3]">
                Run this one-time setup to create the organization profile and initialize both active branches in Cloud Firestore.
              </p>
            </div>
            {hq && (
              <Button
                variant="gold"
                size="md"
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

      {/* Pastoral Care & 90-Day Inactivity Alert Banner */}
      {showInactivityAlerts &&
        (inactiveMembersCount > 0 ||
          recentInactivityAlerts.length > 0 ||
          recentAutoInactivatedAudits.length > 0) && (
          <FadeIn delay={0.05}>
            <div className="bg-white dark:bg-[#101C15] border border-[#F5DF9A] dark:border-[#FEBF29]/40 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-[0_1px_3px_rgba(23,43,24,0.03)]">
              <div className="flex items-start gap-3.5 max-w-3xl">
                <div className="h-10 w-10 rounded-xl bg-[#FEF8E2] dark:bg-[#FEBF29]/15 border border-[#F5DF9A] dark:border-[#FEBF29]/40 text-[#8A6100] dark:text-[#FEBF29] flex items-center justify-center shrink-0 mt-0.5">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-[#8A6100] dark:text-[#FEBF29]">
                      Attendance &amp; Inactivity Alert
                    </span>
                    <SoftStatusLabel tone="gold">
                      {inactiveMembersCount} Inactive Member{inactiveMembersCount === 1 ? '' : 's'}
                    </SoftStatusLabel>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    {recentInactivityAlerts[0]?.message ||
                      recentAutoInactivatedAudits[0]?.summary ||
                      `${inactiveMembersCount} member(s) in ${scopeLabel} are currently marked Inactive (90+ days without attendance).`}
                  </p>
                  <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                    Inactive members are excluded from routine broadcasts unless explicitly included. Recording attendance automatically restores them to Active.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onNavigate('members')}
                >
                  Review Inactive Members
                </Button>
                {canEditTemplates && (
                  <Button
                    size="sm"
                    onClick={() => onNavigate('announcements')}
                  >
                    Follow-Up Template
                  </Button>
                )}
              </div>
            </div>
          </FadeIn>
        )}

      {/* Collapsible Overview Section with Sparkline KPIs + Attendance Trend + Status Gauge */}
      <CollapsibleOverviewCard
        title="Church Overview"
        filterSlot={
          <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#ECF4EF] dark:bg-[#15241B] border border-[#DCE6DE] dark:border-[#20372A] text-xs font-semibold text-[#06602B] dark:text-[#5EE094]">
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            {scopeLabel}
          </span>
        }
        updatedLabel="Live from Firestore"
        onExport={handleExportSummary}
        exportLabel="Export"
      >
        {/* 4 Sparkline KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <SparklineStatCard
            kicker="Congregation"
            label="Total Members"
            value={memberCount}
            subtitle={isAll ? `${branchSummary.active} active branches` : activeBranch?.code || 'Branch'}
            data={memberSpark}
            strokeColor={GLC_CHART_PALETTE.greenDeep}
            fillId="glc-spark-members"
            reducedMotion={effectiveReducedMotion}
            onClick={() => onNavigate('members')}
          />

          <SparklineStatCard
            kicker="Services"
            label="Weekly Attendance"
            value={latestAttendanceTotal}
            deltaPct={attendanceDeltaPct}
            subtitle={`Avg ${attendanceAvg} per service`}
            data={attendanceSpark}
            strokeColor={GLC_CHART_PALETTE.greenMid}
            fillId="glc-spark-attendance"
            reducedMotion={effectiveReducedMotion}
            onClick={() => onNavigate('attendance')}
          />

          <SparklineStatCard
            kicker="Stewardship"
            label="Giving This Month"
            value={financeAllowed ? givingSummary.totalThisMonth : 0}
            formatter={financeAllowed ? formatGHS : () => 'Restricted'}
            deltaPct={financeAllowed && givingSummary.totalPreviousMonth > 0 ? givingSummary.deltaPct : null}
            subtitle={
              financeAllowed
                ? pendingApprovals > 0
                  ? `${pendingApprovals} pending approval`
                  : netBalanceGHS !== null
                  ? `Net ${formatGHS(netBalanceGHS)}`
                  : 'Approved income (GH₵)'
                : 'Finance role required'
            }
            data={givingSummary.sparkline}
            strokeColor={GLC_CHART_PALETTE.gold}
            fillId="glc-spark-giving"
            reducedMotion={effectiveReducedMotion}
            onClick={() => onNavigate('finance')}
          />

          <SparklineStatCard
            kicker="Outreach"
            label="New Visitors"
            value={visitorCount}
            subtitle={`${visitors.filter((v) => v.status === 'new' || v.status === 'contacted').length} open follow-up`}
            data={visitorSpark}
            strokeColor={GLC_CHART_PALETTE.greenLight}
            fillId="glc-spark-visitors"
            reducedMotion={effectiveReducedMotion}
            onClick={() => onNavigate('visitors')}
          />
        </div>

        {/* Attendance Trend + Branch Network Semicircle Gauge */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
          <div className="xl:col-span-8 bg-[#FBFCFB] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#20372A] rounded-xl p-4 sm:p-5 flex flex-col">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
              <div>
                <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9BB0A3]">Analytics</p>
                <h3 className="mt-0.5 text-[15px] font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  Attendance Trend
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('attendance')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#06602B] dark:text-[#5EE094] hover:underline cursor-pointer whitespace-nowrap"
              >
                Open Attendance
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {attendanceTrend.length === 0 ? (
              <div className="flex-1 min-h-[220px] flex flex-col items-center justify-center text-center border border-dashed border-[#DCE6DE] dark:border-[#274232] rounded-xl p-6">
                <p className="text-sm font-medium text-[#172B18] dark:text-[#EFF6F1]">No attendance sessions yet</p>
                <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3] max-w-sm">
                  Record your first Sunday or midweek service to see live attendance trends here.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => onNavigate('attendance')}
                >
                  Record Service Attendance
                </Button>
              </div>
            ) : (
              <div className="flex-1 min-h-[230px] w-full">
                <ResponsiveContainer width="100%" height={230}>
                  <AreaChart
                    data={attendanceTrend}
                    margin={{ top: 8, right: 12, left: -16, bottom: 2 }}
                  >
                    <defs>
                      <linearGradient id="glc-att-area-total" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={isDark ? '#22C55E' : '#06602B'} stopOpacity={0.28} />
                        <stop offset="95%" stopColor={isDark ? '#22C55E' : '#06602B'} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={isDark ? '#21372A' : '#E2E8E2'}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: isDark ? '#9BB0A3' : '#64748B', fontSize: 12, fontFamily: '"Plus Jakarta Sans"' }}
                      axisLine={{ stroke: isDark ? '#21372A' : '#E2E8E2' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: isDark ? '#9BB0A3' : '#64748B', fontSize: 12, fontFamily: '"Plus Jakarta Sans"' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#172B18',
                        border: '1px solid rgba(254, 191, 41, 0.35)',
                        borderRadius: '10px',
                        fontSize: '12px',
                        fontFamily: '"Plus Jakarta Sans", sans-serif',
                        color: '#FFFFFF',
                        boxShadow: '0 8px 20px rgba(0,0,0,0.35)',
                      }}
                      itemStyle={{ color: '#FFFFFF' }}
                    />
                    <Area
                      type="monotone"
                      dataKey="total"
                      name="Total Attendance"
                      stroke={isDark ? '#22C55E' : '#06602B'}
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#glc-att-area-total)"
                      isAnimationActive={!effectiveReducedMotion}
                      animationDuration={480}
                    />
                    <Area
                      type="monotone"
                      dataKey="adults"
                      name="Adults"
                      stroke="#FEBF29"
                      strokeWidth={2}
                      fillOpacity={0}
                      isAnimationActive={!effectiveReducedMotion}
                      animationDuration={480}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-5 text-xs text-[#64748B] dark:text-[#9BB0A3]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#06602B] dark:bg-[#22C55E]" aria-hidden="true" />
                Total Attendance
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#FEBF29]" aria-hidden="true" />
                Adults
              </span>
            </div>
          </div>

          <div className="xl:col-span-4">
            <SemicircleGaugeChart
              kicker="Network"
              title="Church Locations"
              centerLabel="Total Count"
              centerValue={branchStatusData.total}
              segments={branchStatusData.segments}
              footerItems={[
                { label: 'Active', value: branchStatusData.active, color: GLC_CHART_PALETTE.greenDeep },
                { label: 'Inactive', value: branchStatusData.inactive, color: GLC_CHART_PALETTE.gold },
                { label: 'Archived', value: branchStatusData.archived, color: GLC_CHART_PALETTE.slateMuted },
              ]}
              reducedMotion={effectiveReducedMotion}
            />
          </div>
        </div>
      </CollapsibleOverviewCard>

      {/* Upcoming Birthdays Highlight Card */}
      {canSeeBirthdaysCard && (
        <section className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl shadow-[0_1px_3px_rgba(23,43,24,0.03)] p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-[#FFF8E3] dark:bg-[#FEBF29]/15 border border-[#F5DF9A] dark:border-[#FEBF29]/40 text-[#8A6100] dark:text-[#FEBF29] flex items-center justify-center shrink-0">
                <Cake className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-[15px] font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  Birthdays This Week
                </h2>
                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3]">
                  {upcomingBirthdays.length === 0
                    ? 'No upcoming member birthdays in the next 7 days.'
                    : `${upcomingBirthdays.length} member${upcomingBirthdays.length === 1 ? '' : 's'} celebrating today or within 7 days.`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('birthdays')}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#ECF4EF] dark:bg-[#06602B]/30 hover:bg-[#DFECE4] dark:hover:bg-[#06602B]/45 text-xs font-semibold text-[#06602B] dark:text-[#5EE094] transition-colors cursor-pointer whitespace-nowrap"
            >
              Open Birthdays
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {upcomingBirthdays.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {upcomingBirthdays.slice(0, 4).map(({ member, fullName, daysUntil }) => (
                <button
                  key={member.id}
                  type="button"
                  onClick={() =>
                    onOpenMemberProfile
                      ? onOpenMemberProfile(member.id)
                      : onNavigate('birthdays')
                  }
                  className="flex items-center gap-3 p-3 rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] hover:border-[#06602B]/40 dark:hover:border-[#FEBF29]/55 text-left transition-colors cursor-pointer"
                >
                  <UserAvatar
                    src={member.photoURL}
                    name={fullName}
                    seed={member.id}
                    size="md"
                    ring={daysUntil === 0 ? 'gold' : 'green'}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">{fullName}</p>
                    <p className="text-[11px] text-[#06602B] dark:text-[#FEBF29] font-medium mt-0.5">
                      {daysUntil === 0
                        ? 'Birthday Today!'
                        : daysUntil === 1
                        ? 'Tomorrow'
                        : `${formatBirthdayDisplay(member.dateOfBirth)} (${daysUntil}d)`}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Bottom Row: Upcoming Events + Activity Timeline */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Upcoming Events Card */}
        <section className="xl:col-span-7 bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl shadow-[0_1px_3px_rgba(23,43,24,0.03)] overflow-hidden flex flex-col">
          <div className="px-4 sm:px-6 py-4 border-b border-[#E2E8E2] dark:border-[#20372A] flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#FEBF29]" aria-hidden="true" />
                <h2 className="text-[15px] font-semibold text-[#172B18] dark:text-[#EFF6F1]">Upcoming Events</h2>
              </div>
              <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                Published and scheduled programmes across {scopeLabel}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('events')}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#ECF4EF] dark:bg-[#06602B]/30 hover:bg-[#DFECE4] dark:hover:bg-[#06602B]/45 text-xs font-semibold text-[#06602B] dark:text-[#5EE094] transition-colors cursor-pointer whitespace-nowrap"
            >
              View Calendar
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {upcomingEvents.length === 0 ? (
            <div className="flex-1 p-10 flex flex-col items-center justify-center text-center">
              <div className="h-10 w-10 rounded-full bg-[#ECF4EF] dark:bg-[#15241B] text-[#06602B] dark:text-[#FEBF29] flex items-center justify-center mb-3">
                <Calendar className="h-5 w-5" />
              </div>
              <p className="text-sm font-medium text-[#172B18] dark:text-[#EFF6F1]">No upcoming events scheduled</p>
              <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3] max-w-sm">
                Publish a church programme to display it here and send member invitations.
              </p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => onNavigate('events')}>
                Create Event
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8E2] dark:divide-[#20372A] flex-1">
              {upcomingEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => onNavigate('events')}
                  className="w-full px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-3 sm:gap-4 text-left hover:bg-[#F8FAF8] dark:hover:bg-[#15241B] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 sm:gap-3.5 min-w-0 flex-1">
                    <div className="h-11 w-11 rounded-xl bg-[#ECF4EF] dark:bg-[#15241B] border border-[#DCE6DE] dark:border-[#20372A] text-[#06602B] dark:text-[#FEBF29] flex flex-col items-center justify-center shrink-0">
                      <Calendar className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">{ev.title}</p>
                      <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3] truncate flex items-center gap-2">
                        <span className="tabular-nums">{formatDateOnly(ev.startDate)}</span>
                        {ev.venue && (
                          <span className="inline-flex items-center gap-1 truncate">
                            <MapPin className="h-3 w-3 shrink-0" />
                            {ev.venue}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <SoftStatusLabel
                    tone={
                      (ev.publicationStatus || ev.status) === 'published' ||
                      ev.status === 'upcoming'
                        ? 'green'
                        : ev.publicationStatus === 'scheduled'
                        ? 'gold'
                        : 'slate'
                    }
                  >
                    {ev.publicationStatus || ev.status}
                  </SoftStatusLabel>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Activity Timeline */}
        <section className="xl:col-span-5 bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl shadow-[0_1px_3px_rgba(23,43,24,0.03)] p-4 sm:p-6 flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4 sm:mb-5">
            <div>
              <h2 className="text-[15px] font-semibold text-[#172B18] dark:text-[#EFF6F1]">Activity Timeline</h2>
              <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                Recent verified updates from Cloud Firestore
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('audit')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#06602B] dark:text-[#5EE094] hover:underline whitespace-nowrap cursor-pointer"
            >
              View All
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {loadingAudit ? (
            <div className="space-y-3 py-2">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-12 rounded-xl bg-[#F5F7F5] dark:bg-[#15241B] animate-pulse" />
              ))}
            </div>
          ) : auditLogs.length === 0 ? (
            <div className="flex-1 min-h-[180px] flex flex-col items-center justify-center text-center border border-dashed border-[#DCE6DE] dark:border-[#274232] rounded-xl p-6">
              <History className="h-5 w-5 text-[#64748B] dark:text-[#9BB0A3] mb-2" />
              <p className="text-sm font-medium text-[#172B18] dark:text-[#EFF6F1]">No activity recorded yet</p>
              <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3]">
                Member updates, branch changes, and approvals appear here automatically.
              </p>
            </div>
          ) : (
            <ol className="relative flex-1 space-y-4 pl-5 before:content-[''] before:absolute before:left-[6px] before:top-2 before:bottom-2 before:w-px before:bg-[#E2E8E2] dark:before:bg-[#20372A]">
              {auditLogs.slice(0, 5).map((entry) => (
                <li key={entry.id} className="relative">
                  <span
                    aria-hidden="true"
                    className="absolute -left-5 top-1.5 h-3 w-3 rounded-full bg-white dark:bg-[#101C15] border-2 border-[#06602B] dark:border-[#FEBF29]"
                  />
                  <p className="text-sm text-[#172B18] dark:text-[#EFF6F1] leading-snug">{entry.summary}</p>
                  <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9BB0A3] tabular-nums">
                    {entry.actorName || entry.actorEmail} · {formatTimestamp(entry.createdAt)}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
