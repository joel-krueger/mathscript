import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { createClassSchema, gradeLabel, type ClassSummary } from '@mathscript/shared';
import { useAuth } from '../../auth/auth';
import { useClasses, useCreateClass } from '../../classes/api';
import { FormError, TextField } from '../../components/TextField';
import {
  Button,
  Card,
  LoadError,
  Loading,
  SelectField,
  linkButtonClass,
} from '../../components/ui';
import { errorsFromApi, fieldErrorsFromIssues, type FieldErrors } from '../../lib/forms';
import { GRADE_OPTIONS, browserTimeZone, timeZoneOptions } from '../../classes/options';

/** T3.6: the teacher's classes and a form to create one. */
export function TeacherHome() {
  const { auth } = useAuth();
  const name = auth?.kind === 'user' ? auth.user.displayName : '';
  const classes = useClasses();
  const [creating, setCreating] = useState(false);

  const all = classes.data?.classes ?? [];
  const active = all.filter((c) => !c.archivedAt);
  const archived = all.filter((c) => c.archivedAt);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold text-slate-800">Welcome, {name}</h2>
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/results" className={linkButtonClass}>
            Enter paper results
          </Link>
          {!creating && classes.isSuccess ? (
            <Button onClick={() => setCreating(true)}>New class</Button>
          ) : null}
        </div>
      </div>

      {creating || (classes.isSuccess && all.length === 0) ? (
        <CreateClassForm
          firstClass={all.length === 0}
          onDone={() => setCreating(false)}
          onCancel={all.length ? () => setCreating(false) : undefined}
        />
      ) : null}

      {classes.isPending ? <Loading /> : null}
      {classes.error ? <LoadError error={classes.error} retry={() => classes.refetch()} /> : null}

      {active.length ? (
        <ul className="grid gap-4 sm:grid-cols-2" aria-label="Your classes">
          {active.map((c) => (
            <ClassCard key={c.id} cls={c} />
          ))}
        </ul>
      ) : null}

      {archived.length ? (
        <details className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <summary className="cursor-pointer font-semibold text-slate-700">
            Archived classes ({archived.length})
          </summary>
          <ul className="mt-3 space-y-2">
            {archived.map((c) => (
              <li key={c.id}>
                <Link to={`/teacher/classes/${c.id}`} className="text-indigo-700 hover:underline">
                  {c.name}
                </Link>{' '}
                <span className="text-sm text-slate-500">· {gradeLabel(c.gradeLevel)}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function ClassCard({ cls }: { cls: ClassSummary }) {
  return (
    <li>
      <Link
        to={`/teacher/classes/${cls.id}`}
        className="block rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 hover:ring-indigo-300 focus:ring-4 focus:ring-indigo-200 focus:outline-none"
      >
        <h3 className="text-lg font-bold text-slate-800">{cls.name}</h3>
        <p className="text-sm text-slate-500">
          {gradeLabel(cls.gradeLevel)} · {cls.studentCount}{' '}
          {cls.studentCount === 1 ? 'student' : 'students'}
        </p>
        <p className="mt-3 text-sm text-slate-600">
          Class code{' '}
          <span className="font-mono text-lg font-bold tracking-widest text-indigo-700">
            {cls.classCode}
          </span>
        </p>
      </Link>
    </li>
  );
}

function CreateClassForm({
  firstClass,
  onDone,
  onCancel,
}: {
  firstClass: boolean;
  onDone: () => void;
  onCancel?: (() => void) | undefined;
}) {
  const create = useCreateClass();
  const [values, setValues] = useState({ name: '', gradeLevel: '3', timezone: browserTimeZone() });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const parsed = createClassSchema.safeParse({
      ...values,
      gradeLevel: Number(values.gradeLevel),
    });
    if (!parsed.success) {
      setErrors(fieldErrorsFromIssues(parsed.error.issues));
      return;
    }
    setErrors({});
    create.mutate(parsed.data, {
      onSuccess: () => {
        setValues((v) => ({ ...v, name: '' }));
        onDone();
      },
      onError: (err) => {
        const { fields, form } = errorsFromApi(err);
        setErrors(fields);
        setFormError(form);
      },
    });
  }

  return (
    <Card>
      <h3 className="text-lg font-bold text-slate-800">
        {firstClass ? 'Create your first class' : 'New class'}
      </h3>
      {firstClass ? (
        <p className="mt-1 text-sm text-slate-600">
          Each class gets a code your students type to sign in.
        </p>
      ) : null}
      <form className="mt-4 space-y-4" onSubmit={onSubmit} noValidate>
        <FormError message={formError} />
        <TextField
          label="Class name"
          value={values.name}
          onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))}
          error={errors.name}
          hint="For example “Room 12 Math”."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Grade"
            value={values.gradeLevel}
            onChange={(e) => setValues((v) => ({ ...v, gradeLevel: e.target.value }))}
            options={GRADE_OPTIONS}
            error={errors.gradeLevel}
          />
          <SelectField
            label="Time zone"
            value={values.timezone}
            onChange={(e) => setValues((v) => ({ ...v, timezone: e.target.value }))}
            options={timeZoneOptions(values.timezone)}
            error={errors.timezone}
          />
        </div>
        <div className="flex gap-3">
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create class'}
          </Button>
          {onCancel ? (
            <Button variant="quiet" onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
        </div>
      </form>
    </Card>
  );
}
