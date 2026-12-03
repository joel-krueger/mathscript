import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { WORKSHEET_MAX_ITEMS, createChildWorksheetSchema, gradeLabel } from '@mathscript/shared';
import { useChildren } from '../../classes/api';
import { FormError } from '../../components/TextField';
import {
  Button,
  Card,
  LoadError,
  Loading,
  Notice,
  SelectField,
  linkButtonClass,
} from '../../components/ui';
import { errorsFromApi, fieldErrorsFromIssues, type FieldErrors } from '../../lib/forms';
import { SkillBrowser } from '../../skills/SkillBrowser';
import { useChildWorksheets, useCreateChildWorksheet } from '../../worksheets/api';
import { STATUS_LABEL, formatDate } from '../../worksheets/format';

function useChild() {
  const { studentId = '' } = useParams();
  const children = useChildren();
  const child = children.data?.children.find((c) => c.id === studentId);
  return { studentId, children, child };
}

/** T9.3: a child's paper practice: print it, print the key, enter results. */
export function ChildPracticePage() {
  const { studentId, children, child } = useChild();
  const location = useLocation();
  const worksheets = useChildWorksheets(studentId);
  const notice = (location.state as { notice?: string } | null)?.notice;

  if (children.isPending) return <Loading />;
  if (children.error) return <LoadError error={children.error} retry={() => children.refetch()} />;
  if (!child) return <p className="text-slate-600">That child isn’t on your account.</p>;

  return (
    <div className="space-y-6">
      <Link to="/parent" className="text-sm font-semibold text-indigo-700 hover:underline">
        ← Your children
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-800">
            Paper practice for {child.firstName}
          </h2>
          <p className="text-slate-600">{gradeLabel(child.gradeLevel)}</p>
        </div>
        <Link to={`/parent/children/${child.id}/worksheets/new`} className={linkButtonClass}>
          Make a worksheet
        </Link>
      </div>
      {notice ? <Notice>{notice}</Notice> : null}
      <Card>
        <p className="text-slate-600">
          Print a worksheet, let {child.firstName} work on it, then check it with the answer key and
          enter the results. Home practice helps track progress; it never alerts the teacher.
        </p>
      </Card>
      {worksheets.isPending ? <Loading /> : null}
      {worksheets.error ? (
        <LoadError error={worksheets.error} retry={() => worksheets.refetch()} />
      ) : null}
      {worksheets.data?.worksheets.length === 0 ? (
        <p className="text-slate-600">No worksheets yet.</p>
      ) : null}
      {worksheets.data?.worksheets.length ? (
        <ul className="space-y-3" aria-label="Worksheets">
          {worksheets.data.worksheets.map((w) => (
            <li key={w.id} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <p className="font-semibold text-slate-800">{w.skills.join(', ')}</p>
              <p className="text-sm text-slate-500">
                {w.total} problems · made {formatDate(w.createdAt)} · {STATUS_LABEL[w.status]}
                {w.answered ? ` · ${w.correct} of ${w.answered} right` : ''}
              </p>
              <p className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-indigo-700">
                <Link to={`/print/worksheets/${w.id}`} className="hover:underline">
                  Print
                </Link>
                <Link to={`/print/worksheets/${w.id}/key`} className="hover:underline">
                  Answer key
                </Link>
                {w.status !== 'completed' ? (
                  <Link to={`/results/${w.id}`} className="hover:underline">
                    Enter results
                  </Link>
                ) : null}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const DIFFICULTY_OPTIONS = [
  { value: 'auto', label: 'Auto (from progress)' },
  { value: '1', label: '1 – easier' },
  { value: '2', label: '2' },
  { value: '3', label: '3 – harder' },
];

/** T9.3: make a paper worksheet for a child, by skill or adaptive. */
export function NewChildWorksheetPage() {
  const { studentId, children, child } = useChild();
  const navigate = useNavigate();
  const create = useCreateChildWorksheet(studentId);
  const [source, setSource] = useState<'adaptive' | 'skill'>('adaptive');
  const [skillIds, setSkillIds] = useState<Set<string>>(new Set());
  const [count, setCount] = useState('10');
  const [difficulty, setDifficulty] = useState('auto');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();

  if (children.isPending) return <Loading />;
  if (children.error) return <LoadError error={children.error} retry={() => children.refetch()} />;
  if (!child) return <p className="text-slate-600">That child isn’t on your account.</p>;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const parsed = createChildWorksheetSchema.safeParse({
      source,
      ...(source === 'skill' ? { skillIds: [...skillIds] } : {}),
      count: Number(count),
      difficulty: difficulty === 'auto' ? 'auto' : Number(difficulty),
    });
    if (!parsed.success) {
      setErrors(fieldErrorsFromIssues(parsed.error.issues));
      return;
    }
    setErrors({});
    create.mutate(parsed.data, {
      onSuccess: (res) => navigate(`/print/worksheets/${res.worksheets[0]!.id}`),
      onError: (err) => {
        const { fields, form } = errorsFromApi(err);
        setErrors(fields);
        setFormError(form);
      },
    });
  }

  return (
    <div className="space-y-6">
      <Link
        to={`/parent/children/${studentId}`}
        className="text-sm font-semibold text-indigo-700 hover:underline"
      >
        ← Paper practice for {child.firstName}
      </Link>
      <h2 className="text-2xl font-bold text-slate-800">New worksheet for {child.firstName}</h2>
      <form onSubmit={onSubmit} noValidate className="space-y-6">
        <FormError message={formError} />
        <Card>
          <fieldset>
            <legend className="text-lg font-bold text-slate-800">What to practice</legend>
            <label className="mt-2 flex items-start gap-2">
              <input
                type="radio"
                name="source"
                checked={source === 'adaptive'}
                onChange={() => setSource('adaptive')}
                className="mt-1 size-5"
              />
              <span>
                <span className="font-medium text-slate-800">
                  What {child.firstName} is ready for
                </span>
                <span className="block text-sm text-slate-500">
                  Picked from their progress: new skills plus reviews.
                </span>
              </span>
            </label>
            <label className="mt-2 flex items-start gap-2">
              <input
                type="radio"
                name="source"
                checked={source === 'skill'}
                onChange={() => setSource('skill')}
                className="mt-1 size-5"
              />
              <span className="font-medium text-slate-800">Skills I choose</span>
            </label>
          </fieldset>
          {source === 'skill' ? (
            <div className="mt-4">
              <SkillBrowser
                mode="select"
                initialGrade={child.gradeLevel}
                selected={skillIds}
                onSelectedChange={setSkillIds}
              />
              {errors.skillIds ? (
                <p className="mt-1 text-sm text-red-700">{errors.skillIds}</p>
              ) : null}
            </div>
          ) : null}
        </Card>
        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-slate-700">Problems</span>
              <input
                type="number"
                min={1}
                max={WORKSHEET_MAX_ITEMS}
                value={count}
                onChange={(e) => setCount(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-lg"
              />
              {errors.count ? <p className="mt-1 text-sm text-red-700">{errors.count}</p> : null}
            </label>
            <SelectField
              label="Difficulty"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
              options={DIFFICULTY_OPTIONS}
            />
          </div>
        </Card>
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Making it…' : 'Make and print'}
        </Button>
      </form>
    </div>
  );
}
