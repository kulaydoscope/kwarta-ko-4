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
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`${SIZE_MAP[size]} shrink-0 ${className}`}
    >
      <rect width="64" height="64" rx="16" fill="var(--kk-btn-bg)" />
      <rect
        x="1"
        y="1"
        width="62"
        height="62"
        rx="15"
        stroke="var(--kk-btn-ink)"
        strokeOpacity="0.12"
        strokeWidth="1.25"
      />
      <path d="M19 18.5H24.2V45.5H19V18.5Z" fill="var(--kk-btn-ink)" />
      <path d="M26.8 32L39.8 18.5H46.6L33.4 32L46.6 45.5H39.8L26.8 32Z" fill="var(--kk-btn-ink)" />
      <path d="M26.8 24.4H31.8L26.8 29.5V24.4Z" fill="var(--kk-accent)" />
    </svg>
  );
}
