import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Clock, LogOut, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import { CHURCH_NAME, CHURCH_TAGLINE } from '../../lib/constants';
import { formatTimestamp } from '../../lib/utils';
import type { UserProfile } from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';
import { GLC_EASE } from '../ui/MotionPrimitives';

interface PendingAccessScreenProps {
  profile: UserProfile;
  onSignOut: () => Promise<void>;
  onCheckStatus?: () => Promise<void>;
}

export function PendingAccessScreen({
  profile,
  onSignOut,
  onCheckStatus,
}: PendingAccessScreenProps) {
  const isSuspended = profile.accountStatus === 'suspended';
  const isRejected = profile.accountStatus === 'rejected';
  const prefersReduced = useReducedMotion();
  const [checking, setChecking] = useState(false);

  const handleCheckStatus = async () => {
    if (!onCheckStatus) return;
    setChecking(true);
    try {
      await onCheckStatus();
    } finally {
      setChecking(false);
    }
  };

  const statusLabel = isSuspended
    ? 'Suspended'
    : isRejected
    ? 'Not Approved'
    : 'Awaiting Approval';

  const statusColorClass = isSuspended || isRejected
    ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
    : 'text-[#8A6100] dark:text-[#FEBF29]';

  const iconContainerClass = isSuspended || isRejected
    ? 'bg-[#FEF2F2] dark:bg-[#991B1B]/25 text-[#B91C1C] dark:text-[#FCA5A5]'
    : 'bg-[#FFF8E3] dark:bg-[#FEBF29]/15 text-[#8A6100] dark:text-[#FEBF29]';

  const reasonText = isRejected
    ? profile.rejectionReason
    : isSuspended
    ? profile.suspendedReason
    : '';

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
        {/* GraceLove Chapel Brand Accent Strip */}
        <div className="h-1.5 w-full bg-[#06602B] relative">
          <div className="h-full w-1/3 bg-[#FEBF29]" />
        </div>

        <div className="p-8 text-center">
          <div
            className={`mx-auto mb-5 h-12 w-12 rounded-xl flex items-center justify-center ${iconContainerClass}`}
          >
            {isSuspended ? (
              <ShieldAlert className="h-6 w-6" />
            ) : isRejected ? (
              <XCircle className="h-6 w-6" />
            ) : (
              <Clock className="h-6 w-6" />
            )}
          </div>

          <h1 className="text-xl font-bold tracking-[-0.02em] text-[#172B18] dark:text-[#EFF6F1]">
            {isSuspended
              ? 'Account Access Suspended'
              : isRejected
              ? 'Account Request Not Approved'
              : 'Welcome to GraceLove Chapel'}
          </h1>

          <p className="mt-2.5 text-sm text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">
            {isSuspended
              ? `Your access to the ${CHURCH_NAME} Church Management System has been suspended. Please contact your branch administrator or church headquarters if you believe this is an error.`
              : isRejected
              ? `Thank you for registering with the ${CHURCH_NAME} Church Management System. Your access request was not approved at this time. Please reach out to your Branch Pastor or church administrator if you need assistance.`
              : `Your account is awaiting approval. An administrator will review your request and assign your role and branch before you can access the church management system.`}
          </p>

          {!isSuspended && !isRejected && (
            <div className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#ECF4EF] dark:bg-[#06602B]/25 border border-[#06602B]/20 dark:border-[#199E4E]/40 px-3.5 py-2 text-xs font-medium text-[#06602B] dark:text-[#5EE094]">
              <span className="h-2 w-2 rounded-full bg-[#FEBF29] animate-pulse" />
              Pending administrator review — updates automatically when approved
            </div>
          )}

          {reasonText && (
            <div className="mt-4 rounded-lg bg-[#FEF2F2] dark:bg-[#991B1B]/25 border border-[#FECACA] dark:border-[#F87171]/40 px-4 py-3 text-left text-xs text-[#991B1B] dark:text-[#FCA5A5]">
              <p className="font-semibold mb-0.5">Administrator Note</p>
              <p className="leading-relaxed">{reasonText}</p>
            </div>
          )}

          <div className="mt-6 border-t border-[#E2E8E2] dark:border-[#20372A] pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-left text-xs">
            <div>
              <p className="text-[#64748B] dark:text-[#9BB0A3]">Account Name</p>
              <p className="mt-1 font-semibold text-[#172B18] dark:text-[#EFF6F1] truncate" title={profile.displayName}>
                {profile.displayName}
              </p>
            </div>
            <div>
              <p className="text-[#64748B] dark:text-[#9BB0A3]">Account Status</p>
              <p className={`mt-1 font-semibold ${statusColorClass}`}>
                {statusLabel}
              </p>
            </div>
            <div>
              <p className="text-[#64748B] dark:text-[#9BB0A3]">Email Address</p>
              <p className="mt-1 font-medium text-[#172B18] dark:text-[#EFF6F1] truncate" title={profile.email}>
                {profile.email}
              </p>
            </div>
            <div>
              <p className="text-[#64748B] dark:text-[#9BB0A3]">Registered On</p>
              <p className="mt-1 font-medium text-[#172B18] dark:text-[#EFF6F1] tabular-nums">
                {formatTimestamp(profile.createdAt) || 'Just now'}
              </p>
            </div>
          </div>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
            {onCheckStatus && (
              <Button
                variant="primary"
                onClick={() => void handleCheckStatus()}
                loading={checking}
              >
                <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
                Check Status / Refresh
              </Button>
            )}
            <Button variant="outline" onClick={() => void onSignOut()}>
              <LogOut className="h-4 w-4" />
              Sign Out
            </Button>
          </div>
        </div>
      </motion.main>

      <footer className="text-center text-xs text-[#64748B] dark:text-[#9BB0A3]">
        {CHURCH_NAME} · {CHURCH_TAGLINE}
      </footer>
    </div>
  );
}
