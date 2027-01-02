import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { useSupabaseAuth } from '../../contexts/SupabaseAuthContext';
import { CHURCH_ID, CHURCH_NAME, CHURCH_TAGLINE, ROLE_DEFINITIONS } from '../../lib/constants';
import { supabaseGetAccessToken } from '../../lib/supabaseAuthAdapter';
import type { UserProfile } from '../../types/chms';
import { LoginScreen } from './LoginScreen';
import { PendingAccessScreen } from './PendingAccessScreen';
import { VerifyEmailScreen } from './VerifyEmailScreen';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';
import { LoadingScreen } from '../ui/LoadingScreen';

interface SessionCheckResponse {
  ok: boolean;
  user?: {
    uid: string;
    email: string;
    name: string;
    emailVerified: boolean;
    authProvider: 'firebase' | 'supabase';
  };
  access?: {
    role: string;
    accountStatus: string;
    branchIds: string[];
    departmentIds?: string[];
  };
  bypassesAdminAccessPassword?: boolean;
  error?: string;
}

function getRoleDisplayLabel(roleId: string): string {
  return ROLE_DEFINITIONS.find((r) => r.id === roleId)?.label || roleId.replace(/_/g, ' ');
}

function RecoveryPasswordScreen({
  onUpdatePassword,
  onDone,
}: {
  onUpdatePassword: (newPassword: string) => Promise<void>;
  onDone: () => void;
}) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updated, setUpdated] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await onUpdatePassword(password);
      setUpdated(true);
    } catch {
      setError('Could not update your password. The reset link may have expired.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7F5] dark:bg-[#08100B] glc-dot-pattern flex flex-col justify-between p-6">
      <header className="max-w-4xl w-full mx-auto flex items-center justify-between">
        <div className="rounded-xl dark:bg-white/95 dark:px-2.5 dark:py-1">
          <BrandLogo size="sm" />
        </div>
      </header>

      <main
        className="max-w-md w-full mx-auto my-auto bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-8"
        style={{ boxShadow: 'var(--glc-shadow-hover)' }}
      >
        <div className="mx-auto mb-5 h-12 w-12 rounded-xl flex items-center justify-center bg-[#ECF4EF] dark:bg-[#06602B]/25 text-[#06602B] dark:text-[#5EE094]">
          <KeyRound className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold text-center text-[#172B18] dark:text-[#EFF6F1]">
          {updated ? 'Password updated' : 'Set a new password'}
        </h1>
        <p className="mt-2 text-sm text-center text-[#64748B] dark:text-[#9BB0A3]">
          {updated
            ? 'Your account password has been updated. You can now continue to the portal.'
            : 'Choose a strong password of at least 8 characters for your GraceLove Chapel account.'}
        </p>

        {updated ? (
          <div className="mt-6">
            <Button variant="primary" size="lg" className="w-full" onClick={onDone}>
              Continue to portal
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-[#FECACA] dark:border-[#F87171]/40 bg-[#FEF2F2] dark:bg-[#991B1B]/25 px-4 py-3 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                {error}
              </div>
            )}

            <div>
              <label
                htmlFor="recovery-password"
                className="block text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] mb-1.5"
              >
                New password
              </label>
              <div className="relative">
                <input
                  id="recovery-password"
                  type={show ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                  className="w-full h-10 rounded-lg border border-[#D4DDD5] dark:border-[#254031] bg-white dark:bg-[#0C1510] pl-3.5 pr-10 text-sm text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/30 focus:border-[#06602B]"
                />
                <button
                  type="button"
                  onClick={() => setShow((prev) => !prev)}
                  aria-label={show ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] dark:text-[#9BB0A3] cursor-pointer"
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="recovery-confirm"
                className="block text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] mb-1.5"
              >
                Confirm new password
              </label>
              <input
                id="recovery-confirm"
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                disabled={submitting}
                className="w-full h-10 rounded-lg border border-[#D4DDD5] dark:border-[#254031] bg-white dark:bg-[#0C1510] px-3.5 text-sm text-[#172B18] dark:text-[#EFF6F1] focus:outline-none focus:ring-2 focus:ring-[#06602B]/30 focus:border-[#06602B]"
              />
            </div>

            <Button type="submit" variant="primary" size="lg" loading={submitting} className="w-full">
              {submitting ? 'Updating password…' : 'Update password'}
            </Button>
          </form>
        )}
      </main>

      <footer className="text-center text-xs text-[#64748B] dark:text-[#9BB0A3]">
        {CHURCH_NAME} · {CHURCH_TAGLINE}
      </footer>
    </div>
  );
}

/**
 * Dual-auth portal gate mounted only when VITE_AUTH_PROVIDER=supabase.
 * Allows end-to-end testing of Supabase Auth, email verification, password reset,
 * Google OAuth, role separation, and server-side token verification while keeping
 * Firebase intact for instant rollback.
 */
export function SupabasePortalGate() {
  const {
    configured,
    ready,
    user,
    profile,
    emailVerified,
    isActive,
    isSuperAdminUser,
    isHeadPastorUser,
    bypassesAdminAccessPassword,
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
  } = useSupabaseAuth();

  const [recoveryCleared, setRecoveryCleared] = useState(false);
  const [testingApi, setTestingApi] = useState(false);
  const [apiResult, setApiResult] = useState<SessionCheckResponse | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  const isRecoveryMode = useMemo(() => {
    if (typeof window === 'undefined' || recoveryCleared) return false;
    const sp = new URLSearchParams(window.location.search);
    return sp.get('authMode') === 'recovery';
  }, [recoveryCleared]);

  const handleClearRecovery = () => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('authMode');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
    setRecoveryCleared(true);
  };

  const handleVerifyBackendSession = async () => {
    setTestingApi(true);
    setApiError(null);
    setApiResult(null);
    try {
      const token = await supabaseGetAccessToken();
      if (!token) {
        setApiError('No active session token available. Please sign in again.');
        return;
      }
      const res = await fetch('/api/auth/session', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = (await res.json()) as SessionCheckResponse;
      if (!res.ok || !data.ok) {
        setApiError(data.error || `Server returned HTTP ${res.status}.`);
        return;
      }
      setApiResult(data);
    } catch {
      setApiError('Network error while contacting the backend verification endpoint.');
    } finally {
      setTestingApi(false);
    }
  };

  if (!configured) {
    return (
      <div className="min-h-screen bg-[#F5F7F5] dark:bg-[#08100B] glc-dot-pattern flex items-center justify-center p-6">
        <div
          className="max-w-lg w-full bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-8 space-y-4"
          style={{ boxShadow: 'var(--glc-shadow-hover)' }}
        >
          <BrandLogo size="sm" />
          <div className="flex items-center gap-2.5 text-[#B45309] dark:text-[#FEBF29]">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <h1 className="text-lg font-bold">Supabase configuration required</h1>
          </div>
          <p className="text-sm text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
            The portal is set to use Supabase sign-in, but neither{' '}
            <code className="font-mono text-xs bg-[#F1F5F2] dark:bg-[#17281E] px-1.5 py-0.5 rounded">
              VITE_SUPABASE_URL
            </code>{' '}
            /{' '}
            <code className="font-mono text-xs bg-[#F1F5F2] dark:bg-[#17281E] px-1.5 py-0.5 rounded">
              VITE_SUPABASE_ANON_KEY
            </code>{' '}
            nor Vercel integration variables{' '}
            <code className="font-mono text-xs bg-[#F1F5F2] dark:bg-[#17281E] px-1.5 py-0.5 rounded">
              NEXT_PUBLIC_SUPABASE_URL
            </code>{' '}
            /{' '}
            <code className="font-mono text-xs bg-[#F1F5F2] dark:bg-[#17281E] px-1.5 py-0.5 rounded">
              NEXT_PUBLIC_SUPABASE_ANON_KEY
            </code>{' '}
            were found in this build.
          </p>
        </div>
      </div>
    );
  }

  if (!ready) {
    return <LoadingScreen />;
  }

  if (isRecoveryMode && user) {
    return (
      <RecoveryPasswordScreen
        onUpdatePassword={updatePassword}
        onDone={handleClearRecovery}
      />
    );
  }

  if (!user) {
    return (
      <LoginScreen
        onGoogleSignIn={signInWithGoogle}
        onEmailSignIn={signInWithEmail}
        onEmailSignUp={signUpWithEmail}
        onPasswordReset={async (email) => {
          try {
            await sendPasswordReset(email);
            return true;
          } catch {
            return false;
          }
        }}
        onClearError={() => {
          clearError();
          clearNotice();
        }}
        errorMessage={error}
        noticeMessage={notice}
      />
    );
  }

  if (!emailVerified) {
    return (
      <VerifyEmailScreen
        email={user.email || ''}
        onRefreshVerification={refreshSession}
        onResendVerification={async () => {
          await resendVerification(user.email);
        }}
        onSignOut={signOut}
      />
    );
  }

  if (!profile || !isActive) {
    const fallbackProfile: UserProfile = profile || {
      uid: user.id,
      churchId: CHURCH_ID,
      displayName:
        (user.user_metadata?.full_name as string | undefined) ||
        (user.user_metadata?.name as string | undefined) ||
        user.email?.split('@')[0] ||
        'Member',
      email: user.email || '',
      photoURL: (user.user_metadata?.avatar_url as string | undefined) || '',
      role: 'general_member',
      accountStatus: 'pending',
      branchIds: [],
      departmentIds: [],
      canView: false,
      canCreate: false,
      canEdit: false,
      canApprove: false,
      canExport: false,
      canArchive: false,
      createdAt: user.created_at || null,
      updatedAt: user.updated_at || null,
    };

    return (
      <PendingAccessScreen
        profile={fallbackProfile}
        onSignOut={signOut}
        onCheckStatus={refreshProfile}
      />
    );
  }

  const branchSummary =
    profile.branchIds.length > 0 ? profile.branchIds.join(', ') : 'All branches (HQ scope)';

  return (
    <div className="min-h-screen bg-[#F5F7F5] dark:bg-[#08100B] glc-dot-pattern flex flex-col">
      <header className="border-b border-[#E2E8E2] dark:border-[#20372A] bg-white/90 dark:bg-[#0E1812]/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl dark:bg-white/95 dark:px-2.5 dark:py-1">
              <BrandLogo size="sm" />
            </div>
            <span className="hidden sm:inline text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">
              Sign-In Verification Workspace
            </span>
          </div>
          <Button variant="outline" size="sm" onClick={() => void signOut()}>
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </Button>
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto px-6 py-10 space-y-6 flex-1">
        <section
          className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-6 sm:p-8"
          style={{ boxShadow: 'var(--glc-shadow-hover)' }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#06602B] dark:text-[#5EE094]">
                <CheckCircle2 className="h-4 w-4" />
                Signed in and verified
              </div>
              <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#172B18] dark:text-[#EFF6F1]">
                Welcome, {profile.displayName}
              </h1>
              <p className="text-sm text-[#64748B] dark:text-[#9BB0A3]">
                {profile.email}
              </p>
            </div>
            <Button
              variant="primary"
              size="md"
              onClick={() => void handleVerifyBackendSession()}
              loading={testingApi}
            >
              <RefreshCw className={`h-4 w-4 ${testingApi ? 'animate-spin' : ''}`} />
              Verify server session
            </Button>
          </div>

          <div className="mt-6 pt-6 border-t border-[#E2E8E2] dark:border-[#20372A] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 text-sm">
            <div>
              <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Assigned Role</p>
              <p className="mt-1 font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                {getRoleDisplayLabel(profile.role)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Account Status</p>
              <p className="mt-1 font-semibold text-[#06602B] dark:text-[#5EE094] capitalize">
                {profile.accountStatus}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Branch Scope</p>
              <p className="mt-1 font-medium text-[#172B18] dark:text-[#EFF6F1] break-words">
                {branchSummary}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3]">Account ID</p>
              <p
                className="mt-1 font-mono text-xs text-[#172B18] dark:text-[#EFF6F1] truncate"
                title={user.id}
              >
                {user.id}
              </p>
            </div>
          </div>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-[#172B18] dark:text-[#EFF6F1]">
              <ShieldCheck className="h-5 w-5 text-[#06602B] dark:text-[#5EE094]" />
              <h2 className="text-base font-bold">Role &amp; Admin Access Policy</h2>
            </div>
            <dl className="space-y-3 text-sm">
              <div className="flex items-center justify-between gap-4 border-b border-[#E2E8E2] dark:border-[#20372A] pb-2.5">
                <dt className="text-[#64748B] dark:text-[#9BB0A3]">Super Administrator</dt>
                <dd className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  {isSuperAdminUser ? 'Yes' : 'No'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-[#E2E8E2] dark:border-[#20372A] pb-2.5">
                <dt className="text-[#64748B] dark:text-[#9BB0A3]">Head Pastor (separate role)</dt>
                <dd className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  {isHeadPastorUser ? 'Yes' : 'No'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-[#64748B] dark:text-[#9BB0A3]">Admin Access password bypass</dt>
                <dd className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">
                  {bypassesAdminAccessPassword ? 'Bypass allowed' : 'Password required'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-[#172B18] dark:text-[#EFF6F1]">
              <ShieldOff className="h-5 w-5 text-[#06602B] dark:text-[#5EE094]" />
              <h2 className="text-base font-bold">Server Token Check</h2>
            </div>

            {apiError && (
              <div
                role="alert"
                className="rounded-lg border border-[#FECACA] dark:border-[#F87171]/40 bg-[#FEF2F2] dark:bg-[#991B1B]/25 px-4 py-3 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                {apiError}
              </div>
            )}

            {apiResult?.ok && apiResult.access && apiResult.user ? (
              <div className="rounded-lg border border-[#06602B]/25 dark:border-[#199E4E]/40 bg-[#ECF4EF] dark:bg-[#06602B]/20 px-4 py-3 text-sm space-y-1.5 text-[#172B18] dark:text-[#EFF6F1]">
                <p className="font-semibold text-[#06602B] dark:text-[#5EE094]">
                  Backend accepted your session token.
                </p>
                <p className="text-xs">
                  Provider: <span className="font-mono">{apiResult.user.authProvider}</span> ·
                  Verified: <span className="font-semibold">{apiResult.user.emailVerified ? 'Yes' : 'No'}</span>
                </p>
                <p className="text-xs">
                  Server role:{' '}
                  <span className="font-semibold">{getRoleDisplayLabel(apiResult.access.role)}</span>{' '}
                  · Status: <span className="font-semibold capitalize">{apiResult.access.accountStatus}</span>
                </p>
                <p className="text-xs">
                  Admin Access bypass:{' '}
                  <span className="font-semibold">
                    {apiResult.bypassesAdminAccessPassword ? 'Allowed' : 'Password required'}
                  </span>
                </p>
              </div>
            ) : !apiError ? (
              <p className="text-sm text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
                Click <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1]">Verify server session</span>{' '}
                above to confirm your live access token is accepted and your role is resolved server-side.
              </p>
            ) : null}
          </div>
        </section>

        <section className="rounded-2xl border border-[#E2E8E2] dark:border-[#20372A] bg-white/80 dark:bg-[#101C15]/80 px-6 py-4 text-xs text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
          All existing church records remain safely available in your previous backend during this
          sign-in verification stage. Once every sign-in test passes, module data operations can be
          switched over cleanly. Instant rollback stays available at any time by switching the auth
          provider flag back.
        </section>
      </main>

      <footer className="py-6 text-center text-xs text-[#64748B] dark:text-[#9BB0A3]">
        {CHURCH_NAME} · {CHURCH_TAGLINE}
      </footer>
    </div>
  );
}
