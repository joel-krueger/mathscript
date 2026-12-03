import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { loginSchema } from '@mathscript/shared';
import { afterSignInPath, useLogin } from '../auth/auth';
import { FormError, TextField } from '../components/TextField';
import { errorsFromApi, fieldErrorsFromIssues, type FieldErrors } from '../lib/forms';

/** T2.9: teacher and parent sign-in. */
export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const login = useLogin();
  const [values, setValues] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const parsed = loginSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrorsFromIssues(parsed.error.issues));
      return;
    }
    setErrors({});
    login.mutate(parsed.data, {
      onSuccess: ({ auth }) => {
        if (auth) navigate(afterSignInPath(auth, location.state?.from), { replace: true });
      },
      onError: (err) => {
        const { fields, form } = errorsFromApi(err);
        setErrors(fields);
        setFormError(form);
      },
    });
  }

  return (
    <section className="mx-auto max-w-md rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
      <h2 className="text-2xl font-bold text-slate-800">Sign in</h2>
      <p className="mt-1 text-slate-600">For teachers and parents.</p>
      <form className="mt-6 space-y-4" onSubmit={onSubmit} noValidate>
        <FormError message={formError} />
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          value={values.email}
          onChange={(e) => setValues({ ...values, email: e.target.value })}
          error={errors.email}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          value={values.password}
          onChange={(e) => setValues({ ...values, password: e.target.value })}
          error={errors.password}
        />
        <button
          type="submit"
          disabled={login.isPending}
          className="w-full rounded-xl bg-indigo-600 px-4 py-3 text-lg font-semibold text-white hover:bg-indigo-700 focus:ring-4 focus:ring-indigo-300 focus:outline-none disabled:opacity-60"
        >
          {login.isPending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p className="mt-4 text-sm">
        <Link to="/forgot-password" className="font-semibold text-indigo-600 hover:underline">
          Forgot your password?
        </Link>
      </p>
      <p className="mt-4 text-sm text-slate-600">
        New here?{' '}
        <Link to="/register" className="font-semibold text-indigo-600 hover:underline">
          Create an account
        </Link>
      </p>
      <p className="mt-2 text-sm text-slate-600">
        Are you a student?{' '}
        <Link to="/student/login" className="font-semibold text-indigo-600 hover:underline">
          Student sign-in
        </Link>
      </p>
    </section>
  );
}
