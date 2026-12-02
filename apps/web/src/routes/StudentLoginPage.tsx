import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { studentLoginSchema } from '@mathscript/shared';
import { afterSignInPath, useStudentLogin } from '../auth/auth';
import { FormError, TextField } from '../components/TextField';
import { errorsFromApi, fieldErrorsFromIssues, type FieldErrors } from '../lib/forms';
import { readStored, writeStored } from '../lib/storage';

/** The class code is remembered on this device, so kids usually type only their own 4 digits. */
export const CLASS_CODE_STORAGE_KEY = 'mathscript.classCode';

/** T2.10: kid-friendly student sign-in with big inputs and a big button. */
export function StudentLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const login = useStudentLogin();
  // Read once on mount; localStorage may be unavailable (readStored never throws).
  const [remembered] = useState(() => readStored(CLASS_CODE_STORAGE_KEY) ?? '');
  const [classCode, setClassCode] = useState(remembered);
  const [studentCode, setStudentCode] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const parsed = studentLoginSchema.safeParse({ classCode, studentCode });
    if (!parsed.success) {
      setErrors(fieldErrorsFromIssues(parsed.error.issues));
      return;
    }
    setErrors({});
    login.mutate(parsed.data, {
      onSuccess: ({ auth }) => {
        writeStored(CLASS_CODE_STORAGE_KEY, parsed.data.classCode);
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
    <section className="mx-auto max-w-lg rounded-3xl bg-white p-8 shadow-sm ring-1 ring-slate-200 sm:p-10">
      <h2 className="text-center text-4xl font-bold text-indigo-600">Hi there! 👋</h2>
      <p className="mt-2 text-center text-xl text-slate-600">Type your codes to start.</p>
      <form className="mt-8 space-y-6" onSubmit={onSubmit} noValidate>
        <FormError message={formError} />
        <TextField
          variant="xl"
          label="Class code"
          value={classCode}
          onChange={(e) => setClassCode(e.target.value.toUpperCase())}
          error={errors.classCode}
          maxLength={6}
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={!remembered}
        />
        <TextField
          variant="xl"
          label="My code"
          value={studentCode}
          onChange={(e) => setStudentCode(e.target.value.replace(/\D/g, ''))}
          error={errors.studentCode}
          inputMode="numeric"
          maxLength={4}
          autoComplete="off"
          autoFocus={Boolean(remembered)}
        />
        <button
          type="submit"
          disabled={login.isPending}
          className="w-full rounded-2xl bg-emerald-500 px-6 py-5 text-3xl font-bold text-white shadow-sm hover:bg-emerald-600 focus:ring-4 focus:ring-emerald-300 focus:outline-none disabled:opacity-60"
        >
          {login.isPending ? 'One moment…' : 'Let’s go!'}
        </button>
      </form>
      <p className="mt-8 text-center text-slate-500">
        Grown-ups:{' '}
        <Link to="/login" className="font-semibold text-indigo-600 hover:underline">
          sign in here
        </Link>
      </p>
    </section>
  );
}
