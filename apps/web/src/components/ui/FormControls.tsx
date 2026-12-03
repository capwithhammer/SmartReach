import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

const BASE_CONTROL_CLASS =
  'w-full rounded-lg border border-[#E2E8F0] bg-white text-sm text-[#111827] placeholder:text-slate-400 transition-colors duration-150 focus:border-[#10B981] focus:outline-none focus:ring-2 focus:ring-[#10B981]/20 disabled:bg-slate-50 disabled:text-slate-400';

export function FieldLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="block text-xs font-semibold text-[#111827] mb-1.5">
      {children}
    </label>
  );
}

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`h-10 px-3 ${BASE_CONTROL_CLASS} ${className}`} {...props} />;
}

export function Select({
  className = '',
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`h-10 px-3 ${BASE_CONTROL_CLASS} ${className}`} {...props}>
      {children}
    </select>
  );
}

export function Textarea({
  className = '',
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`p-3 ${BASE_CONTROL_CLASS} ${className}`} {...props} />;
}
