/**
 * Pure birthday calculation, leap-year/cross-year handling, idempotency,
 * dynamic recipient routing (General Secretary + relevant Departmental Heads),
 * and message formatting utilities using the Africa/Accra timezone (GMT+0).
 */

import type {
  BirthdayNotificationType,
  BirthdaySettings,
  Department,
  DepartmentMembership,
  Member,
  UserProfile,
} from '../types/chms';

export const BIRTHDAY_TIMEZONE = 'Africa/Accra';
export const DEFAULT_REMINDER_DAYS_BEFORE = [7, 3, 0] as const;

export const DEFAULT_BIRTHDAY_SETTINGS: BirthdaySettings = {
  churchId: 'gracelove-chapel',
  enabled: true,
  reminderDaysBefore: [7, 3, 0],
  sendHourAccra: 7,
  includeAge: false,
  updatedAt: '',
};

export interface ParsedDob {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  iso: string; // YYYY-MM-DD
}

export interface AccraDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  iso: string; // YYYY-MM-DD
}

/**
 * Returns the calendar date parts (year, month, day, YYYY-MM-DD) in Africa/Accra timezone.
 */
export function getAccraDateParts(date: Date = new Date()): AccraDateParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: BIRTHDAY_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value || date.getUTCFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value || date.getUTCMonth() + 1);
  const day = Number(parts.find((p) => p.type === 'day')?.value || date.getUTCDate());
  return {
    year,
    month,
    day,
    iso: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  };
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Validates and parses a YYYY-MM-DD date-of-birth string. Rejects impossible dates
 * (like Feb 30 or month 13) cleanly.
 */
export function parseDateOfBirth(raw?: string | null): ParsedDob | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 10);
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return {
    year,
    month,
    day,
    iso: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  };
}

/**
 * Projects a birthday (month, day) into a target calendar year.
 * Leap-year birthdays (Feb 29) are observed on Feb 28 in non-leap years.
 */
export function getBirthdayInYear(month: number, day: number, targetYear: number): Date {
  if (month === 2 && day === 29 && !isLeapYear(targetYear)) {
    return new Date(Date.UTC(targetYear, 1, 28));
  }
  return new Date(Date.UTC(targetYear, month - 1, day));
}

