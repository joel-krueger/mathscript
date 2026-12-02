import { useId, type InputHTMLAttributes } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'className'> & {
  label: string;
  error?: string | undefined;
  hint?: string;
  /** Large, kid-friendly styling for the student pages. */
  variant?: 'md' | 'xl';
};

/** A labelled input with an accessible error message (aria-invalid + aria-describedby). */
export function TextField({ label, error, hint, variant = 'md', ...input }: Props) {
  const id = useId();
  const messageId = `${id}-message`;
  const big = variant === 'xl';
  return (
    <div>
      <label
        htmlFor={id}
        className={`block font-medium text-slate-700 ${big ? 'text-xl' : 'text-sm'}`}
      >
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? messageId : undefined}
        className={`mt-1 block w-full rounded-xl border bg-white text-slate-900 shadow-sm focus:ring-4 focus:outline-none ${
          error
            ? 'border-red-400 focus:ring-red-200'
            : 'border-slate-300 focus:border-indigo-500 focus:ring-indigo-200'
        } ${big ? 'px-5 py-4 text-3xl tracking-widest' : 'px-3 py-2 text-base'}`}
        {...input}
      />
      {error ? (
        <p id={messageId} className={`mt-1 text-red-600 ${big ? 'text-lg' : 'text-sm'}`}>
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="mt-1 text-sm text-slate-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function FormError({ message }: { message?: string | undefined }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-700">
      {message}
    </p>
  );
}
