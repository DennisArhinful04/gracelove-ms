import type {
  DuplicateMatchResult,
  EmailRecurrence,
  Member,
} from '../types/chms';

/**
 * Normalize phone numbers so Ghana local formats (0XX XXX XXXX) and
 * international formats (+233 XX XXX XXXX / 233XXXXXXXXX) compare reliably.
 */
export function normalizePhoneForMatch(phone?: string): string {
  const digits = (phone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('233') && digits.length >= 12) {
    return `0${digits.slice(3)}`;
  }
  return digits;
}

export function normalizeEmailForMatch(email?: string): string {
  return (email || '').trim().toLowerCase();
}

/**
 * Branch-scoped duplicate detection checking normalized phone or email
 * against existing members in the same branch.
 */
export function findBranchDuplicateMember(
  existingMembers: Member[],
  candidate: { branchId: string; phone?: string; email?: string; excludeMemberId?: string }
): DuplicateMatchResult {
  const targetPhone = normalizePhoneForMatch(candidate.phone);
  const targetEmail = normalizeEmailForMatch(candidate.email);

  if (!targetPhone && !targetEmail) {
    return { isDuplicate: false };
  }

  for (const m of existingMembers) {
    if (m.branchId !== candidate.branchId) continue;
    if (candidate.excludeMemberId && m.id === candidate.excludeMemberId) continue;
    if (m.status === 'archived') continue;

    const mPhone = normalizePhoneForMatch(m.phone);
    const mEmail = normalizeEmailForMatch(m.email);
    const phoneMatch = Boolean(targetPhone && mPhone && targetPhone === mPhone);
    const emailMatch = Boolean(targetEmail && mEmail && targetEmail === mEmail);

    if (phoneMatch && emailMatch) {
      return { isDuplicate: true, reason: 'both', matchedMember: m };
    }
    if (phoneMatch) {
      return { isDuplicate: true, reason: 'phone', matchedMember: m };
    }
    if (emailMatch) {
      return { isDuplicate: true, reason: 'email', matchedMember: m };
    }
  }

  return { isDuplicate: false };
}

/**
 * Split a full name safely into first/last name for QR self-registration promotion.
 */
export function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: 'New', lastName: 'Member' };
  if (parts.length === 1) return { firstName: parts[0], lastName: 'Member' };
  return {
    firstName: parts[0].slice(0, 80),
    lastName: parts.slice(1).join(' ').slice(0, 80),
  };
}

/**
 * Generate a URL-safe, Firestore-ID-compliant token for live batch QR sessions.
 */
export function generateBatchToken(branchCode: string): string {
  const cleanCode = branchCode.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 8) || 'GLC';
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `b-${cleanCode.toLowerCase()}-${Date.now().toString(36)}-${rand}`;
}

/**
 * Verify whether a batch QR registration session is still active and unexpired.
 */
export function isBatchSessionActive(
  batch: { status?: string; expiresAt?: string | null } | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!batch) return false;
  const st = (batch.status || '').toUpperCase();
  if (st !== 'ACTIVE' && st !== 'OPEN') return false;
  if (!batch.expiresAt) return true;
  const expMs = Date.parse(batch.expiresAt);
  if (Number.isNaN(expMs)) return true;
  return expMs > nowMs;
}

/**
 * Compute the next ISO timestamp for a recurring department meeting email job.
 */
export function computeNextScheduledRunIso(
  currentRunIso: string,
  recurrence: EmailRecurrence
): string | null {
  if (recurrence === 'once') return null;
  const base = Date.parse(currentRunIso);
  if (Number.isNaN(base)) return null;
  const d = new Date(base);
  if (recurrence === 'weekly') {
    d.setUTCDate(d.getUTCDate() + 7);
    return d.toISOString();
  }
  if (recurrence === 'monthly') {
    d.setUTCMonth(d.getUTCMonth() + 1);
    return d.toISOString();
  }
  return null;
}

