import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ALL_ACTIVE_ROLES, type CallerContext } from './serverRbac.ts';

export interface VerifiedSupabaseUser {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
  accessToken: string;
}

function cleanServerEnv(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizeSupabaseServerUrl(raw: string | undefined): string {
  const cleaned = cleanServerEnv(raw);
  if (!cleaned) return '';
  const suffixRe = /\/(?:auth|rest|storage|realtime|functions)\/v1(?:\/callback)?(?:\/.*)?$/i;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return `${parsed.origin}${parsed.pathname.replace(suffixRe, '').replace(/\/+$/, '')}`;
  } catch {
    return cleaned.replace(suffixRe, '').replace(/\/+$/, '');
  }
}

function readSupabaseServerConfig() {
  const url = normalizeSupabaseServerUrl(
    process.env.SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL
  );
  const anonKey = cleanServerEnv(
    process.env.SUPABASE_ANON_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  );
  const serviceRoleKey = cleanServerEnv(
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
  );
  return { url, anonKey, serviceRoleKey };
}

export function isSupabaseServerConfigured(): boolean {
  const { url, anonKey, serviceRoleKey } = readSupabaseServerConfig();
  return Boolean(url && (serviceRoleKey || anonKey));
}

export function isSupabaseAdminConfigured(): boolean {
  const { url, serviceRoleKey } = readSupabaseServerConfig();
  return Boolean(url && serviceRoleKey);
}

let cachedAdminClient: SupabaseClient | null = null;

/**
 * Server-side ONLY privileged Supabase client.
 * Never import this file from frontend React components.
 */
export function getSupabaseAdminClient(): SupabaseClient | null {
  const { url, serviceRoleKey } = readSupabaseServerConfig();
  if (!url || !serviceRoleKey) return null;
  if (!cachedAdminClient) {
    cachedAdminClient = createClient(url, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return cachedAdminClient;
}

/**
 * Verifies an incoming Supabase Auth Bearer access token directly with Supabase Auth.
 * Works with either SUPABASE_SERVICE_ROLE_KEY or VITE_SUPABASE_ANON_KEY on the server.
 */
export async function verifySupabaseAccessToken(
  token: string
): Promise<VerifiedSupabaseUser | null> {
  const { url, anonKey, serviceRoleKey } = readSupabaseServerConfig();
  const apiKey = serviceRoleKey || anonKey;
  if (!url || !apiKey || !token) return null;

  try {
    const resp = await fetch(`${url}/auth/v1/user`, {
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      id?: string;
      email?: string;
      email_confirmed_at?: string | null;
      confirmed_at?: string | null;
      user_metadata?: { full_name?: string; name?: string };
    };
    if (!data.id || !data.email) return null;
    return {
      uid: data.id,
      email: data.email,
      name: data.user_metadata?.full_name || data.user_metadata?.name || data.email,
      emailVerified: Boolean(data.email_confirmed_at || data.confirmed_at),
      accessToken: token,
    };
  } catch {
    return null;
  }
}

/**
 * Resolves authoritative role, status, and branch/department scope from public.profiles.
 * Uses the server-side admin client when available, never trusting client-supplied role claims.
 */
export async function resolveSupabaseCallerRole(
  user: VerifiedSupabaseUser
): Promise<CallerContext> {
  const admin = getSupabaseAdminClient();
  if (admin) {
    try {
      const { data, error } = await admin
        .from('profiles')
        .select('role, account_status, branch_ids, department_ids')
        .eq('id', user.uid)
        .maybeSingle();
      if (!error && data) {
        const rawRole = String(data.role || '').trim().toLowerCase();
        const role = (ALL_ACTIVE_ROLES as readonly string[]).includes(rawRole)
          ? rawRole
          : 'general_member';
        return {
          role,
          accountStatus: String(data.account_status || 'pending').trim().toLowerCase(),
          branchIds: Array.isArray(data.branch_ids) ? data.branch_ids : [],
          departmentIds: Array.isArray(data.department_ids) ? data.department_ids : [],
        };
      }
    } catch {
      // Fallback below
    }
  }

  return {
    role: 'general_member',
    accountStatus: 'pending',
    branchIds: [],
    departmentIds: [],
  };
}
