import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type { UserProfile } from '../types/chms';
import {
  canBypassAdminAccessPassword,
  isActiveAccount,
  isHeadPastor,
  isSuperAdmin,
} from '../lib/rbac';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import {
  fetchSupabaseProfile,
  isSupabaseUserEmailVerified,
  mapSupabaseAuthError,
  supabaseRefreshSession,
  supabaseResendVerificationEmail,
  supabaseSendPasswordReset,
  supabaseSignInWithEmail,
  supabaseSignInWithGoogle,
  supabaseSignOut,
  supabaseSignUpWithEmail,
  supabaseUpdatePassword,
} from '../lib/supabaseAuthAdapter';

export interface SupabaseAuthContextValue {
  configured: boolean;
  ready: boolean;
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  emailVerified: boolean;
  isActive: boolean;
  isSuperAdminUser: boolean;
  isHeadPastorUser: boolean;
  bypassesAdminAccessPassword: boolean;
  error: string | null;
  notice: string | null;
  clearError: () => void;
  clearNotice: () => void;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  resendVerification: (email?: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshSession: () => Promise<boolean>;
  signOut: () => Promise<void>;
}

const SupabaseAuthContext = createContext<SupabaseAuthContextValue | null>(null);

/**
 * Central Supabase Auth state provider (ready for gradual cutover via VITE_AUTH_PROVIDER=supabase).
 * Does not modify or disable live Firebase authentication until explicitly mounted and enabled.
 */
export function SupabaseAuthProvider({ children }: { children: ReactNode }) {
  const configured = isSupabaseConfigured();
  const [ready, setReady] = useState(!configured);
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadProfile = useCallback(async (nextUser: User | null) => {
    if (!nextUser || !isSupabaseUserEmailVerified(nextUser)) {
      setProfile(null);
      return;
    }
    try {
      const nextProfile = await fetchSupabaseProfile(nextUser.id);
      setProfile(nextProfile);
    } catch {
      setProfile(null);
    }
  }, []);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setReady(true);
      return;
    }

    let mounted = true;

    // Surface OAuth callback errors returned via query string or hash fragment
    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      const hashRaw = window.location.hash.startsWith('#')
        ? window.location.hash.slice(1)
        : window.location.hash;
      const hashParams = new URLSearchParams(hashRaw);
      const oauthError =
        searchParams.get('error_description') ||
        hashParams.get('error_description') ||
        searchParams.get('error') ||
        hashParams.get('error');
      if (oauthError) {
        const decoded = oauthError.replace(/\+/g, ' ');
        setError(mapSupabaseAuthError({ message: decoded }));
        searchParams.delete('error');
        searchParams.delete('error_code');
        searchParams.delete('error_description');
        hashParams.delete('error');
        hashParams.delete('error_code');
        hashParams.delete('error_description');
        const nextQuery = searchParams.toString();
        const nextHash = hashParams.toString();
        const cleanUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${nextHash ? `#${nextHash}` : ''}`;
        window.history.replaceState({}, '', cleanUrl);
      }
    }

    void supabase.auth.getSession().then(async ({ data, error: sessionError }) => {
      if (!mounted) return;
      if (sessionError) {
        setError(mapSupabaseAuthError(sessionError));
      }
      setSession(data.session);
      setUser(data.session?.user ?? null);
      await loadProfile(data.session?.user ?? null);
      if (mounted) setReady(true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(async (event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (event === 'SIGNED_IN' || event === 'PASSWORD_RECOVERY' || nextSession) {
        setError(null);
      }
      await loadProfile(nextSession?.user ?? null);
      if (mounted) setReady(true);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const clearError = useCallback(() => setError(null), []);
  const clearNotice = useCallback(() => setNotice(null), []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setError(null);
    setNotice(null);
    try {
      await supabaseSignInWithEmail({ email, password });
    } catch (err) {
      setError(mapSupabaseAuthError(err));
      throw err;
    }
  }, []);

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName: string) => {
      setError(null);
      setNotice(null);
      const cleanEmail = email.trim().toLowerCase();
      try {
        const result = await supabaseSignUpWithEmail({ email: cleanEmail, password, displayName });
        if (result.user && !result.session) {
          // Supabase obfuscates existing emails with an empty identities array when confirmations are enabled
          if (Array.isArray(result.user.identities) && result.user.identities.length === 0) {
            setError(
              'An account with this email may already exist. Try signing in or clicking "Forgot password?".'
            );
            return;
          }
          setNotice(
            `Account created! We sent a verification link to ${cleanEmail}. Check your inbox (and spam folder) to verify your account before signing in.`
          );
        }
      } catch (err) {
        setError(mapSupabaseAuthError(err));
        throw err;
      }
    },
    []
  );

  const signInWithGoogle = useCallback(async () => {
    setError(null);
    try {
      await supabaseSignInWithGoogle();
    } catch (err) {
      setError(mapSupabaseAuthError(err));
      throw err;
    }
  }, []);

  const resendVerification = useCallback(
    async (email?: string) => {
      const target = email || user?.email || '';
      if (!target) return;
      try {
        await supabaseResendVerificationEmail(target);
      } catch (err) {
        setError(mapSupabaseAuthError(err));
        throw err;
      }
    },
    [user?.email]
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    setError(null);
    try {
      await supabaseSendPasswordReset(email);
    } catch (err) {
      setError(mapSupabaseAuthError(err));
      throw err;
    }
  }, []);

  const updatePassword = useCallback(async (newPassword: string) => {
    setError(null);
    try {
      await supabaseUpdatePassword(newPassword);
    } catch (err) {
      setError(mapSupabaseAuthError(err));
      throw err;
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    await loadProfile(user);
  }, [loadProfile, user]);

  const refreshSession = useCallback(async (): Promise<boolean> => {
    const next = await supabaseRefreshSession();
    setSession(next);
    setUser(next?.user ?? null);
    await loadProfile(next?.user ?? null);
    return isSupabaseUserEmailVerified(next?.user ?? null);
  }, [loadProfile]);

  const signOut = useCallback(async () => {
    await supabaseSignOut();
    setSession(null);
    setUser(null);
    setProfile(null);
    setError(null);
  }, []);

  const value = useMemo<SupabaseAuthContextValue>(
    () => ({
      configured,
      ready,
      session,
      user,
      profile,
      emailVerified: isSupabaseUserEmailVerified(user),
      isActive: isActiveAccount(profile),
      isSuperAdminUser: isSuperAdmin(profile),
      isHeadPastorUser: isHeadPastor(profile),
      bypassesAdminAccessPassword: canBypassAdminAccessPassword(profile),
      error,
      notice,
      clearError,
      clearNotice,
      signInWithEmail,
      signUpWithEmail,
      signInWithGoogle,
      resendVerification,
      sendPasswordReset,
      updatePassword,
      refreshProfile,
      refreshSession,
      signOut,
    }),
    [
      configured,
      ready,
      session,
      user,
      profile,
      error,
      notice,
      clearError,
      clearNotice,
      signInWithEmail,
      signUpWithEmail,
      signInWithGoogle,
      resendVerification,
      sendPasswordReset,
      updatePassword,
      refreshProfile,
      refreshSession,
      signOut,
    ]
  );

  return <SupabaseAuthContext.Provider value={value}>{children}</SupabaseAuthContext.Provider>;
}

export function useSupabaseAuth(): SupabaseAuthContextValue {
  const ctx = useContext(SupabaseAuthContext);
  if (!ctx) {
    throw new Error('useSupabaseAuth must be used inside SupabaseAuthProvider.');
  }
  return ctx;
}
