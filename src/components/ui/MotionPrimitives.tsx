import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion, useReducedMotion, type Transition, type Variants } from 'framer-motion';
import { cn } from '../../lib/utils';

export const GLC_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

export const GLC_TIMING = {
  fast: 0.16,
  page: 0.22,
  panel: 0.26,
  count: 420,
} as const;

export const GLC_SPRING: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 34,
  mass: 0.9,
};

export const GLC_VARIANTS = {
  fadeIn: {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { duration: GLC_TIMING.fast, ease: GLC_EASE } },
    exit: { opacity: 0, transition: { duration: 0.14, ease: GLC_EASE } },
  } satisfies Variants,
  slideUp: {
    hidden: { opacity: 0, y: 8 },
    visible: { opacity: 1, y: 0, transition: { duration: GLC_TIMING.page, ease: GLC_EASE } },
    exit: { opacity: 0, y: -4, transition: { duration: 0.14, ease: GLC_EASE } },
  } satisfies Variants,
  slideDown: {
    hidden: { opacity: 0, y: -6 },
    visible: { opacity: 1, y: 0, transition: { duration: GLC_TIMING.fast, ease: GLC_EASE } },
    exit: { opacity: 0, y: -4, transition: { duration: 0.12, ease: GLC_EASE } },
  } satisfies Variants,
  scaleIn: {
    hidden: { opacity: 0, scale: 0.97, y: 8 },
    visible: { opacity: 1, scale: 1, y: 0, transition: { duration: GLC_TIMING.page, ease: GLC_EASE } },
    exit: { opacity: 0, scale: 0.98, y: 4, transition: { duration: 0.15, ease: GLC_EASE } },
  } satisfies Variants,
  staggerContainer: {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: { staggerChildren: 0.045, delayChildren: 0.02 },
    },
  } satisfies Variants,
  staggerItem: {
    hidden: { opacity: 0, y: 6 },
    visible: { opacity: 1, y: 0, transition: { duration: GLC_TIMING.page, ease: GLC_EASE } },
  } satisfies Variants,
};

interface PageTransitionProps {
  transitionKey: string;
  children: ReactNode;
  className?: string;
}

export function PageTransition({ transitionKey, children, className }: PageTransitionProps) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      key={transitionKey}
      initial={{ opacity: 0, y: 7 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: GLC_TIMING.page, ease: GLC_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

interface AnimatedNumberProps {
  value: number;
  formatter?: (val: number) => string;
  className?: string;
}

export function AnimatedNumber({ value, formatter, className }: AnimatedNumberProps) {
  const prefersReduced = useReducedMotion();
  const prevValueRef = useRef<number>(prefersReduced ? value : 0);
  const [display, setDisplay] = useState<number>(prefersReduced ? value : 0);

  useEffect(() => {
    if (prefersReduced) {
      prevValueRef.current = value;
      setDisplay(value);
      return;
    }

    const from = prevValueRef.current;
    if (from === value) {
      setDisplay(value);
      return;
    }

    const start = performance.now();
    const duration = GLC_TIMING.count;
    let rafId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = from + (value - from) * eased;
      setDisplay(progress < 1 ? (formatter ? next : Math.round(next)) : value);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevValueRef.current = value;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, formatter, prefersReduced]);

  return (
    <span className={cn('tabular-nums', className)}>
      {formatter ? formatter(display) : Math.round(display)}
    </span>
  );
}

interface FadeInProps {
  children: ReactNode;
  delay?: number;
  className?: string;
}

export function FadeIn({ children, delay = 0, className }: FadeInProps) {
  const prefersReduced = useReducedMotion();
  if (prefersReduced) return <div className={className}>{children}</div>;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: GLC_TIMING.panel, delay, ease: GLC_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className }: SkeletonProps) {
  return <div aria-hidden="true" className={cn('glc-shimmer rounded-lg', className)} />;
}

export function SkeletonTable({ rows = 4 }: { rows?: number }) {
  return (
    <div className="p-6 space-y-3" role="status" aria-label="Loading records">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}
