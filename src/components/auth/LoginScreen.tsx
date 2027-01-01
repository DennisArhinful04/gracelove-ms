import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Building2, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { CHURCH_NAME, CHURCH_TAGLINE } from '../../lib/constants';
import { useInteractionPreferences } from '../../contexts/InteractionPreferencesContext';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';
import { GLC_EASE } from '../ui/MotionPrimitives';

interface LoginScreenProps {
  onGoogleSignIn: () => Promise<void>;
  errorMessage: string | null;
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

export function LoginScreen({ onGoogleSignIn, errorMessage }: LoginScreenProps) {
  const [submitting, setSubmitting] = useState(false);
  const { themeMode, setThemeMode } = useInteractionPreferences();
  const prefersReduced = useReducedMotion();

  const handleSignIn = async () => {
    setSubmitting(true);
    try {
      await onGoogleSignIn();
    } finally {
      setSubmitting(false);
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
      <main className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between p-6 sm:p-10 lg:p-12 glc-dot-pattern">
        <div className="flex items-center justify-between gap-3">
          <div className="lg:hidden rounded-xl dark:bg-white/95 dark:px-2.5 dark:py-1">
            <BrandLogo size="sm" />
          </div>
          <span className="text-xs font-medium text-[#64748B] dark:text-[#9BB0A3] lg:mr-auto">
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
            className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl p-7 sm:p-9"
            style={{ boxShadow: 'var(--glc-shadow-hover)' }}
          >
            <div className="hidden lg:inline-flex justify-start mb-4 -ml-2 rounded-xl dark:bg-white/95 dark:px-3 dark:py-1.5">
              <BrandLogo size="md" />
            </div>

            <h2 className="text-2xl font-bold tracking-[-0.02em] text-[#172B18] dark:text-[#EFF6F1]">
              Sign in to continue
            </h2>
            <p className="mt-2 text-sm text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
              Use your verified Google account to access the {CHURCH_NAME} Church Management System.
            </p>

            {errorMessage && (
              <div
                role="alert"
                className="mt-5 rounded-lg border border-[#FECACA] dark:border-[#F87171]/40 bg-[#FEF2F2] dark:bg-[#991B1B]/25 px-4 py-3 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                {errorMessage}
              </div>
            )}

            <div className="mt-7">
              <Button
                variant="outline"
                size="lg"
                onClick={handleSignIn}
                disabled={submitting}
                className="w-full h-11 font-medium"
              >
                <GoogleMark />
                <span>{submitting ? 'Signing in…' : 'Sign in with Google'}</span>
              </Button>
            </div>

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

        <footer className="text-center lg:text-right text-xs text-[#64748B] dark:text-[#9BB0A3]">
          © {new Date().getFullYear()} {CHURCH_NAME}. All rights reserved.
        </footer>
      </main>
    </div>
  );
}
