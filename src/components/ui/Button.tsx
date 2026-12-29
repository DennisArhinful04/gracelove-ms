import type { ButtonHTMLAttributes, MouseEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { triggerHaptic, type HapticType } from '../../lib/haptics';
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
    'bg-[#06602B] text-white border border-[#06602B] shadow-[0_1px_2px_rgba(6,96,43,0.2)] hover:bg-[#054E23] hover:border-[#054E23] hover:-translate-y-[0.5px] hover:scale-[1.01] active:translate-y-0 active:scale-[0.98] focus-visible:ring-[#06602B]/35',
  gold:
    'bg-[#FEBF29] text-[#172B18] border border-[#FEBF29] shadow-[0_1px_2px_rgba(23,43,24,0.08)] hover:bg-[#E5AA1E] hover:border-[#E5AA1E] hover:-translate-y-[0.5px] hover:scale-[1.01] active:translate-y-0 active:scale-[0.98] focus-visible:ring-[#FEBF29]/55 font-semibold',
  outline:
    'bg-white text-[#172B18] border border-[#E2E8E2] shadow-[0_1px_2px_rgba(23,43,24,0.03)] hover:bg-[#F5F7F5] hover:border-[#CDD7CD] hover:scale-[1.01] active:translate-y-0 active:scale-[0.98] focus-visible:ring-[#06602B]/25',
  ghost:
    'bg-transparent text-[#172B18] border border-transparent hover:bg-[#ECF4EF] hover:text-[#06602B] active:scale-[0.98] focus-visible:ring-[#06602B]/25',
  danger:
    'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] hover:bg-[#FEE2E2] hover:border-[#FCA5A5] active:scale-[0.98] focus-visible:ring-[#B91C1C]/25',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-9 px-3 text-xs gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-sm gap-2 rounded-lg',
  lg: 'h-11 px-5 text-sm gap-2 rounded-[10px]',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  haptic = false,
  className,
  type = 'button',
  disabled,
  onClick,
  children,
  ...props
}: ButtonProps) {
  const isDisabled = Boolean(disabled || loading);

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (!isDisabled && haptic) {
      triggerHaptic(haptic);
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
        'inline-flex items-center justify-center font-medium whitespace-nowrap shrink-0 transition-[transform,background-color,border-color,color,box-shadow] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] focus-visible:outline-none focus-visible:ring-3 disabled:opacity-55 disabled:pointer-events-none disabled:transform-none cursor-pointer select-none',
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
