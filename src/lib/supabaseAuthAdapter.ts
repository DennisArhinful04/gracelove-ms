import type { Session, User } from '@supabase/supabase-js';
import type { AccountStatus, UserProfile, UserRole } from '../types/chms';
import { CHURCH_ID } from './constants';
import { getSupabaseClient } from './supabase';

const VALID_ACCOUNT_STATUSES = new Set<AccountStatus>([
  'active',
  'approved',
  'pending',
  'rejected',
  'suspended',
]);

const VALID_ROLES = new Set<UserRole>([
  'super_admin',
  'head_pastor',
  'branch_pastor',
  'financial_secretary',
  'general_secretary',
  'department_head',
  'general_member',
]);

export function normalizeSupabaseRole(raw: unknown): UserRole {
  const clean = String(raw ?? '').trim().toLowerCase() as UserRole;
  return VALID_ROLES.has(clean) ? clean : 'general_member';
}

export function normalizeSupabaseAccountStatus(raw: unknown): AccountStatus {
  const clean = String(raw ?? '').trim().toLowerCase() as AccountStatus;
  return VALID_ACCOUNT_STATUSES.has(clean) ? clean : 'pending';
}

export function isSupabaseUserEmailVerified(user: Pick<User, 'email_confirmed_at' | 'confirmed_at'> | null): boolean {
  return Boolean(user && (user.email_confirmed_at || user.confirmed_at));
}

export function getSafeAppRedirectUrl(
  origin?: string,
  allowedOrigins?: readonly string[]
): string {
  const fallback =
    origin && /^https?:\/\//i.test(origin)
      ? origin.replace(/\/+$/, '')
      : typeof window !== 'undefined'
      ? window.location.origin
      : '';
  if (!fallback) return '';
  if (allowedOrigins && allowedOrigins.length > 0) {
    const normalized = fallback.toLowerCase();
    const match = allowedOrigins.find((item) => item.trim().replace(/\/+$/, '').toLowerCase() === normalized);
    return match ? match.trim().replace(/\/+$/, '') : allowedOrigins[0].trim().replace(/\/+$/, '');
  }
  return fallback;
}

export function mapSupabaseAuthError(error: unknown): string {
  const rawMessage =
    typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message?: unknown }).message ?? '')
      : String(error ?? '');
  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const lower = `${rawCode} ${rawMessage}`.toLowerCase();

  if (lower.includes('invalid login credentials')) {
    return 'Incorrect email or password. Please check your details and try again.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please verify your email address before signing in. Check your inbox and spam folder.';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'An account with this email already exists. Try signing in or resetting your password.';
  }
  if (lower.includes('password should be at least')) {
    return 'Password must be at least 8 characters long.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many attempts. Please wait a few minutes and try again.';
  }
  if (lower.includes('invalid api key') || lower.includes('no api key found')) {
    return 'The configured Supabase public key was rejected. Check that VITE_SUPABASE_ANON_KEY matches your project anon/publishable key and redeploy.';
  }
  if (lower.includes('database error saving new user')) {
    return 'Account creation failed in the database profile trigger. Check Supabase Auth & Postgres logs for handle_new_auth_user.';
  }
  if (lower.includes('redirect') && (lower.includes('not allowed') || lower.includes('mismatch') || lower.includes('invalid'))) {
    return 'This site URL is not allowed in Supabase Redirect URLs yet. Add your exact Vercel URL under Supabase Auth → URL Configuration.';
  }
  if (lower.includes('signups not allowed') || lower.includes('signup is disabled')) {
    return 'New account sign-ups are currently disabled in Supabase Auth settings.';
  }
  if (lower.includes('invalid_client') || lower.includes('unauthorized_client')) {
    return 'Google OAuth credentials in Supabase do not match your Google Cloud client. Recheck the Client ID and Client Secret.';
  }
  if (lower.includes('access_denied')) {
    return 'Sign-in was cancelled or denied by the identity provider.';
  }
  if (lower.includes('error sending confirmation email') || lower.includes('sending recovery email')) {
    return 'Supabase could not send the confirmation email. Check your Supabase SMTP settings or email rate limit.';
  }
  if (lower.includes('code verifier') || lower.includes('both auth code and code verifier')) {
    return 'Sign-in session could not be verified across redirects. Try signing in again from the same browser tab and domain.';
  }
  if (lower.includes('state parameter missing') || lower.includes('oauth state missing')) {
    return 'Google sign-in returned without the required OAuth state parameter. Confirm your Supabase project URL has no /auth/v1/callback suffix, then start a fresh sign-in in the same tab.';
  }
  if (lower.includes('bad_oauth_callback') || lower.includes('bad_oauth_state') || lower.includes('unable to exchange external code')) {
    return 'Google sign-in callback failed in Supabase. Recheck your Google Client ID, Client Secret, and Supabase callback URI.';
  }
  if (lower.includes('email_address_invalid') || lower.includes('unable to validate email')) {
    return 'Please enter a valid email address.';
  }
  if (lower.includes('unexpected_failure') || lower.includes('server_error')) {
    return 'Supabase Auth returned a server error. Check Supabase Dashboard → Logs → Auth Logs for details.';
  }
  if (lower.includes('provider is not enabled') || lower.includes('unsupported provider')) {
    return 'Google sign-in is not enabled in Supabase Auth yet. Please complete the Google OAuth setup step.';
  }
  if (lower.includes('network') || lower.includes('failed to fetch')) {
    return 'Network error while connecting to authentication service. Please check your connection and try again.';
  }
  const safeDetail = rawMessage
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token]')
    .replace(/sb_[a-zA-Z0-9_-]+/g, '[key]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
  return safeDetail
    ? `Authentication could not be completed (${safeDetail}).`
    : 'Authentication could not be completed. Please try again.';
}

