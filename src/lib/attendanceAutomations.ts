import type {
  CommunicationAudienceType,
  DepartmentMembership,
  Member,
  UserProfile,
  UserRole,
} from '../types/chms';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const ONE_MONTH_ABSENCE_DAYS = 30;
export const THREE_MONTH_INACTIVE_DAYS = 90;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const LEGACY_ROLE_MIGRATION_MAP: Record<string, UserRole> = {
  super_admin: 'super_admin',
  super_administrator: 'super_admin',
  head_office_admin: 'super_admin',
  general_overseer: 'super_admin',
  head_pastor: 'head_pastor',
  branch_pastor: 'branch_pastor',
  branch_admin: 'branch_pastor',
  financial_secretary: 'financial_secretary',
  treasurer: 'financial_secretary',
  general_secretary: 'general_secretary',
  attendance_officer: 'general_secretary',
  department_head: 'department_head',
  general_member: 'general_member',
};

/**
 * Cleanly maps legacy or removed role identifiers onto canonical roles
 * while preserving the separation between super_admin and head_pastor.
 */
export function normalizeUserRole(rawRole: string | undefined | null): UserRole {
  const key = String(rawRole || '').trim().toLowerCase();
  return LEGACY_ROLE_MIGRATION_MAP[key] || 'general_member';
}

