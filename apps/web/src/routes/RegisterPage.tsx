import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { PASSWORD_MIN_LENGTH, TEACHER_TERMS, registerSchema } from '@mathscript/shared';
import { afterSignInPath, useRegister } from '../auth/auth';
import { FormError, TextField } from '../components/TextField';
import { errorsFromApi, fieldErrorsFromIssues, type FieldErrors } from '../lib/forms';

type Values = {
  role: 'teacher' | 'parent';
  displayName: string;
  email: string;
  password: string;
  acceptedTerms: boolean;
};

/** T2.9: teacher and parent sign-up. Teachers confirm the school-authorization terms. */
export function RegisterPage() {
  const navigate = useNavigate();
  const register = useRegister();
  const [values, setValues] = useState<Values>({
    role: 'teacher',
    displayName: '',
    email: '',
    password: '',
    acceptedTerms: false,
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();
  const set = (patch: Partial<Values>) => setValues((v) => ({ ...v, ...patch }));

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const input = {
      ...values,
      acceptedTerms: values.role === 'teacher' ? values.acceptedTerms : undefined,
    };
    const parsed = registerSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(fieldErrorsFromIssues(parsed.error.issues));
      return;
    }
    setErrors({});
    register.mutate(parsed.data, {
      onSuccess: ({ auth }) => {
        if (auth) navigate(afterSignInPath(auth, undefined), { replace: true });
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
      <h2 className="text-2xl font-bold text-slate-800">Create an account</h2>
      <form className="mt-6 space-y-4" onSubmit={onSubmit} noValidate>
        <FormError message={formError} />
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">I am a…</legend>
          <div className="mt-2 flex gap-3">
            {(['teacher', 'parent'] as const).map((role) => (
              <label
                key={role}
                className={`flex-1 cursor-pointer rounded-xl border px-4 py-3 text-center font-semibold capitalize ${
                  values.role === role
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                    : 'border-slate-300 text-slate-700'
                }`}
              >
                <input
                  type="radio"
                  name="role"
                  value={role}
                  checked={values.role === role}
                  onChange={() => set({ role })}
                  className="sr-only"
                />
                {role}
              </label>
            ))}
          </div>
        </fieldset>
        <TextField
          label="Your name"
          autoComplete="name"
          value={values.displayName}
          onChange={(e) => set({ displayName: e.target.value })}
          error={errors.displayName}
          hint={values.role === 'teacher' ? 'Shown to parents, e.g. “Ms. Rivera”.' : undefined}
        />
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          value={values.email}
          onChange={(e) => set({ email: e.target.value })}
          error={errors.email}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="new-password"
          value={values.password}
          onChange={(e) => set({ password: e.target.value })}
          error={errors.password}
          hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}
        />
        {values.role === 'teacher' ? (
          <div>
            <label className="flex items-start gap-3 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={values.acceptedTerms}
                onChange={(e) => set({ acceptedTerms: e.target.checked })}
                aria-invalid={errors.acceptedTerms ? true : undefined}
                className="mt-1 h-5 w-5 rounded border-slate-300"
              />
              <span>{TEACHER_TERMS.text}</span>
            </label>
            {errors.acceptedTerms ? (
              <p className="mt-1 text-sm text-red-600">{errors.acceptedTerms}</p>
            ) : null}
          </div>
        ) : null}
        <button
          type="submit"
          disabled={register.isPending}
          className="w-full rounded-xl bg-indigo-600 px-4 py-3 text-lg font-semibold text-white hover:bg-indigo-700 focus:ring-4 focus:ring-indigo-300 focus:outline-none disabled:opacity-60"
        >
          {register.isPending ? 'Creating account…' : 'Create account'}
        </button>
      </form>
      <p className="mt-6 text-sm text-slate-600">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-indigo-600 hover:underline">
          Sign in
        </Link>
      </p>
    </section>
  );
}
