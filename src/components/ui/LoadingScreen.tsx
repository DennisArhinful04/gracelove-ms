import { motion, useReducedMotion } from 'framer-motion';
import { CHURCH_TAGLINE } from '../../lib/constants';
import { BrandLogo } from './BrandLogo';
import { GLC_EASE } from './MotionPrimitives';

interface LoadingScreenProps {
  label?: string;
}

export function LoadingScreen({
  label = 'Preparing GraceLove Chapel workspace…',
}: LoadingScreenProps) {
  const prefersReduced = useReducedMotion();

  return (
    <div className="min-h-screen bg-[#F5F7F5] dark:bg-[#08100B] glc-dot-pattern flex flex-col items-center justify-center p-6">
      <motion.div
        initial={prefersReduced ? false : { opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.3, ease: GLC_EASE }}
        className="flex flex-col items-center max-w-sm text-center"
      >
        <div
          className="bg-white dark:bg-[#101C15] border border-[#E2E8E2] dark:border-[#20372A] rounded-2xl px-8 py-6 mb-5"
          style={{ boxShadow: 'var(--glc-shadow-card)' }}
        >
          <BrandLogo size="lg" />
        </div>
        <p className="text-sm font-medium text-[#172B18] dark:text-[#EFF6F1]">{label}</p>
        <p className="mt-1 text-xs text-[#64748B] dark:text-[#9BB0A3]">{CHURCH_TAGLINE}</p>
        <div className="mt-5 w-48 h-1 bg-[#E2E8E2] dark:bg-[#20372A] rounded-full overflow-hidden">
          {prefersReduced ? (
            <div className="h-full w-2/3 bg-[#06602B] dark:bg-[#FEBF29] rounded-full" />
          ) : (
            <motion.div
              className="h-full w-2/5 bg-[#06602B] dark:bg-[#FEBF29] rounded-full"
              animate={{ x: ['-40%', '190%'] }}
              transition={{ duration: 1.35, repeat: Infinity, ease: 'easeInOut' }}
            />
          )}
        </div>
      </motion.div>
    </div>
  );
}
