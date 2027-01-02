import { useRef, useState, type FormEvent } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Building2, Eye, EyeOff, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { CHURCH_NAME, CHURCH_TAGLINE } from '../../lib/constants';
import { validateEmailAuthInput, type AuthFormMode } from '../../lib/authUtils';
import { useInteractionPreferences } from '../../contexts/InteractionPreferencesContext';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';
import { GLC_EASE } from '../ui/MotionPrimitives';

interface LoginScreenProps {
  onGoogleSignIn: () => Promise<void>;
  onEmailSignIn?: (email: string, password: string) => Promise<void>;
  onEmailSignUp?: (email: string, password: string, displayName: string) => Promise<void>;
  onPasswordReset?: (email: string) => Promise<boolean>;
  onClearError?: () => void;
  errorMessage: string | null;
  noticeMessage?: string | null;
}

function GoogleMark() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.3a7.18 7.18 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.6l4 3.1c.95-2.84 3.6-4.95 6.72-4.95Z"
      />
    </svg>
  );
}

const FEATURES = [
  {
    icon: Building2,
    title: 'Dynamic Multi-Branch Directory',
    description:
      'Register new branches directly through the website without editing code or redeploying.',
  },
  {
    icon: ShieldCheck,
    title: 'Role & Branch Access Isolation',
    description:
      'Enforced server-side with Cloud Firestore Security Rules and multi-branch permission assignments.',
  },
  {
    icon: Lock,
    title: 'Data Protection by Design',
    description:
      'Structured with privacy safeguards aligned with Ghana’s Data Protection Act, 2012 (Act 843).',
  },
];

