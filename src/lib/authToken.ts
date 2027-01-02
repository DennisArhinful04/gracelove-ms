import { auth } from './firebase';
import { getConfiguredAuthProvider } from './supabase';
import { supabaseGetAccessToken } from './supabaseAuthAdapter';

/**
 * Returns the Bearer token for the currently active auth provider
 * ('supabase' when VITE_AUTH_PROVIDER=supabase, otherwise 'firebase').
 */
export async function getActiveBearerToken(): Promise<string | null> {
  if (getConfiguredAuthProvider() === 'supabase') {
    return supabaseGetAccessToken();
  }
  try {
    return (await auth.currentUser?.getIdToken()) ?? null;
  } catch {
    return null;
  }
}
