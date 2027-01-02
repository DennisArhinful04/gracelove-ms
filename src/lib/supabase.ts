import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type ActiveAuthProvider = 'firebase' | 'supabase';

const env = (import.meta.env || {}) as Record<string, string | undefined>;

export const SUPABASE_URL = (env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
export const SUPABASE_ANON_KEY = (env.VITE_SUPABASE_ANON_KEY || '').trim();

/**
 * Feature flag controlling which auth backend is active.
 * Defaults to 'firebase' during migration preparation so live sign-in stays unaffected
 * until Supabase Auth, RLS policies, and role tests pass.
 */
export function getConfiguredAuthProvider(): ActiveAuthProvider {
  const raw = (env.VITE_AUTH_PROVIDER || 'firebase').trim().toLowerCase();
  return raw === 'supabase' ? 'supabase' : 'firebase';
}

export function isSupabaseConfigured(
  url: string = SUPABASE_URL,
  anonKey: string = SUPABASE_ANON_KEY
): boolean {
  return Boolean(url && anonKey && /^https?:\/\//i.test(url));
}

export function getSupabaseCallbackUrl(url: string = SUPABASE_URL): string {
  const clean = url.trim().replace(/\/+$/, '');
  return clean ? `${clean}/auth/v1/callback` : '';
}

let cachedClient: SupabaseClient | null = null;

/**
 * Returns the shared Supabase browser client configured with PKCE OAuth flow,
 * automatic token refresh, and SDK-managed session persistence (no manual token storage).
 * Returns null if VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY has not been configured yet.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        flowType: 'pkce',
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}
