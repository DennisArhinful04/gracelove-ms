import type { AdminAccessSectionId, UserRole } from '../types/chms';

export interface AdminAccessSectionMeta {
  id: AdminAccessSectionId;
  label: string;
  description: string;
}

export const ADMIN_ACCESS_SECTIONS: AdminAccessSectionMeta[] = [
  {
    id: 'overview',
    label: 'Executive Branch & Member Summary',
    description: 'Church-wide branch roster, department counts, and membership totals across all locations.',
  },
  {
    id: 'directory',
    label: 'All-Branch Staff & Leadership Directory',
    description: 'Registered leadership and account directory with current roles across branches.',
  },
  {
    id: 'activity',
    label: 'Church Activity & Delivery Logs',
    description: 'Recent operational activity logs and transactional email delivery records.',
  },
  {
    id: 'audit',
    label: 'Admin Access Audit History',
    description: 'Recent elevated-access verification attempts, grants, locks, and denials.',
  },
];

export const DEFAULT_ENABLED_SECTIONS: AdminAccessSectionId[] = [
  'overview',
  'directory',
  'activity',
  'audit',
];

export const ALLOWED_SECTION_SET: ReadonlySet<string> = new Set<string>(
  DEFAULT_ENABLED_SECTIONS
);

export const BYPASS_ADMIN_ACCESS_ROLES: ReadonlySet<string> = new Set<string>([
  'super_admin',
  'head_pastor',
]);

export interface EligibleRoleOption {
  id: UserRole;
  label: string;
  description: string;
}

export const ELIGIBLE_ROLE_OPTIONS: EligibleRoleOption[] = [
  {
    id: 'general_secretary',
    label: 'General Secretary',
    description: 'Branch administrative secretaries requesting temporary cross-branch oversight.',
  },
  {
    id: 'department_head',
    label: 'Department Leader',
    description: 'Department leaders authorized to unlock read-only administrative summaries.',
  },
  {
    id: 'branch_pastor',
    label: 'Branch Pastor',
    description: 'Branch pastors needing temporary access to church-wide summary panels.',
  },
  {
    id: 'financial_secretary',
    label: 'Financial Secretary',
    description: 'Financial officers approved to request elevated read-only access.',
  },
  {
    id: 'general_member',
    label: 'Ordinary Member',
    description: 'Ordinary registered members (disable to restrict Admin Access to church officers).',
  },
];

export const DEFAULT_ELIGIBLE_ROLES: UserRole[] = [
  'general_secretary',
  'department_head',
  'branch_pastor',
  'financial_secretary',
  'general_member',
];

const ALLOWED_ELIGIBLE_ROLE_SET: ReadonlySet<string> = new Set<string>(DEFAULT_ELIGIBLE_ROLES);

export function sanitizeEligibleRoles(input: unknown): UserRole[] {
  if (!Array.isArray(input)) return [...DEFAULT_ELIGIBLE_ROLES];
  const valid = input
    .map((item) => String(item || '').trim().toLowerCase())
    .filter((id): id is UserRole => ALLOWED_ELIGIBLE_ROLE_SET.has(id));
  return Array.from(new Set(valid));
}

export function parseEligibleRolesJson(raw: string | null | undefined): UserRole[] {
  if (!raw || !raw.trim()) return [...DEFAULT_ELIGIBLE_ROLES];
  try {
    const parsed = JSON.parse(raw);
    return sanitizeEligibleRoles(parsed);
  } catch {
    return [...DEFAULT_ELIGIBLE_ROLES];
  }
}

export function isRoleBypassingAdminAccess(role: string | null | undefined): boolean {
  return BYPASS_ADMIN_ACCESS_ROLES.has(String(role || '').trim().toLowerCase());
}

export function isRoleEligibleForAdminAccess(
  role: string | null | undefined,
  eligibleRoles: readonly string[]
): boolean {
  const normalized = String(role || '').trim().toLowerCase();
  if (!normalized || BYPASS_ADMIN_ACCESS_ROLES.has(normalized)) {
    return false;
  }
  return eligibleRoles.includes(normalized);
}