export function isValidEmailAddress(email?: string | null): boolean {
  return Boolean(email && EMAIL_RE.test(email.trim()));
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toEpochMs(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const ms = Date.parse(trimmed);
    return Number.isNaN(ms) ? null : ms;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof (value as { toMillis?: () => number }).toMillis === 'function') {
    const ms = (value as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof (value as { seconds?: number }).seconds === 'number') {
    return (value as { seconds: number }).seconds * 1000;
  }
  return null;
}

/**
 * Resolves the anchor attendance timestamp in ms for a member:
 * lastAttendedAt -> joinDate -> createdAt.
 */
export function resolveMemberAnchorMs(member: {
  lastAttendedAt?: unknown;
  joinDate?: unknown;
  createdAt?: unknown;
}): number | null {
  return (
    toEpochMs(member.lastAttendedAt) ??
    toEpochMs(member.joinDate) ??
    toEpochMs(member.createdAt)
  );
}

export interface AttendanceEvaluationCandidate {
  id: string;
  branchId: string;
  firstName: string;
  lastName: string;
  email?: string | null;
  status: string;
  lastAttendedAt?: unknown;
  oneMonthFollowupSentAt?: unknown;
  joinDate?: unknown;
  createdAt?: unknown;
}

export interface AttendanceRuleEvaluation {
  oneMonthFollowupTargets: Array<{
    member: AttendanceEvaluationCandidate;
    daysAbsent: number;
  }>;
  threeMonthInactiveTargets: Array<{
    member: AttendanceEvaluationCandidate;
    daysAbsent: number;
  }>;
}

/**
 * Evaluates active members against 1-month (30-89 days) and 3-month (>= 90 days) attendance rules.
 * - 30 <= days < 90: Queue/send missed-you email once per absence spell (idempotent via oneMonthFollowupSentAt).
 * - days >= 90: Automatically flip status from 'active' -> 'inactive' (no redundant check-in email).
 */
export function evaluateMemberAttendanceRules(
  members: AttendanceEvaluationCandidate[],
  nowMs = Date.now()
): AttendanceRuleEvaluation {
  const oneMonthFollowupTargets: AttendanceRuleEvaluation['oneMonthFollowupTargets'] = [];
  const threeMonthInactiveTargets: AttendanceRuleEvaluation['threeMonthInactiveTargets'] = [];

  for (const member of members) {
    if (member.status !== 'active') continue;
    const anchorMs = resolveMemberAnchorMs(member);
    if (anchorMs === null) continue;

    const daysAbsent = Math.floor((nowMs - anchorMs) / DAY_MS);
    if (daysAbsent < ONE_MONTH_ABSENCE_DAYS) continue;

    if (daysAbsent >= THREE_MONTH_INACTIVE_DAYS) {
      threeMonthInactiveTargets.push({ member, daysAbsent });
      continue;
    }

    // 30 <= daysAbsent < 90: check valid email & idempotency
    if (!isValidEmailAddress(member.email)) continue;

    const followupMs = toEpochMs(member.oneMonthFollowupSentAt);
    const alreadySentSinceLastAttendance =
      followupMs !== null && followupMs >= anchorMs;

    if (!alreadySentSinceLastAttendance) {
      oneMonthFollowupTargets.push({ member, daysAbsent });
    }
  }

  return { oneMonthFollowupTargets, threeMonthInactiveTargets };
}

export interface CommunicationRecipientCandidate {
  id: string;
  name: string;
  email: string;
  branchId: string;
  status: string;
}

/**
 * Resolves recipients for unified Communications tab campaigns while enforcing:
 * - Inactive members excluded by default unless includeInactive is true
 * - Strict branch scoping (unless branchId === 'all')
 * - Department membership scoping for 'department'
 * - Active leadership profiles for 'leadership'
 * - Email deduplication
 */
export function filterCommunicationRecipients(args: {
  audienceType: CommunicationAudienceType;
  branchId: string;
  departmentId?: string;
  includeInactive?: boolean;
  members: Member[];
  memberships: DepartmentMembership[];
  users?: UserProfile[];
}): Array<{ name: string; email: string }> {
  const includeInactive = Boolean(args.includeInactive);
  const seen = new Set<string>();
  const recipients: Array<{ name: string; email: string }> = [];

  const pushRecipient = (name: string, email: string | undefined | null) => {
    const clean = (email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(clean)) return;
    if (seen.has(clean)) return;
    seen.add(clean);
    recipients.push({ name: name.trim() || 'Member', email: clean });
  };

  if (args.audienceType === 'leadership') {
    for (const u of args.users || []) {
      if (u.accountStatus !== 'active' && u.accountStatus !== 'approved') continue;
      if (u.role === 'general_member') continue;
      if (args.branchId !== 'all') {
        const hasBranch = u.role === 'super_admin' || u.branchIds.includes(args.branchId);
        if (!hasBranch) continue;
      }
      pushRecipient(u.displayName || 'Leader', u.email);
    }
    return recipients;
  }

  if (args.audienceType === 'department') {
    if (!args.departmentId) return [];
    const memberIds = new Set(
      args.memberships
        .filter(
          (mm) =>
            mm.departmentId === args.departmentId &&
            (args.branchId === 'all' || mm.branchId === args.branchId)
        )
        .map((mm) => mm.memberId)
    );
    for (const m of args.members) {
      if (!memberIds.has(m.id)) continue;
      if (m.status === 'archived' || m.status === 'transferred') continue;
      if (!includeInactive && m.status !== 'active') continue;
      pushRecipient(`${m.firstName} ${m.lastName}`, m.email);
    }
    return recipients;
  }

  // 'all_active' (or church-wide / branch-wide members)
  for (const m of args.members) {
    if (args.branchId !== 'all' && m.branchId !== args.branchId) continue;
    if (m.status === 'archived' || m.status === 'transferred') continue;
    if (!includeInactive && m.status !== 'active') continue;
    pushRecipient(`${m.firstName} ${m.lastName}`, m.email);
  }

  return recipients;
}

export const FOLLOWUP_TEMPLATE_VARIABLES = [
  '{{first_name}}',
  '{{full_name}}',
  '{{branch_name}}',
  '{{church_name}}',
  '{{days_absent}}',
] as const;

export const DEFAULT_FOLLOWUP_TEMPLATE_SUBJECT =
  'We’ve Missed You at {{branch_name}}, {{first_name}}!';

export const DEFAULT_FOLLOWUP_TEMPLATE_BODY = `Dear {{first_name}},

Warm greetings from your church family at {{branch_name}}! We noticed we haven’t seen you in church over the past month, and we just wanted to check in on you and let you know that you are truly missed.

Church isn’t quite the same without you. Whether life has been busy, you’ve been traveling, or you’re going through a challenging season, please know that we are praying for you and would love to welcome you back this Sunday.

If there is anything we can pray with you about or any way we can support you, simply reply to this email or reach out to our church office.

Hope to see you soon!

With love and blessings,
The Pastoral & Care Team — {{branch_name}}`;

export const DEFAULT_INACTIVE_CARE_SUBJECT =
  'Thinking of You & Praying for You at {{branch_name}}, {{first_name}}';

export const DEFAULT_INACTIVE_CARE_BODY = `Dear {{first_name}},

Warm greetings from {{church_name}} — {{branch_name}}. Because it has been {{days_absent}} days since we last saw you in service, our pastoral team simply wanted to send a gentle note of love and prayer.

Whenever you are ready to reconnect or visit again, our doors and hearts are always open to welcome you home. Reply anytime if a pastor or care leader can pray with you.

With love and blessings,
The Pastoral & Care Team — {{branch_name}}`;

export interface FollowUpTemplateVars {
  firstName?: string | null;
  fullName?: string | null;
  branchName?: string | null;
  churchName?: string | null;
  daysAbsent?: number | null;
}

export function resolveTemplateFirstName(
  firstName?: string | null,
  fullName?: string | null
): string {
  const cleanFirst = (firstName || '').trim();
  if (cleanFirst) return cleanFirst;
  const fromFull = (fullName || '').trim().split(/\s+/).filter(Boolean)[0];
  return fromFull || 'Friend';
}

export function renderFollowUpTemplate(
  template: { subject?: string | null; body?: string | null },
  vars: FollowUpTemplateVars
): {
  subject: string;
  body: string;
  resolvedVars: {
    first_name: string;
    full_name: string;
    branch_name: string;
    church_name: string;
    days_absent: string;
  };
} {
  const first_name = resolveTemplateFirstName(vars.firstName, vars.fullName);
  const rawFull = (vars.fullName || '').trim();
  const full_name = rawFull || first_name;
  const branch_name = (vars.branchName || '').trim() || 'GraceLove Chapel';
  const church_name = (vars.churchName || '').trim() || 'GraceLove Chapel';
  const days_absent =
    typeof vars.daysAbsent === 'number' && Number.isFinite(vars.daysAbsent) && vars.daysAbsent >= 0
      ? String(Math.floor(vars.daysAbsent))
      : String(ONE_MONTH_ABSENCE_DAYS);

  const replacements: Record<string, string> = {
    first_name,
    full_name,
    branch_name,
    church_name,
    days_absent,
  };

  const replaceTokens = (raw: string) =>
    raw.replace(/\{\{\s*(first_name|full_name|branch_name|church_name|days_absent)\s*\}\}/gi, (_m, key: string) => {
      const normalized = key.toLowerCase();
      return replacements[normalized] ?? '';
    });

  const subjectSource = (template.subject || '').trim() || DEFAULT_FOLLOWUP_TEMPLATE_SUBJECT;
  const bodySource = (template.body || '').trim() || DEFAULT_FOLLOWUP_TEMPLATE_BODY;

  return {
    subject: replaceTokens(subjectSource).slice(0, 180),
    body: replaceTokens(bodySource).slice(0, 4000),
    resolvedVars: {
      first_name,
      full_name,
      branch_name,
      church_name,
      days_absent,
    },
  };
}

export function buildMissedYouFollowupEmailHtml(args: {
  memberFirstName?: string | null;
  memberFullName?: string | null;
  branchName: string;
  churchName?: string | null;
  daysAbsent?: number | null;
  template?: { subject?: string | null; body?: string | null } | null;
  logoAbsoluteUrl?: string;
}): { subject: string; html: string; text: string; renderedBody: string } {
  const churchLabel = (args.churchName || '').trim() || 'GraceLove Chapel';
  const rendered = renderFollowUpTemplate(
    {
      subject: args.template?.subject ?? DEFAULT_FOLLOWUP_TEMPLATE_SUBJECT,
      body: args.template?.body ?? DEFAULT_FOLLOWUP_TEMPLATE_BODY,
    },
    {
      firstName: args.memberFirstName,
      fullName: args.memberFullName,
      branchName: args.branchName,
      churchName: churchLabel,
      daysAbsent: args.daysAbsent,
    }
  );

  const safeBranch = escapeHtml(rendered.resolvedVars.branch_name);
  const safeSubject = rendered.subject;
  const paragraphsHtml = rendered.body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#172B18;">${escapeHtml(
          p
        ).replace(/\n/g, '<br/>')}</p>`
    )
    .join('\n          ');

  const logoHtml = args.logoAbsoluteUrl
    ? `<img src="${escapeHtml(args.logoAbsoluteUrl)}" alt="${escapeHtml(churchLabel)}" style="height:40px;width:auto;display:block;" />`
    : `<strong style="color:#06602B;font-size:18px;">${escapeHtml(churchLabel)}</strong>`;

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#F5F7F5;font-family:'Plus Jakarta Sans',Arial,sans-serif;color:#172B18;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8E2;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:20px 24px;background:#06602B;border-bottom:4px solid #FEBF29;">
          <div style="background:#FFFFFF;display:inline-block;padding:6px 12px;border-radius:10px;">
            ${logoHtml}
          </div>
          <p style="margin:12px 0 0;color:#FEBF29;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">
            Pastoral Care · ${safeBranch}
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <h1 style="margin:0 0 14px;font-size:20px;line-height:1.3;color:#172B18;">${escapeHtml(safeSubject)}</h1>
          ${paragraphsHtml}
          <p style="margin:20px 0 0;font-size:12px;color:#64748B;line-height:1.5;">
            ${escapeHtml(churchLabel)} · Reaping Souls for Christ<br/>
            Sent with care from ${safeBranch}.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = `${rendered.resolvedVars.church_name} · ${rendered.resolvedVars.branch_name}
