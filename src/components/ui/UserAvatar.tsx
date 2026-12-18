import { AVATAR_STYLES, type AvatarStyle } from '../../shared/types.ts';

interface UserAvatarProps {
  name: string;
  styleId?: AvatarStyle;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-16 w-16 text-xl',
};

function computeInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'K';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function UserAvatar({ name, styleId = 'obsidian', size = 'md', className = '' }: UserAvatarProps) {
  const preset = AVATAR_STYLES.find((s) => s.id === styleId) ?? AVATAR_STYLES[0];
  const initials = computeInitials(name);

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-medium tracking-tight ring-1 ring-inset ring-white/15 transition-colors duration-200 ${SIZE_CLASSES[size]} ${className}`}
      style={{ backgroundColor: preset.bg, color: preset.fg }}
    >
      {initials}
    </span>
  );
}