export const SESSION_DURATION_OPTIONS = [15, 30, 60, 120] as const;

export const DEFAULT_SESSION_DURATION_MINUTES = 30;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 15 * 60_000;

export function normalizeEmailAddress(email: string): string {
  return String(email || '').trim().toLowerCase();
}

export function sanitizeEnabledSections(input: unknown): AdminAccessSectionId[] {
  if (!Array.isArray(input)) return [...DEFAULT_ENABLED_SECTIONS];
  const valid = input
    .map((item) => String(item || '').trim())
    .filter((id): id is AdminAccessSectionId => ALLOWED_SECTION_SET.has(id));
  const unique = Array.from(new Set(valid));
  return unique;
}

export function parseEnabledSectionsJson(raw: string | null | undefined): AdminAccessSectionId[] {
  if (!raw || !raw.trim()) return [...DEFAULT_ENABLED_SECTIONS];
  try {
    const parsed = JSON.parse(raw);
    return sanitizeEnabledSections(parsed);
  } catch {
    return [...DEFAULT_ENABLED_SECTIONS];
  }
}

export function clampSessionDurationMinutes(input: unknown): number {
  const n = Number(input);
  if (!Number.isFinite(n)) return DEFAULT_SESSION_DURATION_MINUTES;
  const rounded = Math.round(n);
  if (rounded < 5) return 5;
  if (rounded > 240) return 240;
  return rounded;
}

export function validateNewAdminPassword(
  newPassword: string,
  confirmPassword: string
): { valid: boolean; error?: string } {
  const trimmed = newPassword.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter a new Admin Access Password.' };
  }
  if (trimmed.length < 8) {
    return {
      valid: false,
      error: 'Admin Access Password must be at least 8 characters long.',
    };
  }
  if (trimmed.length > 128) {
    return {
      valid: false,
      error: 'Admin Access Password must be 128 characters or fewer.',
    };
  }
  if (newPassword !== confirmPassword) {
    return {
      valid: false,
      error: 'New password and confirmation password do not match.',
    };
  }
  return { valid: true };
}

export function isSessionExpired(expiresAtIso: string | null | undefined, nowMs = Date.now()): boolean {
  if (!expiresAtIso) return true;
  const ts = Date.parse(expiresAtIso);
  if (!Number.isFinite(ts)) return true;
  return ts <= nowMs;
}

export function formatRemainingTime(expiresAtIso: string | null | undefined, nowMs = Date.now()): string {
  if (!expiresAtIso) return 'Expired';
  const ts = Date.parse(expiresAtIso);
  if (!Number.isFinite(ts)) return 'Expired';
  const remainingMs = ts - nowMs;
  if (remainingMs <= 0) return 'Expired';
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export interface RateLimitEntry {
  count: number;
  lockedUntil: number;
}

export function evaluateRateLimit(
  entry: RateLimitEntry | undefined,
  nowMs = Date.now()
): { locked: boolean; retryAfterSeconds: number; expiredLock: boolean } {
  if (!entry) return { locked: false, retryAfterSeconds: 0, expiredLock: false };
  if (entry.lockedUntil > nowMs) {
    return {
      locked: true,
      retryAfterSeconds: Math.ceil((entry.lockedUntil - nowMs) / 1000),
      expiredLock: false,
    };
  }
  if (entry.lockedUntil > 0 && entry.lockedUntil <= nowMs) {
    return { locked: false, retryAfterSeconds: 0, expiredLock: true };
  }
  return { locked: false, retryAfterSeconds: 0, expiredLock: false };
}

export function nextRateLimitFailure(
  entry: RateLimitEntry | undefined,
  nowMs = Date.now()
): RateLimitEntry {
  const base =
    entry && !(entry.lockedUntil > 0 && entry.lockedUntil <= nowMs)
      ? { ...entry }
      : { count: 0, lockedUntil: 0 };
  base.count += 1;
  if (base.count >= MAX_FAILED_ATTEMPTS) {
    base.lockedUntil = nowMs + LOCKOUT_DURATION_MS;
  }
  return base;
}