export interface ExtractedOAuthCallbackError {
  message: string;
  code?: string;
  cleanUrl: string;
}

/**
 * Extracts OAuth error parameters (`error`, `error_code`, `error_description`) from
 * the query string or hash fragment without stripping PKCE/state params (`code`,
 * `state`, `sb_flow_id`) or unrelated application query parameters.
 */
export function extractOAuthCallbackError(locationLike: {
  pathname: string;
  search: string;
  hash: string;
}): ExtractedOAuthCallbackError | null {
  const searchParams = new URLSearchParams(locationLike.search);
  const hashRaw = locationLike.hash.startsWith('#')
    ? locationLike.hash.slice(1)
    : locationLike.hash;
  const hashParams = new URLSearchParams(hashRaw);

  const errorCode =
    searchParams.get('error_code') || hashParams.get('error_code') || undefined;
  const rawMessage =
    searchParams.get('error_description') ||
    hashParams.get('error_description') ||
    searchParams.get('error') ||
    hashParams.get('error');

  if (!rawMessage && !errorCode) return null;

  searchParams.delete('error');
  searchParams.delete('error_code');
  searchParams.delete('error_description');
  hashParams.delete('error');
  hashParams.delete('error_code');
  hashParams.delete('error_description');

  const nextQuery = searchParams.toString();
  const nextHash = hashParams.toString();
  const cleanUrl = `${locationLike.pathname}${nextQuery ? `?${nextQuery}` : ''}${nextHash ? `#${nextHash}` : ''}`;

  return {
    message: (rawMessage || errorCode || '').replace(/\+/g, ' '),
    code: errorCode ? errorCode.replace(/\+/g, ' ') : undefined,
    cleanUrl,
  };
}

