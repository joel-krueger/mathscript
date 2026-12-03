import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { emailSchema, newPasswordSchema } from '@mathscript/shared';
import { FormError, TextField } from '../components/TextField';
import { Notice } from '../components/ui';
import { errorsFromApi } from '../lib/forms';
import { usePasswordResetConfirm, usePasswordResetRequest } from './api';

const panel = 'mx-auto max-w-md rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-200';
const submitClass =
  'w-full rounded-xl bg-indigo-600 px-4 py-3 text-lg font-semibold text-white hover:bg-indigo-700 focus:ring-4 focus:ring-indigo-300 focus:outline-none disabled:opacity-60';
const linkClass = 'font-semibold text-indigo-600 hover:underline';

/** T12.3: ask for a reset link. The answer is the same whether or not the email has an account. */
export function ForgotPasswordPage() {
  const request = usePasswordResetRequest();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string>();
  const [formError, setFormError] = useState<string>();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setError(undefined);
    request.mutate(parsed.data, { onError: (err) => setFormError(errorsFromApi(err).form) });
  }

  return (
    <section className={panel}>
      <h2 className="text-2xl font-bold text-slate-800">Reset your password</h2>
      {request.isSuccess ? (
        <div className="mt-6 space-y-4">
          <Notice>
            If there’s an account for {email.trim()}, we’ve emailed it a link. The link works for 30
            minutes.
          </Notice>
          <p className="text-sm text-slate-600">
            No email? Check your spam folder, or{' '}
            <button type="button" className={linkClass} onClick={() => request.reset()}>
              try again
            </button>
            .
          </p>
        </div>
      ) : (
        <form className="mt-6 space-y-4" onSubmit={onSubmit} noValidate>
          <p className="text-slate-600">Enter your email and we’ll send you a link.</p>
          <FormError message={formError} />
          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={error}
          />
          <button type="submit" disabled={request.isPending} className={submitClass}>
            {request.isPending ? 'Sending…' : 'Email me a link'}
          </button>
        </form>
      )}
      <p className="mt-6 text-sm text-slate-600">
        <Link to="/login" className={linkClass}>
          Back to sign in
        </Link>
      </p>
    </section>
  );
}

/** T12.3: the page the emailed link opens (`/reset-password?token=…`). */
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const confirm = usePasswordResetConfirm();
  const [values, setValues] = useState({ password: '', again: '' });
  const [errors, setErrors] = useState<{ password?: string; again?: string }>({});
  const [formError, setFormError] = useState<string>();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const parsed = newPasswordSchema.safeParse(values.password);
    if (!parsed.success) {
      setErrors({ password: parsed.error.issues[0]?.message });
      return;
    }
    if (values.again !== values.password) {
      setErrors({ again: 'The passwords don’t match' });
      return;
    }
    setErrors({});
    confirm.mutate(
      { token, password: parsed.data },
      { onError: (err) => setFormError(errorsFromApi(err).form) },
    );
  }

  if (!token) {
    return (
      <section className={panel}>
        <h2 className="text-2xl font-bold text-slate-800">Reset your password</h2>
        <p className="mt-4 text-slate-600">
          This link is missing its code.{' '}
          <Link to="/forgot-password" className={linkClass}>
            Ask for a new link
          </Link>
          .
        </p>
      </section>
    );
  }

  return (
    <section className={panel}>
      <h2 className="text-2xl font-bold text-slate-800">Choose a new password</h2>
      {confirm.isSuccess ? (
        <div className="mt-6 space-y-4">
          <Notice>Your password has been changed. You’ve been signed out everywhere.</Notice>
          <Link to="/login" className={linkClass}>
            Sign in
          </Link>
        </div>
      ) : (
        <form className="mt-6 space-y-4" onSubmit={onSubmit} noValidate>
          <FormError message={formError} />
          {formError ? (
            <p className="text-sm">
              <Link to="/forgot-password" className={linkClass}>
                Ask for a new link
              </Link>
            </p>
          ) : null}
          <TextField
            label="New password"
            type="password"
            autoComplete="new-password"
            hint="At least 10 characters"
            value={values.password}
            onChange={(e) => setValues({ ...values, password: e.target.value })}
            error={errors.password}
          />
          <TextField
            label="Type it again"
            type="password"
            autoComplete="new-password"
            value={values.again}
            onChange={(e) => setValues({ ...values, again: e.target.value })}
            error={errors.again}
          />
          <button type="submit" disabled={confirm.isPending} className={submitClass}>
            {confirm.isPending ? 'Saving…' : 'Save new password'}
          </button>
        </form>
      )}
    </section>
  );
}
