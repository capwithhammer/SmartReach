import type { ReactNode } from 'react';

export type BadgeVariant = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

interface BadgeProps {
  variant?: BadgeVariant;
  children: ReactNode;
  className?: string;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-slate-100 text-[#475569] ring-1 ring-slate-200',
  success: 'bg-emerald-50 text-[#047857] ring-1 ring-emerald-200',
  warning: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
  danger: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200',
  info: 'bg-sky-50 text-sky-800 ring-1 ring-sky-200',
};

export function Badge({ variant = 'neutral', children, className = '' }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${VARIANT_CLASSES[variant]} ${className}`}
    >
      {children}
    </span>
  );
}

export function getStatusBadgeVariant(status: string): BadgeVariant {
  switch (status.toLowerCase()) {
    case 'completed':
    case 'delivered':
    case 'up':
    case 'ai':
      return 'success';
    case 'sent':
    case 'sending':
    case 'queued':
      return 'info';
    case 'scheduled':
    case 'paused':
      return 'warning';
    case 'failed':
    case 'bounced':
    case 'complained':
    case 'cancelled':
    case 'down':
      return 'danger';
    default:
      return 'neutral';
  }
}
