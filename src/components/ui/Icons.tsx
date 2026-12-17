import {
  BookOpen,
  Briefcase,
  Car,
  Coffee,
  Gift,
  Heart,
  Home,
  Laptop,
  Package,
  Plane,
  PlusCircle,
  Repeat,
  Shield,
  ShoppingBasket,
  Smartphone,
  Sparkles,
  Store,
  Tag,
  TrendingUp,
  Utensils,
  Wallet,
  type LucideIcon,
  Zap,
} from 'lucide-react';
import { INSTITUTION_PRESETS } from '../../shared/types.ts';

const ICON_MAP: Record<string, LucideIcon> = {
  tag: Tag,
  briefcase: Briefcase,
  laptop: Laptop,
  store: Store,
  wallet: Wallet,
  'trending-up': TrendingUp,
  'plus-circle': PlusCircle,
  utensils: Utensils,
  'shopping-basket': ShoppingBasket,
  zap: Zap,
  home: Home,
  car: Car,
  package: Package,
  heart: Heart,
  repeat: Repeat,
  sparkles: Sparkles,
  'book-open': BookOpen,
  coffee: Coffee,
  smartphone: Smartphone,
  gift: Gift,
  shield: Shield,
  plane: Plane,
};

export function CategoryIcon({ name, className = 'h-4 w-4' }: { name?: string; className?: string }) {
  const Icon = (name && ICON_MAP[name]) || Tag;
  return <Icon className={className} aria-hidden="true" />;
}

function getInitials(label: string): string {
  const words = label.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'AC';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

/**
 * Clean typographic monogram for Philippine banks/e-wallets and custom accounts.
 * Intentionally avoids approximating official trademarked brand logos.
 */
export function InstitutionMonogram({
  institution,
  name,
  color,
  size = 'md',
}: {
  institution: string;
  name?: string;
  color?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const preset = INSTITUTION_PRESETS.find((p) => p.id.toLowerCase() === institution.toLowerCase());
  const code = preset && preset.id !== 'Custom' ? preset.shortCode : getInitials(name || institution);
  const bg = preset && preset.id !== 'Custom' ? preset.bgColor : color || '#0F6A4B';
  const fg = preset && preset.id !== 'Custom' ? preset.textColor : '#FFFFFF';

  const dims =
    size === 'sm'
      ? 'h-8 w-8 rounded-lg text-[10px]'
      : size === 'lg'
        ? 'h-12 w-12 rounded-2xl text-xs'
        : 'h-10 w-10 rounded-xl text-[11px]';

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center font-semibold tracking-tight ${dims}`}
      style={{ backgroundColor: bg, color: fg }}
    >
      {code}
    </span>
  );
}
