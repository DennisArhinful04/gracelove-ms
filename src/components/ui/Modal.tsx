import { useEffect, useId, useRef, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { GLC_EASE, GLC_TIMING } from './MotionPrimitives';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'md' | 'lg' | 'xl';
  children: ReactNode;
  footer?: ReactNode;
}

const maxWidths: Record<NonNullable<ModalProps['size']>, string> = {
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'lg',
  children,
  footer,
}: ModalProps) {
  const prefersReduced = useReducedMotion();
  const titleId = useId();
  const surfaceRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  // Keep latest onClose callback without restarting the modal open/focus effect on every parent render
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected && typeof prev.focus === 'function') {
        prev.focus();
      }
    };
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="glc-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReduced ? 0 : GLC_TIMING.fast, ease: GLC_EASE }}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-[#172B18]/45 dark:bg-black/65 backdrop-blur-[3px] no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseRef.current();
          }}
        >
          <motion.div
            ref={surfaceRef}
            key="glc-modal-surface"
            initial={prefersReduced ? false : { opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 6 }}
            transition={{ duration: prefersReduced ? 0 : GLC_TIMING.page, ease: GLC_EASE }}
            className={cn(
              'w-full bg-white dark:bg-[#101C15] rounded-2xl border border-[#E2E8E2] dark:border-[#20372A] flex flex-col max-h-[90dvh] overflow-hidden',
              maxWidths[size]
            )}
            style={{ boxShadow: 'var(--glc-shadow-modal)' }}
          >
            <div className="flex items-start justify-between gap-3 sm:gap-4 px-4 sm:px-6 py-4 sm:py-5 border-b border-[#E2E8E2] dark:border-[#20372A] shrink-0">
              <div className="min-w-0">
                <h2
                  id={titleId}
                  className="text-base sm:text-lg font-semibold tracking-tight text-[#172B18] dark:text-[#EFF6F1] leading-snug break-words"
                >
                  {title}
                </h2>
                {description && (
                  <p className="mt-1 text-xs sm:text-sm text-[#64748B] dark:text-[#9BB0A3] leading-relaxed">{description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close dialog"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#64748B] dark:text-[#9BB0A3] hover:bg-[#F5F7F5] dark:hover:bg-[#182B20] hover:text-[#172B18] dark:hover:text-[#EFF6F1] active:scale-[0.94] transition-all duration-150 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#06602B]/30"
              >
                <X className="h-4 w-4 transition-transform duration-150 hover:rotate-90" />
              </button>
            </div>

            <div className="px-4 sm:px-6 py-4 sm:py-5 overflow-y-auto flex-1 text-[#172B18] dark:text-[#EFF6F1]">{children}</div>

            {footer && (
              <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-t border-[#E2E8E2] dark:border-[#20372A] bg-[#F9FAF9] dark:bg-[#0D1611] flex flex-wrap items-center justify-end gap-2 sm:gap-2.5 shrink-0">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
