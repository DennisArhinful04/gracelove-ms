import { auth } from '../lib/firebase';
import type {
  AdminAccessAuditLog,
  AdminAccessConfigRecord,
  AdminAccessPanelData,
  AdminAccessSectionId,
  AdminAccessSessionState,
  UserRole,
} from '../types/chms';

async function getAuthHeaders(adminAccessToken?: string): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (adminAccessToken) {
    headers['X-Admin-Access-Token'] = adminAccessToken;
  }
  return headers;
}

export async function fetchAdminAccessConfig(): Promise<{
  enabled: boolean;
  hasPassword: boolean;
  hasDbPassword?: boolean;
  usesEnvPassword?: boolean;
  sessionDurationMinutes: number;
  enabledSections?: AdminAccessSectionId[];
  eligibleRoles?: UserRole[];
  activeSessionCount?: number;
  updatedAt?: string;
  updatedByName?: string;
  isSuperAdmin: boolean;
  bypassRequired: boolean;
  isEligible: boolean;
}> {
  const res = await fetch('/api/admin-access/config', {
    method: 'GET',
    headers: await getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not load Admin Access status.');
  }
  return {
    enabled: Boolean(data.enabled),
    hasPassword: Boolean(data.hasPassword),
    hasDbPassword: Boolean(data.hasDbPassword),
    usesEnvPassword: Boolean(data.usesEnvPassword),
    sessionDurationMinutes: Number(data.sessionDurationMinutes || 30),
    enabledSections: Array.isArray(data.enabledSections) ? data.enabledSections : undefined,
    eligibleRoles: Array.isArray(data.eligibleRoles) ? data.eligibleRoles : undefined,
    activeSessionCount:
      typeof data.activeSessionCount === 'number' ? data.activeSessionCount : undefined,
    updatedAt: data.updatedAt || '',
    updatedByName: data.updatedByName || '',
    isSuperAdmin: Boolean(data.isSuperAdmin),
    bypassRequired: Boolean(data.bypassRequired),
    isEligible: Boolean(data.isEligible),
  };
}

export async function updateAdminAccessConfig(payload: {
  enabled?: boolean;
  newPassword?: string;
  confirmPassword?: string;
  clearPassword?: boolean;
  sessionDurationMinutes?: number;
  enabledSections?: AdminAccessSectionId[];
  eligibleRoles?: UserRole[];
}): Promise<AdminAccessConfigRecord> {
  const res = await fetch('/api/admin-access/config', {
    method: 'PUT',
    headers: await getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not save Admin Access configuration.');
  }
  return data.config as AdminAccessConfigRecord;
}

export async function deleteAdminAccessPassword(): Promise<{
  config: AdminAccessConfigRecord;
  message: string;
}> {
  const res = await fetch('/api/admin-access/password', {
    method: 'DELETE',
    headers: await getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not delete Admin Access password.');
  }
  return {
    config: data.config as AdminAccessConfigRecord,
    message: String(data.message || 'Admin Access password deleted.'),
  };
}

export async function verifyAdminAccessCredentials(args: {
  email: string;
  password: string;
}): Promise<AdminAccessSessionState> {
  const res = await fetch('/api/admin-access/verify', {
    method: 'POST',
    headers: await getAuthHeaders(),
    body: JSON.stringify({
      email: args.email.trim(),
      password: args.password,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok || !data.sessionToken) {
    throw new Error(data.error || 'Unable to verify Admin Access credentials.');
  }
  return {
    sessionToken: String(data.sessionToken),
    expiresAt: String(data.expiresAt),
    durationMinutes: Number(data.durationMinutes || 30),
    enabledSections: Array.isArray(data.enabledSections) ? data.enabledSections : [],
    preservedRole: data.preservedRole as UserRole,
    unlockedAt: new Date().toISOString(),
  };
}

export async function checkAdminAccessSessionStatus(adminAccessToken: string): Promise<{
  unlocked: boolean;
  expiresAt: string | null;
  enabledSections: AdminAccessSectionId[];
}> {
  if (!adminAccessToken) {
    return { unlocked: false, expiresAt: null, enabledSections: [] };
  }
  const res = await fetch('/api/admin-access/status', {
    method: 'POST',
    headers: await getAuthHeaders(adminAccessToken),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    return { unlocked: false, expiresAt: null, enabledSections: [] };
  }
  return {
    unlocked: Boolean(data.unlocked),
    expiresAt: data.expiresAt || null,
    enabledSections: Array.isArray(data.enabledSections) ? data.enabledSections : [],
  };
}

export async function fetchAdminAccessPanelData(adminAccessToken: string): Promise<{
  preservedRole: UserRole;
  data: AdminAccessPanelData;
}> {
  const res = await fetch('/api/admin-access/panel', {
    method: 'GET',
    headers: await getAuthHeaders(adminAccessToken),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    const err = new Error(data.error || 'Your Admin Access session is no longer valid.');
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }
  return {
    preservedRole: data.preservedRole as UserRole,
    data: data.data as AdminAccessPanelData,
  };
}

export async function lockAdminAccessSession(adminAccessToken: string): Promise<void> {
  if (!adminAccessToken) return;
  try {
    await fetch('/api/admin-access/lock', {
      method: 'POST',
      headers: await getAuthHeaders(adminAccessToken),
    });
  } catch {
    // Clearing client memory still locks access; server TTL enforces expiration.
  }
}

export async function revokeAllAdminAccessSessions(): Promise<number> {
  const res = await fetch('/api/admin-access/revoke', {
    method: 'POST',
    headers: await getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not revoke active Admin Access sessions.');
  }
  return Number(data.revokedCount || 0);
}

export async function fetchAdminAccessAuditLogs(): Promise<AdminAccessAuditLog[]> {
  const res = await fetch('/api/admin-access/audit', {
    method: 'GET',
    headers: await getAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not load Admin Access audit logs.');
  }
  return (data.logs || []) as AdminAccessAuditLog[];
}