export interface SupabaseProfileRow {
  id: string;
  legacy_firebase_uid?: string | null;
  church_id?: string | null;
  display_name?: string | null;
  email: string;
  photo_url?: string | null;
  photo_storage_path?: string | null;
  phone?: string | null;
  role?: string | null;
  account_status?: string | null;
  branch_ids?: string[] | null;
  department_ids?: string[] | null;
  can_view?: boolean | null;
  can_create?: boolean | null;
  can_edit?: boolean | null;
  can_approve?: boolean | null;
  can_export?: boolean | null;
  can_archive?: boolean | null;
  approved_at?: string | null;
  approved_by_uid?: string | null;
  approved_by_name?: string | null;
  rejection_reason?: string | null;
  suspended_reason?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export function mapSupabaseProfileRowToUserProfile(row: SupabaseProfileRow): UserProfile {
  return {
    uid: row.id,
    churchId: row.church_id || CHURCH_ID,
    displayName: (row.display_name || row.email.split('@')[0] || 'Member').trim(),
    email: row.email,
    photoURL: row.photo_url || '',
    ...(row.photo_storage_path ? { photoStoragePath: row.photo_storage_path } : {}),
    ...(row.phone ? { phone: row.phone } : {}),
    role: normalizeSupabaseRole(row.role),
    accountStatus: normalizeSupabaseAccountStatus(row.account_status),
    branchIds: Array.isArray(row.branch_ids) ? row.branch_ids : [],
    departmentIds: Array.isArray(row.department_ids) ? row.department_ids : [],
    canView: Boolean(row.can_view),
    canCreate: Boolean(row.can_create),
    canEdit: Boolean(row.can_edit),
    canApprove: Boolean(row.can_approve),
    canExport: Boolean(row.can_export),
    canArchive: Boolean(row.can_archive),
    ...(row.approved_at ? { approvedAt: row.approved_at } : {}),
    ...(row.approved_by_uid ? { approvedByUid: row.approved_by_uid } : {}),
    ...(row.approved_by_name ? { approvedByName: row.approved_by_name } : {}),
    ...(row.rejection_reason ? { rejectionReason: row.rejection_reason } : {}),
    ...(row.suspended_reason ? { suspendedReason: row.suspended_reason } : {}),
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

function requireClient() {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error(
      'Supabase is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment.'
    );
  }
  return client;
}

export async function supabaseSignUpWithEmail(params: {
  email: string;
  password: string;
  displayName: string;
  redirectTo?: string;
}): Promise<{ user: User | null; session: Session | null }> {
  const supabase = requireClient();
  const { data, error } = await supabase.auth.signUp({
    email: params.email.trim().toLowerCase(),
    password: params.password,
    options: {
      data: { full_name: params.displayName.trim() },
      emailRedirectTo: params.redirectTo || getSafeAppRedirectUrl(),
    },
  });
  if (error) throw error;
  return { user: data.user, session: data.session };
}

export async function supabaseSignInWithEmail(params: {
  email: string;
  password: string;
}): Promise<{ user: User; session: Session }> {
  const supabase = requireClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: params.email.trim().toLowerCase(),
    password: params.password,
  });
  if (error) throw error;
  return { user: data.user, session: data.session };
}

export async function supabaseSignInWithGoogle(redirectTo?: string): Promise<void> {
  const supabase = requireClient();
  const targetRedirect = redirectTo || getSafeAppRedirectUrl();
  const isDev = Boolean(
    (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV
  );

  if (isDev) {
    console.info('[Auth Debug] supabaseAuthAdapter.supabaseSignInWithGoogle: calling signInWithOAuth', {
      redirectTo: targetRedirect,
    });
  }

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: targetRedirect,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });

  if (isDev) {
    let safeTargetEndpoint: string | null = null;
    if (data?.url) {
      try {
        const parsed = new URL(data.url);
        safeTargetEndpoint = `${parsed.origin}${parsed.pathname}`;
      } catch {
        safeTargetEndpoint = '[unparseable URL]';
      }
    }
    console.info('[Auth Debug] supabaseAuthAdapter.supabaseSignInWithGoogle: response', {
      provider: data?.provider ?? 'google',
      targetEndpoint: safeTargetEndpoint,
      hasError: Boolean(error),
      errorMessage: error?.message ?? null,
    });
  }

  if (error) throw error;
}

export async function supabaseResendVerificationEmail(email: string, redirectTo?: string): Promise<void> {
  const supabase = requireClient();
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: email.trim().toLowerCase(),
    options: {
      emailRedirectTo: redirectTo || getSafeAppRedirectUrl(),
    },
  });
  if (error) throw error;
}

export async function supabaseSendPasswordReset(email: string, redirectTo?: string): Promise<void> {
  const supabase = requireClient();
  const base = (redirectTo || getSafeAppRedirectUrl()).replace(/\/+$/, '');
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: base ? `${base}/?authMode=recovery` : undefined,
  });
  if (error) throw error;
}

export async function supabaseUpdatePassword(newPassword: string): Promise<void> {
  const supabase = requireClient();
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
}

export async function supabaseSignOut(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.auth.signOut();
  if (error) throw error;
}

export async function supabaseRefreshSession(): Promise<Session | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.auth.refreshSession();
  if (error) throw error;
  return data.session;
}

export async function supabaseGetAccessToken(): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function fetchSupabaseProfile(userId: string): Promise<UserProfile | null> {
  const client = requireClient();
  const { data, error } = await client
    .from('profiles')
    .select(
      [
        'id',
        'legacy_firebase_uid',
        'church_id',
        'display_name',
        'email',
        'photo_url',
        'photo_storage_path',
        'phone',
        'role',
        'account_status',
        'branch_ids',
        'department_ids',
        'can_view',
        'can_create',
        'can_edit',
        'can_approve',
        'can_export',
        'can_archive',
        'approved_at',
        'approved_by_uid',
        'approved_by_name',
        'rejection_reason',
        'suspended_reason',
        'created_at',
        'updated_at',
      ].join(',')
    )
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return mapSupabaseProfileRowToUserProfile(data as unknown as SupabaseProfileRow);
}
