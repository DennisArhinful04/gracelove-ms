import type { ButtonHTMLAttributes, MouseEvent } from 'react';
import { Loader2 } from 'lucide-react';
import {
  markHapticEventHandled,
  triggerHapticDetailed,
  type HapticType,
} from '../../lib/haptics';
import { cn } from '../../lib/utils';

type ButtonVariant = 'primary' | 'gold' | 'outline' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  haptic?: HapticType | false;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'glc-liquid-btn glc-liquid-btn-primary hover:-translate-y-[1px] hover:scale-[1.015] active:translate-y-0 active:scale-[0.97] focus-visible:ring-[#06602B]/35',
  gold:
    'glc-liquid-btn glc-liquid-btn-gold hover:-translate-y-[1px] hover:scale-[1.015] active:translate-y-0 active:scale-[0.97] focus-visible:ring-[#FEBF29]/55 font-semibold',
  outline:
    'glc-liquid-btn glc-liquid-btn-outline hover:-translate-y-[0.5px] hover:scale-[1.01] active:translate-y-0 active:scale-[0.975] focus-visible:ring-[#06602B]/25',
  ghost:
    'bg-transparent text-[#172B18] dark:text-[#ECF5EF] border border-transparent hover:bg-[#ECF4EF]/80 dark:hover:bg-[#193022] hover:backdrop-blur-md hover:text-[#06602B] dark:hover:text-[#FEBF29] active:scale-[0.975] focus-visible:ring-[#06602B]/25',
  danger:
    'glc-liquid-btn glc-liquid-btn-danger hover:-translate-y-[0.5px] active:translate-y-0 active:scale-[0.975] focus-visible:ring-[#B91C1C]/25',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-xs gap-1.5 rounded-full',
  md: 'h-10 px-4.5 text-[13px] gap-2 rounded-full',
  lg: 'h-11 px-5.5 text-sm gap-2 rounded-full',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  haptic,
  className,
  type = 'button',
  disabled,
  onClick,
  children,
  ...props
}: ButtonProps) {
  const isDisabled = Boolean(disabled || loading);
  const resolvedHaptic: HapticType | false =
    haptic !== undefined
      ? haptic
      : variant === 'danger'
      ? 'warning'
      : 'light';

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (!isDisabled) {
      markHapticEventHandled(e.nativeEvent);
      if (resolvedHaptic) {
        triggerHapticDetailed(resolvedHaptic, {
          target: e.currentTarget,
          event: e.nativeEvent,
        });
      }
    }
    onClick?.(e);
  };

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      onClick={handleClick}
      className={cn(
        'inline-flex items-center justify-center font-semibold tracking-[-0.005em] whitespace-nowrap shrink-0 transition-[transform,background,border-color,color,box-shadow] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] focus-visible:outline-none focus-visible:ring-3 disabled:opacity-55 disabled:pointer-events-none disabled:transform-none cursor-pointer select-none',
        variantClasses[variant],
        sizeClasses[size],
        className
      )}
      {...props}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}