export function LoginScreen({
  onGoogleSignIn,
  onEmailSignIn,
  onEmailSignUp,
  onPasswordReset,
  onClearError,
  errorMessage,
  noticeMessage,
}: LoginScreenProps) {
  const [submitting, setSubmitting] = useState<'google' | 'email' | null>(null);
  const submitLockRef = useRef(false);
  const [mode, setMode] = useState<AuthFormMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [resetSentMessage, setResetSentMessage] = useState<string | null>(null);
  const { themeMode, setThemeMode } = useInteractionPreferences();
  const prefersReduced = useReducedMotion();

  const hasEmailAuth = Boolean(onEmailSignIn && onEmailSignUp && onPasswordReset);
  const activeError = localError || errorMessage;

  const switchMode = (nextMode: AuthFormMode) => {
    setMode(nextMode);
    setLocalError(null);
    setResetSentMessage(null);
    onClearError?.();
  };

  const handleSignIn = async () => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    if (import.meta.env.DEV) {
      console.info('[Auth Debug] LoginScreen.handleSignIn: Google Sign-In button clicked');
    }
    setLocalError(null);
    setResetSentMessage(null);
    setSubmitting('google');
    try {
      await onGoogleSignIn();
    } catch (err) {
      if (import.meta.env.DEV) {
        console.error(
          '[Auth Debug] LoginScreen.handleSignIn failed:',
          err instanceof Error ? err.message : String(err)
        );
      }
      // Error message is surfaced via errorMessage from the auth provider.
    } finally {
      submitLockRef.current = false;
      setSubmitting(null);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!hasEmailAuth || submitLockRef.current) return;

    setLocalError(null);
    setResetSentMessage(null);
    onClearError?.();

    const validationError = validateEmailAuthInput({
      mode,
      email,
      password,
      confirmPassword: mode === 'signup' ? confirmPassword : undefined,
      displayName: mode === 'signup' ? displayName : undefined,
    });
    if (validationError) {
      setLocalError(validationError);
      return;
    }

    submitLockRef.current = true;
    setSubmitting('email');
    try {
      if (mode === 'signin' && onEmailSignIn) {
        await onEmailSignIn(email, password);
      } else if (mode === 'signup' && onEmailSignUp) {
        await onEmailSignUp(email, password, displayName);
      } else if (mode === 'reset' && onPasswordReset) {
        const sent = await onPasswordReset(email);
        if (sent) {
          setResetSentMessage(
            `Password reset link sent to ${email.trim().toLowerCase()}. Check your inbox and spam folder.`
          );
        }
      }
    } catch {
      // Error message is surfaced via errorMessage from the auth provider.
    } finally {
      submitLockRef.current = false;
      setSubmitting(null);
    }
  };

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-[#F5F7F5] dark:bg-[#08100B]">
      {/* Left Brand & Institutional Panel */}
      <aside className="hidden lg:flex lg:col-span-6 xl:col-span-7 bg-[#06602B] text-white flex-col justify-between p-12 xl:p-16 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-0 opacity-[0.06] pointer-events-none"
          style={{
            backgroundImage:
              'linear-gradient(to right, #FFFFFF 1px, transparent 1px), linear-gradient(to bottom, #FFFFFF 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-40 -right-40 h-96 w-96 rounded-full border-[36px] border-[#FEBF29]/10 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -top-24 -left-24 h-64 w-64 rounded-full bg-[#FEBF29]/[0.05] pointer-events-none"
        />

        <motion.div
          initial={prefersReduced ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, ease: GLC_EASE }}
          className="relative z-10"
        >
          <div className="inline-flex items-center bg-white rounded-xl px-5 py-2.5 shadow-sm">
            <BrandLogo size="lg" />
          </div>
        </motion.div>

        <div className="relative z-10 max-w-xl py-10">
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, delay: 0.06, ease: GLC_EASE }}
          >
            <div className="inline-block h-1 w-12 bg-[#FEBF29] mb-6 rounded-full" aria-hidden="true" />
            <h1
              className="text-3xl xl:text-[42px] font-bold tracking-[-0.03em] leading-[1.12] text-white"
              style={{ textWrap: 'balance' }}
            >
              Unified Multi-Branch Church Management
            </h1>
            <p className="mt-4 text-base text-white/85 leading-relaxed">
              {CHURCH_TAGLINE}. A secure administrative website uniting headquarters
              oversight with independent operations for Duase Branch, KNUST Branch,
              and every future GraceLove Chapel branch.
            </p>
          </motion.div>

          <dl className="mt-10 grid grid-cols-1 gap-5 border-t border-white/15 pt-8">
            {FEATURES.map((feat, idx) => {
              const Icon = feat.icon;
              return (
                <motion.div
                  key={feat.title}
                  initial={prefersReduced ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.36,
                    delay: 0.14 + idx * 0.06,
                    ease: GLC_EASE,
                  }}
                  className="flex items-start gap-3.5"
                >
                  <div className="mt-0.5 h-9 w-9 rounded-lg bg-white/10 text-[#FEBF29] flex items-center justify-center shrink-0">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <dt className="text-sm font-semibold text-white">{feat.title}</dt>
                    <dd className="mt-0.5 text-sm text-white/75 leading-relaxed">
                      {feat.description}
                    </dd>
                  </div>
                </motion.div>
              );
            })}
          </dl>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-white/70 border-t border-white/15 pt-5">
          <span>{CHURCH_NAME} Administration Portal</span>
          <span>Currency: Ghana Cedi (GH₵)</span>
        </div>
      </aside>

      {/* Right Authentication Panel */}
      <main className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between p-4 sm:p-10 lg:p-12 glc-dot-pattern">
        <div className="flex items-center justify-between gap-3">
          <div className="lg:hidden rounded-xl dark:bg-white/95 dark:px-2.5 dark:py-1 shrink-0">
            <BrandLogo size="sm" className="w-[120px] sm:w-36" />
          </div>
          <span className="hidden sm:inline text-xs font-medium text-[#64748B] dark:text-[#9BB0A3] lg:mr-auto whitespace-nowrap">
            Authorized Personnel Portal
          </span>
          <div
            role="group"
            aria-label="Theme mode"
            className="glc-liquid-chip h-9 p-0.5 rounded-full inline-flex items-center gap-0.5 shrink-0"
          >
            <button
              type="button"
              onClick={() => setThemeMode('light')}
              aria-label="Light mode"
              aria-pressed={themeMode === 'light'}
              className={`h-8 w-8 rounded-full inline-flex items-center justify-center transition-all cursor-pointer ${
                themeMode === 'light'
                  ? 'bg-[#FEBF29] text-[#172B18] shadow-xs'
                  : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#FEBF29]'
              }`}
            >
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setThemeMode('dark')}
              aria-label="Dark mode"
              aria-pressed={themeMode === 'dark'}
              className={`h-8 w-8 rounded-full inline-flex items-center justify-center transition-all cursor-pointer ${
                themeMode === 'dark'
                  ? 'bg-[#06602B] text-[#FEBF29] ring-1 ring-[#FEBF29]/55 shadow-xs'
                  : 'text-[#64748B] hover:text-[#06602B]'
              }`}
            >
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <motion.div
          initial={prefersReduced ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, delay: 0.04, ease: GLC_EASE }}
          className="w-full max-w-md mx-auto my-auto py-8"
        >
          <div
            className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-5 sm:p-8"
            style={{ boxShadow: 'var(--glc-shadow-hover)' }}
          >
            <div className="hidden lg:inline-flex justify-start mb-4 -ml-2 rounded-xl dark:bg-white/95 dark:px-3 dark:py-1.5">
              <BrandLogo size="md" />
            </div>

            <h2 className="text-2xl font-bold tracking-[-0.02em] text-[#172B18] dark:text-[#EFF6F1]">
              {mode === 'signup'
                ? 'Create an account'
                : mode === 'reset'
                ? 'Reset password'
                : 'Sign in to continue'}
            </h2>
            <p className="mt-2 text-sm text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
              {mode === 'signup'
                ? `Register with your email address to request access to the ${CHURCH_NAME} Church Management System.`
                : mode === 'reset'
                ? 'Enter the email address for your account and we will send you a password reset link.'
                : `Sign in with your email and password or Google account to access the ${CHURCH_NAME} Church Management System.`}
            </p>

            {hasEmailAuth && mode !== 'reset' && (
              <div
                role="tablist"
                aria-label="Account access mode"
                className="mt-5 grid grid-cols-2 rounded-lg bg-[#F1F5F2] dark:bg-[#0B140F] p-1 border border-[#E2E8E2] dark:border-[#20372A]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signin'}
                  onClick={() => switchMode('signin')}
                  className={`h-8 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'signin'
                      ? 'bg-white dark:bg-[#17281E] text-[#172B18] dark:text-[#EFF6F1] shadow-xs'
                      : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  onClick={() => switchMode('signup')}
                  className={`h-8 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'signup'
                      ? 'bg-white dark:bg-[#17281E] text-[#172B18] dark:text-[#EFF6F1] shadow-xs'
                      : 'text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1]'
                  }`}
                >
                  Create account
                </button>
              </div>
            )}

            {activeError && (
              <div
                role="alert"
                className="mt-5 rounded-lg border border-[#FECACA] dark:border-[#F87171]/40 bg-[#FEF2F2] dark:bg-[#991B1B]/25 px-4 py-3 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                {activeError}
              </div>
            )}

            {(resetSentMessage || noticeMessage) && (
              <div
                role="status"
                className="mt-5 rounded-lg border border-[#06602B]/25 dark:border-[#199E4E]/40 bg-[#ECF4EF] dark:bg-[#06602B]/25 px-4 py-3 text-sm text-[#06602B] dark:text-[#5EE094]"
              >
                {resetSentMessage || noticeMessage}
              </div>
            )}

            {hasEmailAuth && (
              <form onSubmit={(e) => void handleEmailSubmit(e)} className="mt-5 space-y-3.5" noValidate>
                {mode === 'signup' && (
                  <div>
                    <label
                      htmlFor="auth-full-name"
                      className="block text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] mb-1.5"
                    >
                      Full name
                    </label>
                    <input
                      id="auth-full-name"
                      type="text"
                      autoComplete="name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Kwame Mensah"
                      disabled={submitting !== null}
                      className="w-full h-10 rounded-lg border border-[#D4DDD5] dark:border-[#254031] bg-white dark:bg-[#0C1510] px-3.5 text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#06602B]/30 focus:border-[#06602B]"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] mb-1.5"
                  >
                    Email address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    disabled={submitting !== null}
                    className="w-full h-10 rounded-lg border border-[#D4DDD5] dark:border-[#254031] bg-white dark:bg-[#0C1510] px-3.5 text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#06602B]/30 focus:border-[#06602B]"
                  />
                </div>

                {mode !== 'reset' && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="auth-password"
                        className="block text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1]"
                      >
                        Password
                      </label>
                      {mode === 'signin' && (
                        <button
                          type="button"
                          onClick={() => switchMode('reset')}
                          className="text-xs font-medium text-[#06602B] dark:text-[#5EE094] hover:underline cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
                        disabled={submitting !== null}
                        className="w-full h-10 rounded-lg border border-[#D4DDD5] dark:border-[#254031] bg-white dark:bg-[#0C1510] pl-3.5 pr-10 text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#06602B]/30 focus:border-[#06602B]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                )}

                {mode === 'signup' && (
                  <div>
                    <label
                      htmlFor="auth-confirm-password"
                      className="block text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] mb-1.5"
                    >
                      Confirm password
                    </label>
                    <input
                      id="auth-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      disabled={submitting !== null}
                      className="w-full h-10 rounded-lg border border-[#D4DDD5] dark:border-[#254031] bg-white dark:bg-[#0C1510] px-3.5 text-sm text-[#172B18] dark:text-[#EFF6F1] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#06602B]/30 focus:border-[#06602B]"
                    />
                  </div>
                )}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={submitting !== null}
                  loading={submitting === 'email'}
                  className="w-full h-11 font-semibold"
                >
                  {mode === 'signup'
                    ? submitting === 'email'
                      ? 'Creating account…'
                      : 'Create account'
                    : mode === 'reset'
                    ? submitting === 'email'
                      ? 'Sending reset link…'
                      : 'Send reset link'
                    : submitting === 'email'
                    ? 'Signing in…'
                    : 'Sign in with email'}
                </Button>

                {mode === 'reset' && (
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="w-full text-center text-xs font-medium text-[#64748B] dark:text-[#9BB0A3] hover:text-[#172B18] dark:hover:text-[#EFF6F1] cursor-pointer pt-1"
                  >
                    Back to sign in
                  </button>
                )}
              </form>
            )}

            {mode !== 'reset' && (
              <>
                {hasEmailAuth && (
                  <div className="my-5 flex items-center gap-3 text-[11px] font-medium uppercase tracking-wider text-[#64748B] dark:text-[#9BB0A3]">
                    <span className="h-px flex-1 bg-[#E2E8E2] dark:bg-[#20372A]" aria-hidden="true" />
                    <span>Or</span>
                    <span className="h-px flex-1 bg-[#E2E8E2] dark:bg-[#20372A]" aria-hidden="true" />
                  </div>
                )}

                <div className={hasEmailAuth ? '' : 'mt-7'}>
                  <Button
                    variant="outline"
                    size="lg"
                    onClick={handleSignIn}
                    disabled={submitting !== null}
                    className="w-full h-11 font-medium"
                  >
                    <GoogleMark />
                    <span>{submitting === 'google' ? 'Signing in…' : 'Sign in with Google'}</span>
                  </Button>
                </div>
              </>
            )}

            <div className="mt-6 pt-5 border-t border-[#E2E8E2] dark:border-[#20372A] space-y-2.5 text-xs text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
              <p>
                New accounts are registered with pending status until a headquarters
                administrator assigns an authorized role and branch scope.
              </p>
              <p>
                Administrative changes are recorded in an immutable audit log for
                accountability across all branches.
              </p>
            </div>
          </div>

          <div className="mt-6 text-center text-xs text-[#64748B] dark:text-[#9BB0A3] space-y-1">
            <p className="lg:hidden font-medium text-[#172B18] dark:text-[#EFF6F1]">{CHURCH_TAGLINE}</p>
            <p>Initial Branches: Duase Branch · KNUST Branch</p>
          </div>
        </motion.div>

        <footer className="flex flex-col sm:flex-row items-center justify-center lg:justify-between gap-2 text-xs text-[#64748B] dark:text-[#9BB0A3]">
          <div className="flex items-center gap-3">
            <a href="/privacy" className="hover:underline">
              Privacy Policy
            </a>
            <span aria-hidden="true">·</span>
            <a href="/terms" className="hover:underline">
              Terms of Service
            </a>
          </div>
          <span>© {new Date().getFullYear()} {CHURCH_NAME}. All rights reserved.</span>
        </footer>
      </main>
    </div>
  );
}