function utcDayIndex(y: number, m: number, d: number): number {
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export interface BirthdayTiming {
  dob: ParsedDob;
  /** Number of days until the next occurrence (0 = today, 1..365 = future). */
  daysUntil: number;
  /** Calendar year of that upcoming occurrence (handles Dec -> Jan wrap). */
  nextBirthdayYear: number;
  /** ISO date YYYY-MM-DD of the next occurrence (with Feb 29 -> Feb 28 in non-leap years). */
  nextBirthdayIso: string;
  /** Number of days since the most recent occurrence (0 = today, 1..365 = past). */
  daysSinceLast: number;
  /** Turning age on nextBirthdayYear (NEVER display unless explicitly authorized). */
  turningAge: number;
  isLeapDayBirthday: boolean;
}

/**
 * Computes exact upcoming and most-recent birthday timing relative to `referenceDate`
 * in Africa/Accra timezone. Correctly wraps across calendar years (e.g. Jan 5 in Dec)
 * and handles Feb 29 leap-day birthdays.
 */
export function computeBirthdayTiming(
  dobRaw?: string | null,
  referenceDate: Date = new Date()
): BirthdayTiming | null {
  const dob = parseDateOfBirth(dobRaw);
  if (!dob) return null;

  const today = getAccraDateParts(referenceDate);
  const todayIdx = utcDayIndex(today.year, today.month, today.day);

  const thisYearDate = getBirthdayInYear(dob.month, dob.day, today.year);
  const thisYearIdx = utcDayIndex(
    thisYearDate.getUTCFullYear(),
    thisYearDate.getUTCMonth() + 1,
    thisYearDate.getUTCDate()
  );

  let nextYear = today.year;
  let nextDate = thisYearDate;
  let nextIdx = thisYearIdx;
  if (thisYearIdx < todayIdx) {
    nextYear = today.year + 1;
    nextDate = getBirthdayInYear(dob.month, dob.day, nextYear);
    nextIdx = utcDayIndex(
      nextDate.getUTCFullYear(),
      nextDate.getUTCMonth() + 1,
      nextDate.getUTCDate()
    );
  }

  let prevDate = thisYearDate;
  let prevIdx = thisYearIdx;
  if (thisYearIdx > todayIdx) {
    prevDate = getBirthdayInYear(dob.month, dob.day, today.year - 1);
    prevIdx = utcDayIndex(
      prevDate.getUTCFullYear(),
      prevDate.getUTCMonth() + 1,
      prevDate.getUTCDate()
    );
  }

  const nextBirthdayIso = `${nextDate.getUTCFullYear()}-${String(
    nextDate.getUTCMonth() + 1
  ).padStart(2, '0')}-${String(nextDate.getUTCDate()).padStart(2, '0')}`;

  return {
    dob,
    daysUntil: nextIdx - todayIdx,
    nextBirthdayYear: nextYear,
    nextBirthdayIso,
    daysSinceLast: todayIdx - prevIdx,
    turningAge: nextYear - dob.year,
    isLeapDayBirthday: dob.month === 2 && dob.day === 29,
  };
}

export function formatBirthdayDisplay(dobRaw?: string | null, includeYear = false): string {
  const dob = parseDateOfBirth(dobRaw);
  if (!dob) return 'Not recorded';
  const months = [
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
  const monthLabel = months[dob.month - 1] || '';
  return includeYear ? `${dob.day} ${monthLabel} ${dob.year}` : `${dob.day} ${monthLabel}`;
}

export function notificationTypeForDaysBefore(daysBefore: number): BirthdayNotificationType {
  if (daysBefore === 0) return 'birthday_today';
  if (daysBefore === 3) return 'upcoming_3d';
  if (daysBefore === 7) return 'upcoming_7d';
  return `upcoming_${Math.max(0, Math.floor(daysBefore))}d` as BirthdayNotificationType;
}

/**
 * Deterministic idempotency key per (member, birthdayYear, notificationType, recipient).
 * Guarantees re-running the daily scheduler never duplicates notifications.
 */
export function buildBirthdayIdempotencyKey(
  memberId: string,
  birthdayYear: number,
  notificationType: string,
  recipientUid: string
): string {
  const cleanMember = String(memberId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '-');
  const cleanType = String(notificationType || '').trim().replace(/[^a-zA-Z0-9_-]/g, '-');
  const cleanRecipient = String(recipientUid || '').trim().replace(/[^a-zA-Z0-9_-]/g, '-');
  return `bday:${cleanMember}:${birthdayYear}:${cleanType}:${cleanRecipient}`.slice(0, 180);
}

/**
 * Generates a Firestore-safe document ID derived from a birthday idempotency key.
 */
export function buildBirthdayNotificationDocId(idempotencyKey: string): string {
  let hash = 2166136261;
  for (let i = 0; i < idempotencyKey.length; i++) {
    hash ^= idempotencyKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const safe = idempotencyKey
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80);
  return `${safe}-${(hash >>> 0).toString(36)}`.slice(0, 120);
}

export interface BirthdayRecipientResolution {
  uid: string;
  displayName: string;
  email: string;
  role: 'general_secretary' | 'department_head';
  branchIds: string[];
  matchedDepartments: string[];
}

function isApprovedUserAccount(user: UserProfile): boolean {
  return user.accountStatus === 'active' || user.accountStatus === 'approved';
}

/**
 * Dynamically resolves birthday notification recipients strictly from active role
 * and department assignments (never hardcoded user IDs):
 *   1. All approved General Secretaries authorized for the member's branch (or church-wide).
 *   2. Only the approved Departmental Heads assigned to the member's department(s) in that branch.
 *   3. Deduplicates so a leader heading multiple departments of the same member receives ONE alert.
 *   4. Respects user birthday-reminder opt-out preferences.
 *   5. Members with no assigned department notify the General Secretary only.
 */
export function resolveBirthdayRecipients(args: {
  member: Pick<Member, 'id' | 'branchId'>;
  memberships: DepartmentMembership[];
  departments: Department[];
  users: UserProfile[];
  disabledRecipientUids?: ReadonlySet<string>;
}): BirthdayRecipientResolution[] {
  const { member, memberships, departments, users, disabledRecipientUids } = args;

  const memberDeptIds = new Set(
    memberships
      .filter((dm) => dm.memberId === member.id && dm.branchId === member.branchId)
      .map((dm) => dm.departmentId)
  );
  const deptNameById = new Map<string, string>();
  for (const d of departments) {
    deptNameById.set(d.id, d.name);
  }

  const byUid = new Map<string, BirthdayRecipientResolution>();

  for (const u of users) {
    if (!isApprovedUserAccount(u)) continue;
    if (disabledRecipientUids?.has(u.uid)) continue;
    if (u.notificationPreferences?.birthdayRemindersEnabled === false) continue;

    // 1. General Secretary: receives church-wide or assigned-branch member birthdays
    if (u.role === 'general_secretary') {
      const assignedAll = !u.branchIds || u.branchIds.length === 0;
      if (assignedAll || u.branchIds.includes(member.branchId)) {
        const existing = byUid.get(u.uid);
        const deptLabels = [...memberDeptIds]
          .map((id) => deptNameById.get(id) || id)
          .filter(Boolean);
        if (!existing) {
          byUid.set(u.uid, {
            uid: u.uid,
            displayName: u.displayName || u.email,
            email: u.email,
            role: 'general_secretary',
            branchIds: u.branchIds || [],
            matchedDepartments: deptLabels,
          });
        }
      }
      continue;
    }

    // 2. Departmental Head: ONLY if member belongs to one of the head's departments AND same branch
    if (u.role === 'department_head') {
      if (memberDeptIds.size === 0) continue;
      if (!u.branchIds || !u.branchIds.includes(member.branchId)) continue;
      const headDepts = new Set(u.departmentIds || []);
      if (headDepts.size === 0) continue;

      const matchedIds = [...memberDeptIds].filter((id) => headDepts.has(id));
      if (matchedIds.length === 0) continue;

      const matchedNames = matchedIds.map((id) => deptNameById.get(id) || id);
      const existing = byUid.get(u.uid);
      if (existing) {
        for (const name of matchedNames) {
          if (!existing.matchedDepartments.includes(name)) {
            existing.matchedDepartments.push(name);
          }
        }
      } else {
        byUid.set(u.uid, {
          uid: u.uid,
          displayName: u.displayName || u.email,
          email: u.email,
          role: 'department_head',
          branchIds: u.branchIds,
          matchedDepartments: matchedNames,
        });
      }
    }
  }

  return [...byUid.values()];
}

export interface BirthdayMessageContent {
  title: string;
  body: string;
}

/**
 * Formats clear, respectful birthday notification copy.
 * Omits age by default unless `includeAge` is explicitly enabled by an authorized admin.
 */
export function formatBirthdayNotificationContent(args: {
  memberName: string;
  departmentNames: string[];
  branchName: string;
  dateOfBirth: string;
  daysBefore: number;
  includeAge?: boolean;
  turningAge?: number;
}): BirthdayMessageContent {
  const deptLabel =
    args.departmentNames.length > 0 ? args.departmentNames.join(', ') : 'General Congregation';
  const dateLabel = formatBirthdayDisplay(args.dateOfBirth, false);
  const ageLine =
    args.includeAge && typeof args.turningAge === 'number' && args.turningAge > 0
      ? `\nTurning: ${args.turningAge}`
      : '';

  if (args.daysBefore === 0) {
    return {
      title: `Happy Birthday Reminder! ${args.memberName}`.slice(0, 120),
      body: `Today is the birthday of ${args.memberName}, a member of ${deptLabel} at ${args.branchName}.${ageLine} Please remember to celebrate and acknowledge them.`.slice(
        0,
        240
      ),
    };
  }

  const when = args.daysBefore === 1 ? 'tomorrow' : `in ${args.daysBefore} days`;
  return {
    title: `Upcoming Birthday (${dateLabel}): ${args.memberName}`.slice(0, 120),
    body: `${args.memberName} (${deptLabel}, ${args.branchName}) celebrates a birthday ${when} on ${dateLabel}.${ageLine} Remember to acknowledge and celebrate this member.`.slice(
      0,
      240
    ),
  };
}

/**
 * Checks whether a user can view a member's birthday based on RBAC, branch, and department scope.
 * Pending/rejected/suspended users are always blocked.
 */
export function canViewMemberBirthday(
  actor: UserProfile | null | undefined,
  member: Pick<Member, 'id' | 'branchId'>,
  memberships: DepartmentMembership[]
): boolean {
  if (!actor) return false;
  if (actor.accountStatus !== 'active' && actor.accountStatus !== 'approved') return false;
  if (actor.role === 'super_admin') return true;
  if (actor.role === 'general_secretary') {
    return !actor.branchIds?.length || actor.branchIds.includes(member.branchId);
  }
  if (actor.role === 'branch_pastor') {
    return Boolean(actor.branchIds?.includes(member.branchId));
  }
  if (actor.role === 'department_head') {
    if (!actor.branchIds?.includes(member.branchId)) return false;
    const assignedDepts = new Set(actor.departmentIds || []);
    if (assignedDepts.size === 0) return false;
    return memberships.some(
      (dm) =>
        dm.memberId === member.id &&
        dm.branchId === member.branchId &&
        assignedDepts.has(dm.departmentId)
    );
  }
  return false;
}

export interface CalendarBirthdayEntry {
  memberId: string;
  fullName: string;
  photoURL?: string;
  day: number;
  month: number;
  branchId: string;
  branchName: string;
  departmentNames: string[];
  daysUntil: number;
  isToday: boolean;
}

export interface CalendarDayCell {
  day: number | null; // null = padding cell
  entries: CalendarBirthdayEntry[];
  isToday: boolean;
}

/**
 * Builds a Sunday–Saturday calendar month grid for the Birthday & Celebrations dashboard.
 */
export function buildBirthdayMonthGrid(
  year: number,
  month1Based: number,
  entries: CalendarBirthdayEntry[],
  referenceDate: Date = new Date()
): CalendarDayCell[] {
  const firstDay = new Date(Date.UTC(year, month1Based - 1, 1));
  const startWeekday = firstDay.getUTCDay(); // 0 = Sun
  const daysInMonth = new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
  const today = getAccraDateParts(referenceDate);

  const byDay = new Map<number, CalendarBirthdayEntry[]>();
  for (const e of entries) {
    let day = e.day;
    if (e.month !== month1Based) continue;
    if (month1Based === 2 && day === 29 && !isLeapYear(year)) {
      day = 28;
    }
    const list = byDay.get(day) || [];
    list.push(e);
    byDay.set(day, list);
  }

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < startWeekday; i++) {
    cells.push({ day: null, entries: [], isToday: false });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      day: d,
      entries: (byDay.get(d) || []).sort((a, b) => a.fullName.localeCompare(b.fullName)),
      isToday: today.year === year && today.month === month1Based && today.day === d,
    });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ day: null, entries: [], isToday: false });
  }
  return cells;
}

export function normalizeReminderDays(days: number[]): number[] {
  const clean = Array.from(
    new Set(
      days
        .map((n) => Math.floor(Number(n)))
        .filter((n) => Number.isFinite(n) && n >= 0 && n <= 30)
    )
  ).sort((a, b) => b - a);
  return clean.length > 0 ? clean : [...DEFAULT_REMINDER_DAYS_BEFORE];
}
