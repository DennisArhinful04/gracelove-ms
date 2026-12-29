import { motion, useReducedMotion } from 'framer-motion';
import { Clock, LogOut, ShieldAlert } from 'lucide-react';
import { CHURCH_NAME, CHURCH_TAGLINE } from '../../lib/constants';
import type { UserProfile } from '../../types/chms';
import { BrandLogo } from '../ui/BrandLogo';
import { Button } from '../ui/Button';
import { GLC_EASE } from '../ui/MotionPrimitives';

interface PendingAccessScreenProps {
  profile: UserProfile;
  onSignOut: () => Promise<void>;
}

export function PendingAccessScreen({ profile, onSignOut }: PendingAccessScreenProps) {
  const isSuspended = profile.accountStatus === 'suspended';
  const prefersReduced = useReducedMotion();

  return (
    <div className="min-h-screen bg-[#F5F7F5] glc-dot-pattern flex flex-col justify-between p-6">
      <header className="max-w-4xl w-full mx-auto flex items-center justify-between">
        <BrandLogo size="sm" />
        <Button variant="outline" size="sm" onClick={() => void onSignOut()}>
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </Button>
      </header>

      <motion.main
        initial={prefersReduced ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, ease: GLC_EASE }}
        className="max-w-lg w-full mx-auto my-auto bg-white border border-[#E2E8E2] rounded-2xl p-8 text-center"
        style={{ boxShadow: 'var(--glc-shadow-hover)' }}
      >
        <div
          className={`mx-auto mb-5 h-12 w-12 rounded-xl flex items-center justify-center ${
            isSuspended
              ? 'bg-[#FEF2F2] text-[#B91C1C]'
              : 'bg-[#FFF8E3] text-[#8A6100]'
          }`}
        >
          {isSuspended ? <ShieldAlert className="h-6 w-6" /> : <Clock className="h-6 w-6" />}
        </div>

        <h1 className="text-xl font-bold tracking-[-0.02em] text-[#172B18]">
          {isSuspended ? 'Account Access Suspended' : 'Awaiting Administrator Approval'}
        </h1>
        <p className="mt-2.5 text-sm text-[#64748B] leading-relaxed">
          {isSuspended
            ? `Your access to the ${CHURCH_NAME} Church Management System has been suspended. Please contact your branch administrator or head office if you believe this is an error.`
            : `Welcome, ${profile.displayName}. Your account (${profile.email}) has been registered securely, and is currently pending role and branch assignment by a headquarters administrator.`}
        </p>

        <div className="mt-6 border-t border-[#E2E8E2] pt-5 grid grid-cols-2 gap-4 text-left text-xs">
          <div>
            <p className="text-[#64748B]">Account Status</p>
            <p className="mt-1 font-semibold text-[#172B18] capitalize">
              {profile.accountStatus}
            </p>
          </div>
          <div>
            <p className="text-[#64748B]">Assigned Branches</p>
            <p className="mt-1 font-semibold text-[#172B18] tabular-nums">
              {profile.branchIds.length}
            </p>
          </div>
        </div>

        <div className="mt-7 flex justify-center">
          <Button variant="outline" onClick={() => void onSignOut()}>
            <LogOut className="h-4 w-4" />
            Sign out of portal
          </Button>
        </div>
      </motion.main>

      <footer className="text-center text-xs text-[#64748B]">
        {CHURCH_NAME} · {CHURCH_TAGLINE}
      </footer>
    </div>
  );
}
