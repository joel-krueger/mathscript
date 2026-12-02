import { useId, type ButtonHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';

const BUTTON_STYLES = {
  primary: 'bg-indigo-600 text-white hover:bg-indigo-700 focus:ring-indigo-300 disabled:opacity-60',
  secondary:
    'bg-white text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50 focus:ring-indigo-200 disabled:opacity-60',
  danger: 'bg-white text-red-700 ring-1 ring-red-200 hover:bg-red-50 focus:ring-red-200',
  quiet: 'text-slate-600 hover:bg-slate-100 focus:ring-slate-200',
} as const;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof BUTTON_STYLES;
  size?: 'sm' | 'md';
};

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  const sizing = size === 'sm' ? 'px-3 py-1.5 text-sm' : 'px-4 py-2.5';
  return (
    <button
      type={type}
      className={`rounded-xl font-semibold focus:ring-4 focus:outline-none ${sizing} ${BUTTON_STYLES[variant]} ${className}`}
      {...props}
    />
  );
}

/** Classes for a react-router <Link> that looks like a secondary button. */
export const linkButtonClass =
  'inline-block rounded-xl bg-white px-4 py-2.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50 focus:ring-4 focus:ring-indigo-200 focus:outline-none';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 ${className}`}>
      {children}
    </section>
  );
}

type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'className'> & {
  label: string;
  error?: string | undefined;
  options: { value: string; label: string }[];
};

export function SelectField({ label, error, options, ...select }: SelectProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 shadow-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-200 focus:outline-none"
        {...select}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <p role="status" className="text-slate-500">
      {label}
    </p>
  );
}

export function LoadError({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <div role="alert" className="rounded-xl bg-red-50 p-4 text-red-700">
      <p>{error.message}</p>
      {retry ? (
        <button type="button" className="mt-2 font-semibold underline" onClick={retry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

/** A short success/info message, announced to screen readers. */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-emerald-800">
      {children}
    </p>
  );
}
