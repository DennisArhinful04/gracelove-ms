import { useState } from 'react';
import { CHURCH_NAME, OFFICIAL_LOGO_PATH } from '../../lib/constants';
import { cn } from '../../lib/utils';

interface BrandLogoProps {
  src?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const sizeMap: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'w-28 aspect-[3.1/1]',
  sm: 'w-36 aspect-[3.1/1]',
  md: 'w-44 aspect-[3.1/1]',
  lg: 'w-56 aspect-[3.1/1]',
  xl: 'w-72 aspect-[3.1/1]',
};

/**
 * Displays the official GraceLove Chapel logo unchanged without recoloring,
 * redesigning, or distorting its proportions.
 */
export function BrandLogo({ src, size = 'md', className }: BrandLogoProps) {
  const [failed, setFailed] = useState(false);
  const resolvedSrc = src?.trim() || OFFICIAL_LOGO_PATH;

  if (failed) {
    return (
      <span
        className={cn(
          'inline-flex items-center font-bold tracking-tight text-[#06602B] dark:text-[#5EE094] whitespace-nowrap',
          size === 'xs' || size === 'sm' ? 'text-base' : 'text-xl',
          className
        )}
      >
        {CHURCH_NAME}
      </span>
    );
  }

  return (
    <span
      className={cn(
        'glc-logo-frame shrink-0 select-none dark:bg-white/95 dark:rounded-xl dark:px-2',
        sizeMap[size],
        className
      )}
    >
      <img
        src={resolvedSrc}
        alt={`${CHURCH_NAME} official logo`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="pointer-events-none"
      />
    </span>
  );
}