${safeSubject}

${rendered.body}

${rendered.resolvedVars.church_name} · Reaping Souls for Christ`;

  return { subject: safeSubject, html, text, renderedBody: rendered.body };
}

export function buildCommunicationEmailHtml(args: {
  branchName: string;
  audienceLabel: string;
  subject: string;
  message: string;
  recipientName: string;
  meetingDate?: string;
  meetingTime?: string;
  venue?: string;
  logoAbsoluteUrl?: string;
}): { subject: string; html: string; text: string } {
  const safeBranch = escapeHtml(args.branchName || 'GraceLove Chapel');
  const safeAudience = escapeHtml(args.audienceLabel || 'Church Family');
  const safeSubject = args.subject.trim().slice(0, 140);
  const safeBody = escapeHtml(args.message).replace(/\n/g, '<br/>');
  const safeName = escapeHtml(args.recipientName.split(' ')[0] || 'Member');
  const hasTimeOrVenue = Boolean(args.meetingTime?.trim() || args.venue?.trim());
  const dateLabel = hasTimeOrVenue ? 'Date' : 'Announcement Timeline';
  const hasMeetingMeta = Boolean(args.meetingDate?.trim() || args.venue?.trim());
  const logoHtml = args.logoAbsoluteUrl
    ? `<img src="${escapeHtml(args.logoAbsoluteUrl)}" alt="GraceLove Chapel" style="height:40px;width:auto;display:block;" />`
    : `<strong style="color:#06602B;font-size:18px;">GraceLove Chapel</strong>`;

  const metaHtml = hasMeetingMeta
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F5F7F5;border:1px solid #E2E8E2;border-radius:12px;margin-top:16px;">
        <tr>
          <td style="padding:14px 16px;font-size:13px;line-height:1.7;color:#172B18;">
            ${args.meetingDate ? `<strong>${dateLabel}:</strong> ${escapeHtml(args.meetingDate)}<br/>` : ''}
            ${args.meetingTime ? `<strong>Time:</strong> ${escapeHtml(args.meetingTime)} (GMT / Africa/Accra)<br/>` : ''}
            ${args.venue ? `<strong>Venue:</strong> ${escapeHtml(args.venue)}` : ''}
          </td>
        </tr>
      </table>`
    : '';

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#F5F7F5;font-family:'Plus Jakarta Sans',Arial,sans-serif;color:#172B18;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8E2;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:20px 24px;background:#06602B;border-bottom:4px solid #FEBF29;">
          <div style="background:#FFFFFF;display:inline-block;padding:6px 12px;border-radius:10px;">
            ${logoHtml}
          </div>
          <p style="margin:12px 0 0;color:#FEBF29;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">
            ${safeBranch} · ${safeAudience}
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#172B18;">${escapeHtml(safeSubject)}</h1>
          <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">Dear ${safeName},</p>
          <p style="margin:0 0 12px;font-size:14px;line-height:1.65;color:#172B18;">${safeBody}</p>
          ${metaHtml}
          <p style="margin:20px 0 0;font-size:12px;color:#64748B;line-height:1.5;">
            GraceLove Chapel · Reaping Souls for Christ<br/>
            Sent via GraceLove Chapel Communications (${safeBranch}).
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const textMeta = [
    args.meetingDate ? `${dateLabel}: ${args.meetingDate}` : '',
    args.meetingTime ? `Time: ${args.meetingTime} (GMT)` : '',
    args.venue ? `Venue: ${args.venue}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const text = `${args.branchName} · ${args.audienceLabel}
${safeSubject}

Dear ${args.recipientName.split(' ')[0] || 'Member'},

${args.message}
${textMeta ? `\n${textMeta}\n` : ''}
GraceLove Chapel · Reaping Souls for Christ`;

  return { subject: safeSubject, html, text };
}
