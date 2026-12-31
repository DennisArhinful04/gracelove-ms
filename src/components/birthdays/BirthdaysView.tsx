import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  Cake,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  buildBirthdayMonthGrid,
  canViewMemberBirthday,
  computeBirthdayTiming,
  DEFAULT_BIRTHDAY_SETTINGS,
  formatBirthdayDisplay,
  getAccraDateParts,
  normalizeReminderDays,
  type CalendarBirthdayEntry,
} from '../../lib/birthdayUtils';
import { ALL_BRANCHES_ID } from '../../lib/constants';
import { isHQAdmin } from '../../lib/rbac';
import { cn, formatTimestamp } from '../../lib/utils';
import {
  fetchBirthdayNotificationLogs,
  fetchBirthdaySettings,
  runBirthdayCheckNow,
  saveBirthdaySettings,
} from '../../services/birthdayNotificationService';
import type {
  BirthdayNotificationLog,
  BirthdaySettings,
  Branch,
  Department,
  DepartmentMembership,
  Member,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { SaasPageHeader, SoftStatusLabel } from '../ui/SaasPrimitives';
import { UserAvatar } from '../ui/UserAvatar';

type BirthdayTab = 'today' | 'next7' | 'next30' | 'recent' | 'calendar' | 'admin';

interface BirthdaysViewProps {
  profile: UserProfile;
  branches: Branch[];
  departments: Department[];
  memberships: DepartmentMembership[];
  members: Member[];
  users: UserProfile[];
  selectedBranchId: string;
  onOpenMemberProfile: (memberId: string) => void;
  onNotificationsGenerated?: () => Promise<void> | void;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface EnrichedBirthdayMember {
  member: Member;
  fullName: string;
  branchName: string;
  departmentIds: string[];
  departmentNames: string[];
  daysUntil: number;
  daysSinceLast: number;
  turningAge: number;
  nextBirthdayIso: string;
  month: number;
  day: number;
  isLeapDayBirthday: boolean;
}

function statusBadgeTone(status: string): 'green' | 'gold' | 'red' | 'slate' {
  if (status === 'accepted' || status === 'sent') return 'green';
  if (status === 'submitted' || status === 'in_app_only') return 'gold';
  if (status === 'failed' || status === 'bounced') return 'red';
  return 'slate';
}

function statusLabel(status: string): string {
  switch (status) {
    case 'in_app_only':
      return 'In-app only';
    case 'submitted':
      return 'Submitted to FCM';
    case 'accepted':
      return 'Accepted';
    case 'failed':
      return 'Failed';
    default:
      return status;
  }
}

export function BirthdaysView({
  profile,
  branches,
  departments,
  memberships,
  members,
  users,
  selectedBranchId,
  onOpenMemberProfile,
  onNotificationsGenerated,
}: BirthdaysViewProps) {
  const canManageBirthdayAutomation =
    isHQAdmin(profile) || profile.role === 'general_secretary';
  const canAccessView =
    canManageBirthdayAutomation ||
    profile.role === 'branch_pastor' ||
    profile.role === 'department_head';

  const [activeTab, setActiveTab] = useState<BirthdayTab>('today');
  const [branchFilter, setBranchFilter] = useState<string>(selectedBranchId || ALL_BRANCHES_ID);
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const accraNow = useMemo(() => getAccraDateParts(new Date()), []);
  const [calYear, setCalYear] = useState(accraNow.year);
  const [calMonth, setCalMonth] = useState(accraNow.month);

  const [settings, setSettings] = useState<BirthdaySettings>(DEFAULT_BIRTHDAY_SETTINGS);
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [draftDays, setDraftDays] = useState<number[]>([7, 3, 0]);
  const [newDayInput, setNewDayInput] = useState('');
  const [draftHour, setDraftHour] = useState(7);
  const [draftIncludeAge, setDraftIncludeAge] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [runningCheck, setRunningCheck] = useState(false);

  const [logs, setLogs] = useState<BirthdayNotificationLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  useEffect(() => {
    setBranchFilter(selectedBranchId || ALL_BRANCHES_ID);
  }, [selectedBranchId]);

  const loadSettingsAndLogs = useCallback(async () => {
    if (!canAccessView) return;
    setLoadingLogs(true);
    try {
      const [s, l] = await Promise.all([
        fetchBirthdaySettings(),
        fetchBirthdayNotificationLogs(branchFilter),
      ]);
      setSettings(s);
      setDraftEnabled(s.enabled);
      setDraftDays(s.reminderDaysBefore);
      setDraftHour(s.sendHourAccra);
      setDraftIncludeAge(s.includeAge);
      setLogs(l);
    } catch {
      // Quietly keep defaults
    } finally {
      setLoadingLogs(false);
    }
  }, [canAccessView, branchFilter]);

  useEffect(() => {
    void loadSettingsAndLogs();
  }, [loadSettingsAndLogs]);

  const branchNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of branches) map.set(b.branchId, b.name);
    return map;
  }, [branches]);

  const deptById = useMemo(() => {
    const map = new Map<string, Department>();
    for (const d of departments) map.set(d.id, d);
    return map;
  }, [departments]);

  const visibleBirthdayMembers = useMemo<EnrichedBirthdayMember[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const list: EnrichedBirthdayMember[] = [];

    for (const member of members) {
      if (member.status === 'archived') continue;
      if (!member.dateOfBirth) continue;
      if (!canViewMemberBirthday(profile, member, memberships)) continue;
      if (branchFilter !== ALL_BRANCHES_ID && member.branchId !== branchFilter) continue;

      const timing = computeBirthdayTiming(member.dateOfBirth);
      if (!timing) continue;

      const memberMemberships = memberships.filter(
        (dm) => dm.memberId === member.id && dm.branchId === member.branchId
      );
      const deptIds = memberMemberships.map((dm) => dm.departmentId);
      if (deptFilter !== 'all' && !deptIds.includes(deptFilter)) continue;

      const deptNames = deptIds.map((id) => deptById.get(id)?.name || '').filter(Boolean);
      const fullName = `${member.firstName} ${member.lastName}`.trim();
      const branchName = branchNameById.get(member.branchId) || member.branchId;

      if (q) {
        const hay = `${fullName} ${branchName} ${deptNames.join(' ')} ${formatBirthdayDisplay(member.dateOfBirth)}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      list.push({
        member,
        fullName,
        branchName,
        departmentIds: deptIds,
        departmentNames: deptNames,
        daysUntil: timing.daysUntil,
        daysSinceLast: timing.daysSinceLast,
        turningAge: timing.turningAge,
        nextBirthdayIso: timing.nextBirthdayIso,
        month: timing.dob.month,
        day: timing.dob.day,
        isLeapDayBirthday: timing.isLeapDayBirthday,
      });
    }

    return list.sort((a, b) => a.daysUntil - b.daysUntil || a.fullName.localeCompare(b.fullName));
  }, [members, profile, memberships, branchFilter, deptFilter, searchQuery, deptById, branchNameById]);

  const todayBirthdays = useMemo(
    () => visibleBirthdayMembers.filter((e) => e.daysUntil === 0),
    [visibleBirthdayMembers]
  );
  const next7Birthdays = useMemo(
    () => visibleBirthdayMembers.filter((e) => e.daysUntil >= 0 && e.daysUntil <= 7),
    [visibleBirthdayMembers]
  );
  const next30Birthdays = useMemo(
    () => visibleBirthdayMembers.filter((e) => e.daysUntil >= 0 && e.daysUntil <= 30),
    [visibleBirthdayMembers]
  );
  const recentBirthdays = useMemo(
    () =>
      visibleBirthdayMembers
        .filter((e) => e.daysSinceLast > 0 && e.daysSinceLast <= 30)
        .sort((a, b) => a.daysSinceLast - b.daysSinceLast),
    [visibleBirthdayMembers]
  );

  const calendarEntries = useMemo<CalendarBirthdayEntry[]>(
    () =>
      visibleBirthdayMembers.map((e) => ({
        memberId: e.member.id,
        fullName: e.fullName,
        photoURL: e.member.photoURL,
        day: e.day,
        month: e.month,
        branchId: e.member.branchId,
        branchName: e.branchName,
        departmentNames: e.departmentNames,
        daysUntil: e.daysUntil,
        isToday: e.daysUntil === 0,
      })),
    [visibleBirthdayMembers]
  );

  const monthCells = useMemo(
    () => buildBirthdayMonthGrid(calYear, calMonth, calendarEntries),
    [calYear, calMonth, calendarEntries]
  );

  const availableDepartments = useMemo(
    () =>
      departments.filter((d) =>
        branchFilter === ALL_BRANCHES_ID ? true : d.branchId === branchFilter
      ),
    [departments, branchFilter]
  );

  const activeList =
    activeTab === 'today'
      ? todayBirthdays
      : activeTab === 'next7'
      ? next7Birthdays
      : activeTab === 'next30'
      ? next30Birthdays
      : activeTab === 'recent'
      ? recentBirthdays
      : [];

  const handleAddDayOffset = () => {
    const num = Math.floor(Number(newDayInput));
    if (!Number.isFinite(num) || num < 0 || num > 30) {
      toast.error('Enter a whole number of days between 0 and 30.');
      return;
    }
    setDraftDays(normalizeReminderDays([...draftDays, num]));
    setNewDayInput('');
  };

  const handleRemoveDayOffset = (val: number) => {
    const next = draftDays.filter((d) => d !== val);
    if (next.length === 0) {
      toast.error('Keep at least one reminder offset.');
      return;
    }
    setDraftDays(next);
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const saved = await saveBirthdaySettings(profile, {
        enabled: draftEnabled,
        reminderDaysBefore: normalizeReminderDays(draftDays),
        sendHourAccra: draftHour,
        includeAge: draftIncludeAge,
      });
      setSettings(saved);
      toast.success('Birthday notification schedule saved.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save birthday settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRunCheckNow = async () => {
    setRunningCheck(true);
    try {
      const result = await runBirthdayCheckNow({
        actor: profile,
        members,
        branches,
        departments,
        memberships,
        users,
      });
      if (result.created > 0) {
        toast.success(
          result.fcmConfigured
            ? `Generated ${result.created} birthday alert(s) and submitted push notifications.`
            : `Generated ${result.created} in-app birthday alert(s). Push delivery awaits FCM server configuration.`
        );
      } else if (result.skippedDuplicate > 0) {
        toast.info(`All ${result.skippedDuplicate} due birthday alert(s) were already sent today (no duplicates created).`);
      } else {
        toast.info('No member birthdays matched today’s configured reminder schedule.');
      }
      await Promise.all([
        loadSettingsAndLogs(),
        onNotificationsGenerated ? onNotificationsGenerated() : Promise.resolve(),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Birthday check could not run.');
    } finally {
      setRunningCheck(false);
    }
  };

  const goPrevMonth = () => {
    if (calMonth === 1) {
      setCalMonth(12);
      setCalYear((y) => y - 1);
    } else {
      setCalMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (calMonth === 12) {
      setCalMonth(1);
      setCalYear((y) => y + 1);
    } else {
      setCalMonth((m) => m + 1);
    }
  };

  if (!canAccessView) {
    return (
      <div className="space-y-6">
        <SaasPageHeader
          breadcrumbs={[{ label: 'Dashboard' }, { label: 'Birthdays & Celebrations' }]}
          title="Birthdays & Celebrations"
          description="Pastoral birthday calendar and automated leader reminders."
        />
        <div className="bg-white border border-[#E2E8E2] rounded-2xl p-10 text-center space-y-3">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-[#FFF8E3] text-[#8A6100] flex items-center justify-center">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-[#172B18]">Restricted Access</h2>
          <p className="text-sm text-[#64748B] max-w-md mx-auto">
            Member birthday directories and reminders are restricted to the General Secretary, HQ Administrators, Branch Pastors, and assigned Departmental Heads.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SaasPageHeader
        breadcrumbs={[{ label: 'Dashboard' }, { label: 'Birthdays & Celebrations' }]}
        title="Birthdays & Celebrations"
        description="Celebrate members on time across branches and departments with automated reminders for the General Secretary and Departmental Heads."
        actions={
          canManageBirthdayAutomation ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setActiveTab('admin')}
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>Schedule</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={runningCheck}
                onClick={() => void handleRunCheckNow()}
              >
                <Play className="h-3.5 w-3.5" />
                <span>Run Check Now</span>
              </Button>
            </>
          ) : undefined
        }
      />

      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setActiveTab('today')}
          className={cn(
            'text-left rounded-2xl border p-4 sm:p-5 transition-all cursor-pointer',
            activeTab === 'today'
              ? 'bg-[#06602B] text-white border-[#06602B] shadow-md'
              : 'bg-white border-[#E2E8E2] hover:border-[#06602B]/35'
          )}
        >
          <div className="flex items-center justify-between">
            <span className={cn('text-xs font-medium', activeTab === 'today' ? 'text-white/80' : 'text-[#64748B]')}>
              Today
            </span>
            <Cake className={cn('h-4 w-4', activeTab === 'today' ? 'text-[#FEBF29]' : 'text-[#06602B]')} />
          </div>
          <p className="mt-2 text-3xl font-bold tabular-nums">{todayBirthdays.length}</p>
          <p className={cn('mt-1 text-[11px]', activeTab === 'today' ? 'text-[#FEBF29]' : 'text-[#64748B]')}>
            {todayBirthdays.length === 0 ? 'No birthdays today' : 'Send warm wishes'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('next7')}
          className={cn(
            'text-left rounded-2xl border p-4 sm:p-5 transition-all cursor-pointer',
            activeTab === 'next7'
              ? 'bg-[#06602B] text-white border-[#06602B] shadow-md'
              : 'bg-white border-[#E2E8E2] hover:border-[#06602B]/35'
          )}
        >
          <div className="flex items-center justify-between">
            <span className={cn('text-xs font-medium', activeTab === 'next7' ? 'text-white/80' : 'text-[#64748B]')}>
              Next 7 Days
            </span>
            <BellRing className={cn('h-4 w-4', activeTab === 'next7' ? 'text-[#FEBF29]' : 'text-[#8A6100]')} />
          </div>
          <p className="mt-2 text-3xl font-bold tabular-nums">{next7Birthdays.length}</p>
          <p className={cn('mt-1 text-[11px]', activeTab === 'next7' ? 'text-white/80' : 'text-[#64748B]')}>
            Upcoming week
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('next30')}
          className={cn(
            'text-left rounded-2xl border p-4 sm:p-5 transition-all cursor-pointer',
            activeTab === 'next30'
              ? 'bg-[#06602B] text-white border-[#06602B] shadow-md'
              : 'bg-white border-[#E2E8E2] hover:border-[#06602B]/35'
          )}
        >
          <div className="flex items-center justify-between">
            <span className={cn('text-xs font-medium', activeTab === 'next30' ? 'text-white/80' : 'text-[#64748B]')}>
              Next 30 Days
            </span>
            <Sparkles className={cn('h-4 w-4', activeTab === 'next30' ? 'text-[#FEBF29]' : 'text-[#06602B]')} />
          </div>
          <p className="mt-2 text-3xl font-bold tabular-nums">{next30Birthdays.length}</p>
          <p className={cn('mt-1 text-[11px]', activeTab === 'next30' ? 'text-white/80' : 'text-[#64748B]')}>
            Plan celebrations ahead
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('recent')}
          className={cn(
            'text-left rounded-2xl border p-4 sm:p-5 transition-all cursor-pointer',
            activeTab === 'recent'
              ? 'bg-[#06602B] text-white border-[#06602B] shadow-md'
              : 'bg-white border-[#E2E8E2] hover:border-[#06602B]/35'
          )}
        >
          <div className="flex items-center justify-between">
            <span className={cn('text-xs font-medium', activeTab === 'recent' ? 'text-white/80' : 'text-[#64748B]')}>
              Recently Celebrated
            </span>
            <Clock className={cn('h-4 w-4', activeTab === 'recent' ? 'text-[#FEBF29]' : 'text-[#64748B]')} />
          </div>
          <p className="mt-2 text-3xl font-bold tabular-nums">{recentBirthdays.length}</p>
          <p className={cn('mt-1 text-[11px]', activeTab === 'recent' ? 'text-white/80' : 'text-[#64748B]')}>
            Past 30 days
          </p>
        </button>
      </div>

      {/* Tabs + Filters Bar */}
      <div className="bg-white border border-[#E2E8E2] rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'today', label: 'Today' },
                { id: 'next7', label: 'Next 7 Days' },
                { id: 'next30', label: 'Next 30 Days' },
                { id: 'recent', label: 'Recent' },
                { id: 'calendar', label: 'Calendar' },
                ...(canManageBirthdayAutomation
                  ? [{ id: 'admin', label: 'Schedule & Logs' }]
                  : []),
              ] as Array<{ id: BirthdayTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'h-9 px-3.5 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                  activeTab === tab.id
                    ? 'bg-[#06602B] text-white'
                    : 'bg-[#F5F7F5] text-[#475569] hover:bg-[#ECF4EF] hover:text-[#06602B]'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab !== 'admin' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none h-3.5 w-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search member…"
                  className="h-9 pl-8 pr-3 rounded-full border border-[#E2E8E2] bg-[#FBFCFB] text-xs text-[#172B18] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 w-44"
                />
              </div>

              {branches.length > 1 && (
                <select
                  value={branchFilter}
                  onChange={(e) => setBranchFilter(e.target.value)}
                  aria-label="Filter by branch"
                  className="h-9 px-3 rounded-full border border-[#E2E8E2] bg-[#FBFCFB] text-xs font-medium text-[#172B18]"
                >
                  <option value={ALL_BRANCHES_ID}>All Branches</option>
                  {branches.map((b) => (
                    <option key={b.branchId} value={b.branchId}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                aria-label="Filter by department"
                className="h-9 px-3 rounded-full border border-[#E2E8E2] bg-[#FBFCFB] text-xs font-medium text-[#172B18] max-w-[180px]"
              >
                <option value="all">All Departments</option>
                {availableDepartments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* List Views */}
        {activeTab !== 'calendar' && activeTab !== 'admin' && (
          <div className="pt-1">
            {activeList.length === 0 ? (
              <div className="py-14 text-center space-y-2 border border-dashed border-[#E2E8E2] rounded-xl bg-[#FBFCFB]">
                <Cake className="h-8 w-8 mx-auto text-[#94A3B8]" />
                <p className="text-sm font-semibold text-[#172B18]">
                  No birthdays in this window
                </p>
                <p className="text-xs text-[#64748B] max-w-sm mx-auto">
                  Ensure member profiles have a Date of Birth recorded so they appear here and trigger leader reminders.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {activeList.map((item) => {
                  const isToday = item.daysUntil === 0;
                  return (
                    <article
                      key={item.member.id}
                      className={cn(
                        'rounded-2xl border p-4 flex flex-col gap-3 transition-shadow hover:shadow-sm',
                        isToday
                          ? 'bg-[#FFFDF5] border-[#FEBF29]'
                          : 'bg-[#FBFCFB] border-[#E2E8E2]'
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <UserAvatar
                          src={item.member.photoURL}
                          name={item.fullName}
                          seed={item.member.id}
                          size="lg"
                          ring={isToday ? 'gold' : 'green'}
                        />
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-semibold text-[#172B18] truncate">
                            {item.fullName}
                          </h3>
                          <p className="text-xs font-medium text-[#06602B] mt-0.5">
                            {formatBirthdayDisplay(item.member.dateOfBirth, false)}
                            {item.isLeapDayBirthday && (
                              <span className="text-[#8A6100]"> · Feb 28 in non-leap yrs</span>
                            )}
                          </p>
                          {settings.includeAge && item.turningAge > 0 && (
                            <p className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
                              Turning {item.turningAge}
                            </p>
                          )}
                          <p className="text-[11px] text-[#64748B] truncate mt-1">
                            {item.branchName}
                            {item.departmentNames.length > 0
                              ? ` · ${item.departmentNames.join(', ')}`
                              : ' · General Congregation'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2E8E2]/80">
                        <SoftStatusLabel
                          tone={
                            isToday
                              ? 'gold'
                              : activeTab === 'recent'
                              ? 'slate'
                              : 'green'
                          }
                        >
                          {isToday
                            ? 'Today!'
                            : activeTab === 'recent'
                            ? `${item.daysSinceLast}d ago`
                            : item.daysUntil === 1
                            ? 'Tomorrow'
                            : `In ${item.daysUntil} days`}
                        </SoftStatusLabel>

                        <button
                          type="button"
                          onClick={() => onOpenMemberProfile(item.member.id)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#06602B] hover:underline cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>View Profile</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Calendar Grid View */}
        {activeTab === 'calendar' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarIcon className="h-4 w-4 text-[#06602B]" />
                <h2 className="text-base font-semibold text-[#172B18]">
                  {MONTH_NAMES[calMonth - 1]} {calYear}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setCalYear(accraNow.year);
                    setCalMonth(accraNow.month);
                  }}
                >
                  Today
                </Button>
                <button
                  type="button"
                  onClick={goPrevMonth}
                  aria-label="Previous month"
                  className="h-9 w-9 rounded-full border border-[#E2E8E2] bg-white text-[#475569] hover:text-[#06602B] flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={goNextMonth}
                  aria-label="Next month"
                  className="h-9 w-9 rounded-full border border-[#E2E8E2] bg-white text-[#475569] hover:text-[#06602B] flex items-center justify-center cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <div className="min-w-[640px]">
                <div className="grid grid-cols-7 gap-1 mb-1">
                  {WEEKDAYS.map((day) => (
                    <div
                      key={day}
                      className="text-center text-[11px] font-semibold text-[#64748B] py-1.5"
                    >
                      {day}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {monthCells.map((cell, idx) => (
                    <div
                      key={cell.day ? `d-${cell.day}` : `pad-${idx}`}
                      className={cn(
                        'min-h-[92px] rounded-xl border p-2 flex flex-col gap-1',
                        cell.day === null
                          ? 'border-transparent bg-transparent'
                          : cell.isToday
                          ? 'border-[#FEBF29] bg-[#FFFDF5]'
                          : 'border-[#E2E8E2] bg-[#FBFCFB]'
                      )}
                    >
                      {cell.day !== null && (
                        <>
                          <span
                            className={cn(
                              'inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums',
                              cell.isToday
                                ? 'bg-[#06602B] text-[#FEBF29]'
                                : 'text-[#475569]'
                            )}
                          >
                            {cell.day}
                          </span>
                          <div className="space-y-1">
                            {cell.entries.slice(0, 3).map((entry) => (
                              <button
                                key={entry.memberId}
                                type="button"
                                onClick={() => onOpenMemberProfile(entry.memberId)}
                                className="w-full flex items-center gap-1.5 px-1.5 py-1 rounded-lg bg-white border border-[#E2E8E2] hover:border-[#06602B] text-left transition-colors cursor-pointer"
                              >
                                <UserAvatar
                                  src={entry.photoURL}
                                  name={entry.fullName}
                                  seed={entry.memberId}
                                  size="xs"
                                />
                                <span className="text-[10px] font-semibold text-[#172B18] truncate">
                                  {entry.fullName}
                                </span>
                              </button>
                            ))}
                            {cell.entries.length > 3 && (
                              <p className="text-[10px] font-medium text-[#06602B] px-1">
                                +{cell.entries.length - 3} more
                              </p>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Admin Schedule & Delivery Logs */}
        {activeTab === 'admin' && canManageBirthdayAutomation && (
          <div className="space-y-6 pt-1">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Schedule Config Card */}
              <div className="rounded-2xl border border-[#E2E8E2] bg-[#FBFCFB] p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#172B18]">
                      Automated Reminder Schedule
                    </h3>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Runs in Africa/Accra (GMT+0) time and notifies the General Secretary plus each member’s Departmental Head(s).
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#172B18] shrink-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftEnabled}
                      onChange={(e) => setDraftEnabled(e.target.checked)}
                      className="h-4 w-4 accent-[#06602B] cursor-pointer"
                    />
                    <span>{draftEnabled ? 'Enabled' : 'Paused'}</span>
                  </label>
                </div>

                {/* Day Offsets */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#172B18]">
                    Reminder Intervals (days before birthday)
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {draftDays.map((d) => (
                      <span
                        key={d}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#ECF4EF] text-[#06602B] text-xs font-semibold border border-[#C9E2D2]"
                      >
                        <span>{d === 0 ? 'Day of birthday' : `${d} day${d === 1 ? '' : 's'} before`}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveDayOffset(d)}
                          aria-label={`Remove ${d} day reminder`}
                          className="text-[#06602B]/70 hover:text-[#B91C1C] cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={newDayInput}
                      onChange={(e) => setNewDayInput(e.target.value)}
                      placeholder="0–30 days"
                      className="h-9 px-3 rounded-lg border border-[#E2E8E2] bg-white text-xs text-[#172B18] w-28"
                    />
                    <Button variant="outline" size="sm" onClick={handleAddDayOffset}>
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Interval</span>
                    </Button>
                  </div>
                </div>

                {/* Send Hour & Privacy */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label
                      htmlFor="bday-send-hour"
                      className="block text-xs font-semibold text-[#172B18] mb-1"
                    >
                      Daily Dispatch Hour (GMT)
                    </label>
                    <select
                      id="bday-send-hour"
                      value={draftHour}
                      onChange={(e) => setDraftHour(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8E2] bg-white text-xs font-medium text-[#172B18]"
                    >
                      {Array.from({ length: 24 }, (_, hr) => (
                        <option key={hr} value={hr}>
                          {String(hr).padStart(2, '0')}:00 GMT (Africa/Accra)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-end">
                    <label className="flex items-start gap-2.5 text-xs text-[#172B18] cursor-pointer pb-1">
                      <input
                        type="checkbox"
                        checked={draftIncludeAge}
                        onChange={(e) => setDraftIncludeAge(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#06602B] cursor-pointer"
                      />
                      <span>
                        <span className="font-semibold block">Include member age</span>
                        <span className="text-[11px] text-[#64748B]">
                          Off by default for member privacy
                        </span>
                      </span>
                    </label>
                  </div>
                </div>

                <div className="pt-2 flex flex-wrap items-center gap-2.5">
                  <Button
                    variant="primary"
                    size="sm"
                    loading={savingSettings}
                    onClick={() => void handleSaveSettings()}
                  >
                    Save Schedule
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    loading={runningCheck}
                    onClick={() => void handleRunCheckNow()}
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Run Check Now</span>
                  </Button>
                </div>
              </div>

              {/* Dynamic Routing Explainer */}
              <div className="rounded-2xl border border-[#E2E8E2] bg-white p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#172B18]">
                  Dynamic Recipient Routing & Delivery
                </h3>
                <ul className="space-y-2 text-xs text-[#475569] leading-relaxed">
                  <li>
                    <strong className="text-[#172B18]">General Secretary:</strong> Receives reminders for all active members in their authorized branch scope.
                  </li>
                  <li>
                    <strong className="text-[#172B18]">Departmental Heads:</strong> Receive reminders strictly for members assigned to their department(s) in the same branch.
                  </li>
                  <li>
                    <strong className="text-[#172B18]">Deduplication:</strong> Leaders heading multiple departments of the same member receive one single alert per milestone.
                  </li>
                  <li>
                    <strong className="text-[#172B18]">Leap Years & Year Rollover:</strong> Feb 29 birthdays are observed on Feb 28 in non-leap years; early January reminders fire cleanly in late December.
                  </li>
                  <li>
                    <strong className="text-[#172B18]">Delivery Honesty:</strong> In-app alerts are marked <span className="font-semibold">In-app only</span> until Firebase Cloud Messaging server credentials are configured for background device push.
                  </li>
                </ul>
              </div>
            </div>

            {/* Delivery Ledger */}
            <div className="rounded-2xl border border-[#E2E8E2] bg-white overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E2E8E2] bg-[#F8FAF8] flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#172B18]">
                    Birthday Notification Ledger
                  </h3>
                  <p className="text-[11px] text-[#64748B]">
                    Idempotent record of generated birthday alerts and delivery status.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  loading={loadingLogs}
                  onClick={() => void loadSettingsAndLogs()}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Refresh</span>
                </Button>
              </div>

              {logs.length === 0 ? (
                <div className="px-5 py-10 text-center text-xs text-[#64748B]">
                  No birthday notifications have been generated yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#FBFCFB] text-[#64748B] border-b border-[#E2E8E2]">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">Member</th>
                        <th className="py-2.5 px-4 font-semibold">Recipient</th>
                        <th className="py-2.5 px-4 font-semibold">Milestone</th>
                        <th className="py-2.5 px-4 font-semibold">Channel</th>
                        <th className="py-2.5 px-4 font-semibold">Status</th>
                        <th className="py-2.5 px-4 font-semibold">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8E2]">
                      {logs.slice(0, 60).map((log) => (
                        <tr key={log.id || log.idempotencyKey} className="hover:bg-[#FBFCFB]">
                          <td className="py-2.5 px-4 font-semibold text-[#172B18] whitespace-nowrap">
                            {log.memberName}
                            <div className="text-[11px] font-normal text-[#64748B]">
                              {log.departmentNames?.length ? log.departmentNames.join(', ') : 'General Congregation'}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span className="font-medium text-[#172B18]">{log.recipientName}</span>
                            <div className="text-[11px] text-[#64748B] capitalize">
                              {log.recipientRole.replace('_', ' ')}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap text-[#475569]">
                            {log.notificationType === 'birthday_today'
                              ? 'Day of birthday'
                              : log.notificationType.replace('upcoming_', '') + ' before'}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap uppercase text-[11px] text-[#64748B]">
                            {log.channel.replace('_', ' ')}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <SoftStatusLabel tone={statusBadgeTone(log.deliveryStatus)}>
                              {statusLabel(log.deliveryStatus)}
                            </SoftStatusLabel>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap text-[#64748B] tabular-nums">
                            {formatTimestamp(log.sentAt || log.scheduledDate)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
