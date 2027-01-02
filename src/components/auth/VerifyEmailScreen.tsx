import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, LogOut, MailCheck, RefreshCw, Send } from 'lucide-react';
import { CHURCH_NAME, CHURCH_TAGLINE } from '../../lib/constants';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';
import { GLC_EASE } from '../ui/MotionPrimitives';

interface VerifyEmailScreenProps {
  email: string;
  onRefreshVerification: () => Promise<boolean>;
  onResendVerification: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const RESEND_COOLDOWN_SECONDS = 30;

export function VerifyEmailScreen({
  email,
  onRefreshVerification,
  onResendVerification,
  onSignOut,
}: VerifyEmailScreenProps) {
  const prefersReduced = useReducedMotion();
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<'info' | 'success' | 'error'>('info');

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const handleCheck = async () => {
    setChecking(true);
    setStatusMessage(null);
    try {
      const verified = await onRefreshVerification();
      if (!verified) {
        setStatusTone('info');
        setStatusMessage(
          'Your email is not verified yet. Please click the verification link in your inbox (or spam folder), then try again.'
        );
      }
    } catch {
      setStatusTone('error');
      setStatusMessage('Could not check verification status right now. Please try again.');
    } finally {
      setChecking(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0) return;
    setResending(true);
    setStatusMessage(null);
    try {
      await onResendVerification();
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setStatusTone('success');
      setStatusMessage(`A fresh verification link has been sent to ${email}.`);
    } catch {
      setStatusTone('error');
      setStatusMessage('Could not resend the verification email right now. Please wait a moment and try again.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7F5] dark:bg-[#08100B] glc-dot-pattern flex flex-col justify-between p-6">
      <header className="max-w-4xl w-full mx-auto flex items-center justify-between">
        <div className="rounded-xl dark:bg-white/95 dark:px-2.5 dark:py-1">
          <BrandLogo size="sm" />
        </div>
        <Button variant="outline" size="sm" onClick={() => void onSignOut()}>
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </Button>
      </header>

      <motion.main
        initial={prefersReduced ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, ease: GLC_EASE }}
        className="max-w-lg w-full mx-auto my-auto bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl overflow-hidden"
        style={{ boxShadow: 'var(--glc-shadow-hover)' }}
      >
        <div className="h-1.5 w-full bg-[#06602B] relative">
          <div className="h-full w-1/3 bg-[#FEBF29]" />
        </div>

        <div className="p-8 text-center">
          <div className="mx-auto mb-5 h-12 w-12 rounded-xl flex items-center justify-center bg-[#ECF4EF] dark:bg-[#06602B]/25 text-[#06602B] dark:text-[#5EE094]">
            <MailCheck className="h-6 w-6" />
          </div>

          <h1 className="text-xl font-bold tracking-[-0.02em] text-[#172B18] dark:text-[#EFF6F1]">
            Verify your email address
          </h1>

          <p className="mt-2.5 text-sm text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
            We sent a verification link to{' '}
            <span className="font-semibold text-[#172B18] dark:text-[#EFF6F1] break-all">
              {email}
            </span>
            . Click that link to confirm your account and continue to the {CHURCH_NAME} Church Management System.
          </p>

          {statusMessage && (
            <div
              role="status"
              className={`mt-5 rounded-lg border px-4 py-3 text-left text-xs leading-relaxed ${
                statusTone === 'error'
                  ? 'border-[#FECACA] dark:border-[#F87171]/40 bg-[#FEF2F2] dark:bg-[#991B1B]/25 text-[#B91C1C] dark:text-[#FCA5A5]'
                  : statusTone === 'success'
                  ? 'border-[#06602B]/25 dark:border-[#199E4E]/40 bg-[#ECF4EF] dark:bg-[#06602B]/25 text-[#06602B] dark:text-[#5EE094]'
                  : 'border-[#FEBF29]/40 bg-[#FFF8E3] dark:bg-[#FEBF29]/15 text-[#8A6100] dark:text-[#FEBF29]'
              }`}
            >
              {statusMessage}
            </div>
          )}

          <div className="mt-7 flex flex-col gap-2.5">
            <Button
              variant="primary"
              size="lg"
              onClick={() => void handleCheck()}
              loading={checking}
              className="w-full"
            >
              {checking ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              I&apos;ve verified my email
            </Button>

            <Button
              variant="outline"
              size="lg"
              onClick={() => void handleResend()}
              disabled={resending || cooldown > 0}
              className="w-full"
            >
              <Send className="h-4 w-4" />
              {cooldown > 0
                ? `Resend link in ${cooldown}s`
                : resending
                ? 'Sending link…'
                : 'Resend verification email'}
            </Button>
          </div>

          <p className="mt-6 text-xs text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
            Didn&apos;t see the email? Check your spam or junk folder. Once verified, new accounts start as pending until an administrator assigns a role and branch.
          </p>
        </div>
      </motion.main>

      <footer className="text-center text-xs text-[#64748B] dark:text-[#9BB0A3]">
        {CHURCH_NAME} · {CHURCH_TAGLINE}
      </footer>
    </div>
  );
}