export function isScheduledJobDue(
  job: { status: string; nextRunAt?: string },
  nowMs = Date.now()
): boolean {
  if (job.status !== 'active' || !job.nextRunAt) return false;
  const runMs = Date.parse(job.nextRunAt);
  if (Number.isNaN(runMs)) return false;
  return runMs <= nowMs;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Branded GraceLove Chapel HTML/text email builder for automated department meeting reminders.
 * Strictly escapes untrusted fields to prevent HTML injection in email clients.
 */
export function buildDepartmentMeetingEmailHtml(args: {
  departmentName: string;
  branchName: string;
  subject: string;
  message: string;
  meetingDate: string;
  meetingTime: string;
  venue?: string;
  recipientName: string;
  logoAbsoluteUrl?: string;
}): { subject: string; html: string; text: string } {
  const safeDept = escapeHtml(args.departmentName);
  const safeBranch = escapeHtml(args.branchName);
  const safeSubject = args.subject.trim().slice(0, 140);
  const safeBody = escapeHtml(args.message).replace(/\n/g, '<br/>');
  const safeName = escapeHtml(args.recipientName.split(' ')[0] || 'Member');
  const safeDate = escapeHtml(args.meetingDate);
  const safeTime = escapeHtml(args.meetingTime || 'TBA');
  const safeVenue = args.venue ? escapeHtml(args.venue) : 'Church Premises';
  const logoHtml = args.logoAbsoluteUrl
    ? `<img src="${escapeHtml(args.logoAbsoluteUrl)}" alt="GraceLove Chapel" style="height:40px;width:auto;display:block;" />`
    : `<strong style="color:#06602B;font-size:18px;">GraceLove Chapel</strong>`;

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
            ${safeBranch} · ${safeDept}
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#172B18;">${escapeHtml(safeSubject)}</h1>
          <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">Dear ${safeName},</p>
          <p style="margin:0 0 18px;font-size:14px;line-height:1.65;color:#172B18;">${safeBody}</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F5F7F5;border:1px solid #E2E8E2;border-radius:12px;">
            <tr>
              <td style="padding:14px 16px;font-size:13px;line-height:1.7;color:#172B18;">
                <strong>Date:</strong> ${safeDate}<br/>
                <strong>Time:</strong> ${safeTime} (GMT / Africa/Accra)<br/>
                <strong>Venue:</strong> ${safeVenue}<br/>
                <strong>Department:</strong> ${safeDept}
              </td>
            </tr>
          </table>
          <p style="margin:20px 0 0;font-size:12px;color:#64748B;line-height:1.5;">
            GraceLove Chapel · Reaping Souls for Christ<br/>
            This reminder was sent to active members and leaders of ${safeDept} (${safeBranch}).
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = `${args.branchName} · ${args.departmentName}
${safeSubject}

Dear ${args.recipientName.split(' ')[0] || 'Member'},

${args.message}

Date: ${args.meetingDate}
Time: ${args.meetingTime || 'TBA'} (GMT / Africa/Accra)
Venue: ${args.venue || 'Church Premises'}

GraceLove Chapel · Reaping Souls for Christ`;

  return { subject: safeSubject, html, text };
}

/**
 * Default department options offered when a branch has not yet synced custom names.
 */
export const DEFAULT_DEPARTMENT_INTERESTS = [
  'Choir',
  'Ushers',
  'Youth',
  'Media',
  'Protocol',
  'Prayer Warriors',
  'Children Ministry',
  'Evangelism & Welfare',
] as const;

/**
 * Resolve the public application origin for QR code generation without hardcoding localhost.
 */
export function getPublicAppOrigin(): string {
  const nextPublicOrigin =
    typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_APP_URL
      ? String(process.env.NEXT_PUBLIC_APP_URL).trim()
      : '';
  if (/^https?:\/\//i.test(nextPublicOrigin)) {
    return nextPublicOrigin.replace(/\/+$/, '');
  }
  const envOrigin = (
    typeof import.meta !== 'undefined' &&
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PUBLIC_APP_URL
  )
    ? String((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PUBLIC_APP_URL).trim()
    : '';
  if (/^https?:\/\//i.test(envOrigin)) {
    return envOrigin.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return '';
}

export function buildBatchRegistrationUrl(origin: string, token: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/register/batch/${encodeURIComponent(token)}`;
}

export function buildSingleRegistrationUrl(origin: string, branchCode: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/register/single?branch=${encodeURIComponent(branchCode)}`;
}
