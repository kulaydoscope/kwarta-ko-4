import { useId } from 'react';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  sm: 'h-7 w-7',
  md: 'h-9 w-9',
  lg: 'h-11 w-11',
};

export function BrandMark({ size = 'md', className = '' }: BrandMarkProps) {
  const gradId = useId();
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`${SIZE_MAP[size]} shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={gradId} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#136A4D" />
          <stop offset="100%" stopColor="#093628" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${gradId})`} />
      <circle cx="49" cy="17" r="20" stroke="#F6F4EE" strokeOpacity="0.1" strokeWidth="1" />
      <circle cx="49" cy="17" r="12" stroke="#F6F4EE" strokeOpacity="0.08" strokeWidth="1" />
      <path d="M18 19H23.5V45H18V19Z" fill="#F6F4EE" />
      <path d="M26 32L39.5 19H46.5L33 32L46.5 45H39.5L26 32Z" fill="#F6F4EE" />
      <path d="M26 24.5H31L26 29.5V24.5Z" fill="#9EE6CB" />
    </svg>
  );
}
