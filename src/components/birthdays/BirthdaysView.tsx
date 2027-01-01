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
  Mail,
  Play,
  Plus,
  Search,
  Send,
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
import { cn } from '../../lib/utils';
import {
  fetchBirthdaySettings,
  fetchNotificationPublicConfig,
  runBirthdayCheckNow,
  saveBirthdaySettings,
  sendTestBirthdayEmail,
} from '../../services/birthdayNotificationService';
import type {
  BirthdaySettings,
  Branch,
  Department,
  DepartmentMembership,
  Member,
  UserProfile,
} from '../../types/chms';
import { Button } from '../ui/Button';
import { SaasPageHeader, SoftStatusLabel } from '../ui/SaasPrimitives';
import { TechnicalDetailsAccordion } from '../ui/TechnicalDetailsAccordion';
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
  const [draftHour, setDraftHour] = useState(6);
  const [draftIncludeAge, setDraftIncludeAge] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [runningCheck, setRunningCheck] = useState(false);

  const canSendTestEmail =
    profile.role === 'super_admin' || profile.role === 'head_pastor';
  const [brevoConfigured, setBrevoConfigured] = useState(false);
  const [savingEmailToggle, setSavingEmailToggle] = useState(false);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);

  useEffect(() => {
    setBranchFilter(selectedBranchId || ALL_BRANCHES_ID);
  }, [selectedBranchId]);

  const loadSettings = useCallback(async () => {
    if (!canAccessView) return;
    try {
      const [s, cfg] = await Promise.all([
        fetchBirthdaySettings(),
        fetchNotificationPublicConfig(),
      ]);
      setSettings(s);
      setDraftEnabled(s.enabled);
      setDraftDays(s.reminderDaysBefore);
      setDraftHour(s.sendHourAccra);
      setDraftIncludeAge(s.includeAge);
      setBrevoConfigured(Boolean(cfg.brevoConfigured));
    } catch {
      // Quietly keep defaults
    }
  }, [canAccessView]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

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
      if (result.created > 0 || result.emailsSent > 0) {
        const parts: string[] = [];
        if (result.created > 0) parts.push(`${result.created} birthday alert(s)`);
        if (result.emailsSent > 0) parts.push(`${result.emailsSent} birthday email(s) sent`);
        toast.success(`Completed: ${parts.join(', ')}.`);
      } else if (result.skippedDuplicate > 0) {
        toast.info('Due birthday alerts and emails were already sent today.');
      } else {
        toast.info('No member birthdays matched today’s configured schedule.');
      }
      await Promise.all([
        loadSettings(),
        onNotificationsGenerated ? onNotificationsGenerated() : Promise.resolve(),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Birthday check could not run.');
    } finally {
      setRunningCheck(false);
    }
  };

  const handleToggleBirthdayEmails = async (enabled: boolean) => {
    setSavingEmailToggle(true);
    const prev = draftEnabled;
    setDraftEnabled(enabled);
    try {
      const saved = await saveBirthdaySettings(profile, {
        enabled,
        reminderDaysBefore: draftDays,
        sendHourAccra: draftHour,
        includeAge: draftIncludeAge,
      });
      setSettings(saved);
      toast.success(
        enabled
          ? 'Automatic birthday emails enabled (6:00 AM Africa/Accra).'
          : 'Automatic birthday emails paused.'
      );
    } catch (err) {
      setDraftEnabled(prev);
      toast.error(err instanceof Error ? err.message : 'Failed to update birthday email setting.');
    } finally {
      setSavingEmailToggle(false);
    }
  };

  const handleSendTestEmail = async () => {
    setSendingTestEmail(true);
    try {
      const res = await sendTestBirthdayEmail();
      if (res.ok) {
        toast.success(res.message || 'Test email sent to your inbox.');
      } else {
        toast.error(res.message || 'Could not send test email.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send test email.');
    } finally {
      setSendingTestEmail(false);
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
        <div className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-10 text-center space-y-3">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-[#FFF8E3] dark:bg-[#261E0A] text-[#8A6100] dark:text-[#FEBF29] flex items-center justify-center">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">Restricted Access</h2>
          <p className="text-sm text-[#64748B] dark:text-[#9BB0A3] max-w-md mx-auto">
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
              : 'bg-white dark:bg-[#101C15] text-[#172B18] dark:text-[#EFF6F1] border-[#E2E8E2] dark:border-[#20372A] hover:border-[#06602B]/35 dark:hover:border-[#5EE094]/40'
          )}
        >
          <div className="flex items-center justify-between">
            <span className={cn('text-xs font-medium', activeTab === 'today' ? 'text-white/80' : 'text-[#64748B] dark:text-[#9BB0A3]')}>
              Today
            </span>
            <Cake className={cn('h-4 w-4', activeTab === 'today' ? 'text-[#FEBF29]' : 'text-[#06602B] dark:text-[#5EE094]')} />
          </div>
          <p className="mt-2 text-3xl font-bold tabular-nums">{todayBirthdays.length}</p>
          <p className={cn('mt-1 text-[11px]', activeTab === 'today' ? 'text-[#FEBF29]' : 'text-[#64748B] dark:text-[#9BB0A3]')}>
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
              : 'bg-white dark:bg-[#101C15] text-[#172B18] dark:text-[#EFF6F1] border-[#E2E8E2] dark:border-[#20372A] hover:border-[#06602B]/35 dark:hover:border-[#5EE094]/40'
          )}
        >
          <div className="flex items-center justify-between">
            <span className={cn('text-xs font-medium', activeTab === 'next7' ? 'text-white/80' : 'text-[#64748B] dark:text-[#9BB0A3]')}>
              Next 7 Days
            </span>
            <BellRing className={cn('h-4 w-4', activeTab === 'next7' ? 'text-[#FEBF29]' : 'text-[#8A6100] dark:text-[#FEBF29]')} />
          </div>
          <p className="mt-2 text-3xl font-bold tabular-nums">{next7Birthdays.length}</p>
          <p className={cn('mt-1 text-[11px]', activeTab === 'next7' ? 'text-white/80' : 'text-[#64748B] dark:text-[#9BB0A3]')}>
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
              : 'bg-white dark:bg-[#101C15] text-[#172B18] dark:text-[#EFF6F1] border-[#E2E8E2] dark:border-[#20372A] hover:border-[#06602B]/35 dark:hover:border-[#5EE094]/40'
          )}
        >
          <div className="flex items-center justify-between">
            <span className={cn('text-xs font-medium', activeTab === 'next30' ? 'text-white/80' : 'text-[#64748B] dark:text-[#9BB0A3]')}>
              Next 30 Days
            </span>
            <Sparkles className={cn('h-4 w-4', activeTab === 'next30' ? 'text-[#FEBF29]' : 'text-[#06602B] dark:text-[#5EE094]')} />
          </div>
          <p className="mt-2 text-3xl font-bold tabular-nums">{next30Birthdays.length}</p>
          <p className={cn('mt-1 text-[11px]', activeTab === 'next30' ? 'text-white/80' : 'text-[#64748B] dark:text-[#9BB0A3]')}>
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
              : 'bg-white dark:bg-[#101C15] text-[#172B18] dark:text-[#EFF6F1] border-[#E2E8E2] dark:border-[#20372A] hover:border-[#06602B]/35 dark:hover:border-[#5EE094]/40'
          )}
        >
          <div className="flex items-center justify-between">
            <span className={cn('text-xs font-medium', activeTab === 'recent' ? 'text-white/80' : 'text-[#64748B] dark:text-[#9BB0A3]')}>
              Recently Celebrated
            </span>
            <Clock className={cn('h-4 w-4', activeTab === 'recent' ? 'text-[#FEBF29]' : 'text-[#64748B] dark:text-[#9BB0A3]')} />
          </div>
          <p className="mt-2 text-3xl font-bold tabular-nums">{recentBirthdays.length}</p>
          <p className={cn('mt-1 text-[11px]', activeTab === 'recent' ? 'text-white/80' : 'text-[#64748B] dark:text-[#9BB0A3]')}>
            Past 30 days
          </p>
        </button>
      </div>

      {/* Tabs + Filters Bar */}
      <div className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-4 space-y-4">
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
                  ? [{ id: 'admin', label: 'Schedule' }]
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
                    : 'bg-[#F5F7F5] dark:bg-[#15241B] text-[#475569] dark:text-[#9BB0A3] hover:bg-[#ECF4EF] dark:hover:bg-[#1E3829] hover:text-[#06602B] dark:hover:text-[#5EE094]'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab !== 'admin' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none h-3.5 w-3.5 text-[#94A3B8] dark:text-[#7D9587] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search member…"
                  className="h-9 pl-8 pr-3 rounded-full border border-[#E2E8E2] dark:border-[#264232] bg-[#FBFCFB] dark:bg-[#15241B] text-xs text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#64748B] dark:placeholder:text-[#7D9587] focus:outline-none focus:ring-2 focus:ring-[#06602B]/25 w-44"
                />
              </div>

              {branches.length > 1 && (
                <select
                  value={branchFilter}
                  onChange={(e) => setBranchFilter(e.target.value)}
                  aria-label="Filter by branch"
                  className="h-9 px-3 rounded-full border border-[#E2E8E2] dark:border-[#264232] bg-[#FBFCFB] dark:bg-[#15241B] text-xs font-medium text-[#172B18] dark:text-[#EFF6F1]"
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
                className="h-9 px-3 rounded-full border border-[#E2E8E2] dark:border-[#264232] bg-[#FBFCFB] dark:bg-[#15241B] text-xs font-medium text-[#172B18] dark:text-[#EFF6F1] max-w-[180px]"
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
              <div className="py-14 text-center space-y-2 border border-dashed border-[#E2E8E2] dark:border-[#20372A] rounded-xl bg-[#FBFCFB] dark:bg-[#15241B]">
                <Cake className="h-8 w-8 mx-auto text-[#94A3B8] dark:text-[#7D9587]" />
                <p className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  No birthdays in this window
                </p>
                <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] max-w-sm mx-auto">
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
                          ? 'bg-[#FFFDF5] border-[#FEBF29] dark:bg-[#231D0E] dark:border-[#78590B]'
                          : 'bg-[#FBFCFB] border-[#E2E8E2] dark:bg-[#15241B] dark:border-[#20372A]'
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
                          <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">
                            {item.fullName}
                          </h3>
                          <p className="text-xs font-medium text-[#06602B] dark:text-[#5EE094] mt-0.5">
                            {formatBirthdayDisplay(item.member.dateOfBirth, false)}
                            {item.isLeapDayBirthday && (
                              <span className="text-[#8A6100] dark:text-[#FEBF29]"> · Feb 28 in non-leap yrs</span>
                            )}
                          </p>
                          {settings.includeAge && item.turningAge > 0 && (
                            <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] mt-0.5 tabular-nums">
                              Turning {item.turningAge}
                            </p>
                          )}
                          <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3] truncate mt-1">
                            {item.branchName}
                            {item.departmentNames.length > 0
                              ? ` · ${item.departmentNames.join(', ')}`
                              : ' · General Congregation'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2E8E2]/80 dark:border-[#20372A]">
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
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#06602B] dark:text-[#5EE094] hover:underline cursor-pointer"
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
                <CalendarIcon className="h-4 w-4 text-[#06602B] dark:text-[#5EE094]" />
                <h2 className="text-base font-semibold text-[#172B18] dark:text-[#EFF6F1]">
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
                  className="h-9 w-9 rounded-full border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-[#475569] dark:text-[#9BB0A3] hover:text-[#06602B] dark:hover:text-[#5EE094] flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={goNextMonth}
                  aria-label="Next month"
                  className="h-9 w-9 rounded-full border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-[#475569] dark:text-[#9BB0A3] hover:text-[#06602B] dark:hover:text-[#5EE094] flex items-center justify-center cursor-pointer"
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
                      className="text-center text-[11px] font-semibold text-[#64748B] dark:text-[#9BB0A3] py-1.5"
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
                          ? 'border-[#FEBF29] bg-[#FFFDF5] dark:border-[#78590B] dark:bg-[#231D0E]'
                          : 'border-[#E2E8E2] bg-[#FBFCFB] dark:border-[#20372A] dark:bg-[#15241B]'
                      )}
                    >
                      {cell.day !== null && (
                        <>
                          <span
                            className={cn(
                              'inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums',
                              cell.isToday
                                ? 'bg-[#06602B] text-[#FEBF29]'
                                : 'text-[#475569] dark:text-[#9BB0A3]'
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
                                className="w-full flex items-center gap-1.5 px-1.5 py-1 rounded-lg bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#264232] hover:border-[#06602B] dark:hover:border-[#5EE094] text-left transition-colors cursor-pointer"
                              >
                                <UserAvatar
                                  src={entry.photoURL}
                                  name={entry.fullName}
                                  seed={entry.memberId}
                                  size="xs"
                                />
                                <span className="text-[10px] font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate">
                                  {entry.fullName}
                                </span>
                              </button>
                            ))}
                            {cell.entries.length > 3 && (
                              <p className="text-[10px] font-medium text-[#06602B] dark:text-[#5EE094] px-1">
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
              <div className="rounded-2xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                      Automated Reminder Schedule
                    </h3>
                    <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-0.5">
                      Runs in Africa/Accra (GMT+0) time and notifies the General Secretary plus each member’s Departmental Head(s).
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] shrink-0 cursor-pointer">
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
                  <p className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                    Reminder Intervals (days before birthday)
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {draftDays.map((d) => (
                      <span
                        key={d}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#ECF4EF] dark:bg-[#172B1F] text-[#06602B] dark:text-[#5EE094] text-xs font-semibold border border-[#C9E2D2] dark:border-[#264232]"
                      >
                        <span>{d === 0 ? 'Day of birthday' : `${d} day${d === 1 ? '' : 's'} before`}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveDayOffset(d)}
                          aria-label={`Remove ${d} day reminder`}
                          className="text-[#06602B]/70 dark:text-[#5EE094]/80 hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] cursor-pointer"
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
                      className="h-9 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-xs text-[#172B18] dark:text-[#EFF6F1] w-28"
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
                      className="block text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] mb-1"
                    >
                      Daily Dispatch Hour (GMT)
                    </label>
                    <select
                      id="bday-send-hour"
                      value={draftHour}
                      onChange={(e) => setDraftHour(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg border border-[#E2E8E2] dark:border-[#264232] bg-white dark:bg-[#101C15] text-xs font-medium text-[#172B18] dark:text-[#EFF6F1]"
                    >
                      {Array.from({ length: 24 }, (_, hr) => (
                        <option key={hr} value={hr}>
                          {String(hr).padStart(2, '0')}:00 GMT (Africa/Accra)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-end">
                    <label className="flex items-start gap-2.5 text-xs text-[#172B18] dark:text-[#EFF6F1] cursor-pointer pb-1">
                      <input
                        type="checkbox"
                        checked={draftIncludeAge}
                        onChange={(e) => setDraftIncludeAge(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#06602B] cursor-pointer"
                      />
                      <span>
                        <span className="font-semibold block">Include member age</span>
                        <span className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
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

              {/* Automated Birthday Emails (Brevo) Card */}
              <div className="rounded-2xl border border-[#E2E8E2] dark:border-[#20372A] bg-white dark:bg-[#101C15] p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Mail className="h-5 w-5 text-[#06602B] dark:text-[#5EE094] shrink-0 mt-0.5" />
                    <div>
                      <h3 className="text-sm font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                        Automated Birthday Emails
                      </h3>
                      <p className="text-xs text-[#64748B] dark:text-[#9BB0A3] mt-0.5">
                        Sends a branded GraceLove Chapel birthday greeting every day at 6:00 AM Africa/Accra to celebrating members with an email on file.
                      </p>
                    </div>
                  </div>
                  <SoftStatusLabel tone={brevoConfigured ? 'green' : 'slate'}>
                    {brevoConfigured ? 'Connected' : 'Not Configured'}
                  </SoftStatusLabel>
                </div>

                <div className="rounded-xl border border-[#E2E8E2] dark:border-[#20372A] bg-[#FBFCFB] dark:bg-[#15241B] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] cursor-pointer">
                    <span className="relative inline-flex items-center shrink-0">
                      <input
                        type="checkbox"
                        checked={draftEnabled}
                        disabled={savingEmailToggle}
                        onChange={(e) => void handleToggleBirthdayEmails(e.target.checked)}
                        className="sr-only peer"
                        aria-label="Enable automatic birthday emails"
                      />
                      <span className="w-9 h-5 bg-[#CDD7CD] dark:bg-[#264232] rounded-full peer peer-checked:bg-[#06602B] after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:after:translate-x-4" />
                    </span>
                    <span>
                      {draftEnabled ? 'Automatic emails enabled' : 'Automatic emails paused'}
                    </span>
                  </label>

                  {canSendTestEmail && (
                    <Button
                      variant="outline"
                      size="sm"
                      loading={sendingTestEmail}
                      disabled={!brevoConfigured}
                      onClick={() => void handleSendTestEmail()}
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Send Test Email</span>
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <TechnicalDetailsAccordion profile={profile}>
              <div className="text-xs text-[#64748B] dark:text-[#9BB0A3] space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span>
                    Automated birthday cron endpoint:{' '}
                    <code className="px-2 py-0.5 rounded bg-[#F5F7F5] dark:bg-[#15241B] border border-[#E2E8E2] dark:border-[#264232] text-[#172B18] dark:text-[#EFF6F1] font-mono">
                      POST /api/cron/birthdays
                    </code>
                  </span>
                  <span>
                    Protected by <strong className="text-[#172B18] dark:text-[#EFF6F1]">CRON_SECRET</strong>
                  </span>
                </div>
                <p className="text-[11px]">
                  Daily check executes at <strong className="text-[#172B18] dark:text-[#EFF6F1]">6:00 AM Africa/Accra</strong> using{' '}
                  <code>BREVO_API_KEY</code>, <code>BREVO_SENDER_EMAIL</code>, and <code>BREVO_SENDER_NAME</code>.
                </p>
              </div>
            </TechnicalDetailsAccordion>
          </div>
        )}
      </div>
    </div>
  );
}
