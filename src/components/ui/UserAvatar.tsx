import { useEffect, useState } from 'react';
import {
  buildOptimizedImageKitAvatarUrl,
  getAvatarTone,
  getInitials,
} from '../../lib/avatarUtils';
import { cn } from '../../lib/utils';

export type UserAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<UserAvatarSize, string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-[11px]',
  md: 'h-10 w-10 text-xs',
  lg: 'h-14 w-14 text-base',
  xl: 'h-20 w-20 text-xl',
};

const PIXEL_DIMENSIONS: Record<UserAvatarSize, number> = {
  xs: 48,
  sm: 64,
  md: 80,
  lg: 112,
  xl: 160,
};

interface UserAvatarProps {
  src?: string | null;
  name?: string | null;
  seed?: string | null;
  size?: UserAvatarSize;
  ring?: 'none' | 'green' | 'gold' | 'white';
  className?: string;
}

export function UserAvatar({
  src,
  name,
  seed,
  size = 'md',
  ring = 'none',
  className,
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const safeSrc = !imgFailed
    ? buildOptimizedImageKitAvatarUrl(src, PIXEL_DIMENSIONS[size])
    : null;
  const initials = getInitials(name);
  const tone = getAvatarTone(seed || name || 'gracelove');

  const ringClass =
    ring === 'green'
      ? 'ring-2 ring-[#06602B]/30 dark:ring-[#5EE094]/40'
      : ring === 'gold'
      ? 'ring-2 ring-[#FEBF29]'
      : ring === 'white'
      ? 'ring-2 ring-white dark:ring-[#101C15]'
      : '';

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full overflow-hidden font-semibold select-none',
        SIZE_CLASSES[size],
        ringClass,
        className
      )}
      style={safeSrc ? undefined : { backgroundColor: tone.bg, color: tone.fg }}
      aria-label={name ? `${name} avatar` : 'User avatar'}
    >
      {safeSrc ? (
        <img
          src={safeSrc}
          alt={name || 'Profile photo'}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover object-center"
        />
      ) : (
        <span aria-hidden="true">{initials}</span>
      )}
    </span>
  );
}
