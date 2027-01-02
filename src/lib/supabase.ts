import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type ActiveAuthProvider = 'firebase' | 'supabase';

export interface SupabaseEnvInput {
  authProvider?: string;
  viteSupabaseUrl?: string;
  nextPublicSupabaseUrl?: string;
  viteSupabaseAnonKey?: string;
  viteSupabasePublishableKey?: string;
  nextPublicSupabaseAnonKey?: string;
  nextPublicSupabasePublishableKey?: string;
}

export function cleanEnvValue(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

const viteEnv = ((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env ||
  {}) as Record<string, string | undefined>;

// Note: Vite statically replaces literal `process.env.NEXT_PUBLIC_*` references at build time.
const runtimeEnv: SupabaseEnvInput = {
  authProvider:
    viteEnv.VITE_AUTH_PROVIDER ||
    (typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_AUTH_PROVIDER : undefined),
  viteSupabaseUrl: viteEnv.VITE_SUPABASE_URL,
  nextPublicSupabaseUrl:
    typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_SUPABASE_URL : undefined,
  viteSupabaseAnonKey: viteEnv.VITE_SUPABASE_ANON_KEY,
  viteSupabasePublishableKey: viteEnv.VITE_SUPABASE_PUBLISHABLE_KEY,
  nextPublicSupabaseAnonKey:
    typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY : undefined,
  nextPublicSupabasePublishableKey:
    typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY : undefined,
};

const SUPABASE_API_SUFFIX_RE =
  /\/(?:auth|rest|storage|realtime|functions)\/v1(?:\/callback)?(?:\/.*)?$/i;

/**
 * Normalizes a Supabase project URL to its base origin (or reverse-proxy prefix).
 * Strips accidentally pasted API or OAuth callback suffixes such as
 * `/auth/v1/callback` or `/auth/v1` (which cause `signInWithOAuth` to hit
 * `/auth/v1/callback/auth/v1/authorize` and fail with "OAuth state parameter missing").
 */
export function normalizeSupabaseProjectUrl(raw: string | undefined | null): string {
  const cleaned = cleanEnvValue(raw);
  if (!cleaned) return '';
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    const strippedPath = parsed.pathname
      .replace(SUPABASE_API_SUFFIX_RE, '')
      .replace(/\/+$/, '');
    return `${parsed.origin}${strippedPath}`;
  } catch {
    return cleaned.replace(SUPABASE_API_SUFFIX_RE, '').replace(/\/+$/, '');
  }
}

export function resolveSupabasePublicConfig(input: SupabaseEnvInput = runtimeEnv): {
  url: string;
  anonKey: string;
} {
  const rawUrl = cleanEnvValue(input.viteSupabaseUrl || input.nextPublicSupabaseUrl);
  const url = normalizeSupabaseProjectUrl(rawUrl);
  const anonKey = cleanEnvValue(
    input.viteSupabaseAnonKey ||
      input.viteSupabasePublishableKey ||
      input.nextPublicSupabaseAnonKey ||
      input.nextPublicSupabasePublishableKey
  );
  return { url, anonKey };
}

export const { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY } = resolveSupabasePublicConfig();

if (typeof window !== 'undefined') {
  const rawConfiguredUrl = cleanEnvValue(
    runtimeEnv.viteSupabaseUrl || runtimeEnv.nextPublicSupabaseUrl
  );
  if (rawConfiguredUrl && SUPABASE_API_SUFFIX_RE.test(rawConfiguredUrl)) {
    console.warn(
      '[Supabase] Configured project URL included an API/callback path suffix and was normalized to ' +
        `${SUPABASE_URL}. Set VITE_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL to the base project URL only.`
    );
  }
}

export function isSupabaseConfigured(
  url: string = SUPABASE_URL,
  anonKey: string = SUPABASE_ANON_KEY
): boolean {
  return Boolean(url && anonKey && /^https?:\/\//i.test(url));
}

/**
 * Resolves which auth backend is active:
 * - Explicit 'firebase' always selects Firebase (instant rollback).
 * - Explicit 'supabase' always selects Supabase.
 * - When unset/empty, automatically selects Supabase if public Supabase credentials
 *   (VITE_SUPABASE_* or Vercel integration NEXT_PUBLIC_SUPABASE_*) are present;
 *   otherwise falls back safely to Firebase.
 */
export function resolveActiveAuthProvider(input: SupabaseEnvInput = runtimeEnv): ActiveAuthProvider {
  const explicit = cleanEnvValue(input.authProvider).toLowerCase();
  if (explicit === 'firebase') return 'firebase';
  if (explicit === 'supabase') return 'supabase';
  const cfg = resolveSupabasePublicConfig(input);
  return isSupabaseConfigured(cfg.url, cfg.anonKey) ? 'supabase' : 'firebase';
}

export function getConfiguredAuthProvider(): ActiveAuthProvider {
  return resolveActiveAuthProvider();
}

export function getSupabaseCallbackUrl(url: string = SUPABASE_URL): string {
  const clean = url.trim().replace(/\/+$/, '');
  return clean ? `${clean}/auth/v1/callback` : '';
}

let cachedClient: SupabaseClient | null = null;

/**
 * Returns the shared Supabase browser client configured with PKCE OAuth flow,
 * automatic token refresh, and SDK-managed session persistence (no manual token storage).
 * Returns null if no valid public Supabase URL and anon/publishable key are configured.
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
