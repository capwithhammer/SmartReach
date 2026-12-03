import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
}

export function Card({ children, className = '', onClick }: CardProps) {
  return (
    <div
      onClick={onClick}
      className={`rounded-xl border border-[#E2E8F0] bg-white shadow-sm ${className}`}
    >
      {children}
    </div>
  );
}

interface CardHeaderProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}

export function CardHeader({ title, subtitle, action }: CardHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4">
      <div>
        <h2 className="text-sm font-semibold text-[#111827]">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-[#475569]">{subtitle}</p>}
      </div>
      {action && <div>{action}</div>}
    </div>
  );
}
