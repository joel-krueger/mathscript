import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { WORKSHEET_MAX_ITEMS, createWorksheetSchema } from '@mathscript/shared';
import { useClass, useRoster } from '../../classes/api';
import { FormError } from '../../components/TextField';
import { Button, Card, LoadError, Loading, SelectField } from '../../components/ui';
import { errorsFromApi, fieldErrorsFromIssues, type FieldErrors } from '../../lib/forms';
import { SkillBrowser } from '../../skills/SkillBrowser';
import { useCreateWorksheets } from '../../worksheets/api';
import { endOfDayIso } from '../../worksheets/format';

const DIFFICULTY_OPTIONS = [
  { value: 'auto', label: 'Auto (from each student’s progress)' },
  { value: '1', label: '1 – easier' },
  { value: '2', label: '2' },
  { value: '3', label: '3 – harder' },
];

/** T7.9: assign a worksheet to a class or some of its students. */
export function CreateWorksheetPage() {
  const { classId = '' } = useParams();
  const navigate = useNavigate();
  const cls = useClass(classId);
  const roster = useRoster(classId);
  const create = useCreateWorksheets();

  const [who, setWho] = useState<'all' | 'some'>('all');
  const [studentIds, setStudentIds] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<'interactive' | 'paper'>('interactive');
  const [source, setSource] = useState<'skill' | 'adaptive'>('skill');
  const [skillIds, setSkillIds] = useState<Set<string>>(new Set());
  const [count, setCount] = useState('10');
  const [difficulty, setDifficulty] = useState('auto');
  const [dueDate, setDueDate] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();

  if (cls.isPending || roster.isPending) return <Loading />;
  if (cls.error) return <LoadError error={cls.error} retry={() => cls.refetch()} />;
  if (roster.error) return <LoadError error={roster.error} retry={() => roster.refetch()} />;
  const c = cls.data.class;
  const students = roster.data.students;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const parsed = createWorksheetSchema.safeParse({
      classId,
      ...(who === 'some' ? { studentIds: [...studentIds] } : {}),
      mode,
      source,
      ...(source === 'skill' ? { skillIds: [...skillIds] } : {}),
      count: Number(count),
      difficulty: difficulty === 'auto' ? 'auto' : Number(difficulty),
      dueAt: dueDate ? endOfDayIso(dueDate) : null,
    });
    if (!parsed.success) {
      setErrors(fieldErrorsFromIssues(parsed.error.issues));
      return;
    }
    setErrors({});
    create.mutate(parsed.data, {
      onSuccess: (res) =>
        navigate(`/teacher/classes/${classId}`, {
          state: {
            notice: `Assigned to ${res.worksheets.length} ${res.worksheets.length === 1 ? 'student' : 'students'}.`,
          },
        }),
      onError: (err) => {
        const { fields, form } = errorsFromApi(err);
        setErrors(fields);
        setFormError(form);
      },
    });
  }

  const toggleStudent = (id: string, on: boolean) =>
    setStudentIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <div className="space-y-6">
      <Link
        to={`/teacher/classes/${classId}`}
        className="text-sm font-semibold text-indigo-700 hover:underline"
      >
        ← {c.name}
      </Link>
      <h2 className="text-2xl font-bold text-slate-800">New worksheet</h2>
      {students.length === 0 ? (
        <Card>
          <p className="text-slate-600">Add students to this class first.</p>
        </Card>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-6">
          <FormError message={formError} />

          <Card>
            <fieldset>
              <legend className="text-lg font-bold text-slate-800">Who</legend>
              <Radio
                name="who"
                checked={who === 'all'}
                onChange={() => setWho('all')}
                label={`Whole class (${students.length})`}
              />
              <Radio
                name="who"
                checked={who === 'some'}
                onChange={() => setWho('some')}
                label="Some students"
              />
              {who === 'some' ? (
                <ul className="mt-2 grid gap-1 pl-7 sm:grid-cols-2">
                  {students.map((s) => (
                    <li key={s.id}>
                      <label className="flex items-center gap-2 py-1">
                        <input
                          type="checkbox"
                          className="size-5"
                          checked={studentIds.has(s.id)}
                          onChange={(e) => toggleStudent(s.id, e.target.checked)}
                        />
                        {s.firstName} {s.lastInitial}.
                      </label>
                    </li>
                  ))}
                </ul>
              ) : null}
              <FieldError message={errors.studentIds} />
            </fieldset>
          </Card>

          <Card>
            <fieldset>
              <legend className="text-lg font-bold text-slate-800">How</legend>
              <Radio
                name="mode"
                checked={mode === 'interactive'}
                onChange={() => setMode('interactive')}
                label="On screen"
                hint="Students answer on a device and get instant feedback."
              />
              <Radio
                name="mode"
                checked={mode === 'paper'}
                onChange={() => setMode('paper')}
                label="Paper"
                hint="Print it; enter results later."
              />
            </fieldset>
          </Card>

          <Card>
            <fieldset>
              <legend className="text-lg font-bold text-slate-800">What</legend>
              <Radio
                name="source"
                checked={source === 'skill'}
                onChange={() => setSource('skill')}
                label="Skills I choose"
              />
              <Radio
                name="source"
                checked={source === 'adaptive'}
                onChange={() => setSource('adaptive')}
                label="Adaptive"
                hint="Each student gets their own mix: what they’re ready to learn next, plus reviews."
              />
            </fieldset>
            {source === 'skill' ? (
              <div className="mt-4">
                <p className="mb-2 text-sm text-slate-600">
                  {skillIds.size ? `${skillIds.size} selected` : 'Choose one or more skills.'}
                </p>
                <SkillBrowser
                  mode="select"
                  initialGrade={c.gradeLevel}
                  selected={skillIds}
                  onSelectedChange={setSkillIds}
                />
                <FieldError message={errors.skillIds} />
              </div>
            ) : null}
          </Card>

          <Card>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-slate-700">Problems</span>
                <input
                  type="number"
                  min={1}
                  max={WORKSHEET_MAX_ITEMS}
                  value={count}
                  onChange={(e) => setCount(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-lg"
                  aria-invalid={errors.count ? true : undefined}
                />
                <FieldError message={errors.count} />
              </label>
              <SelectField
                label="Difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                options={DIFFICULTY_OPTIONS}
              />
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-slate-700">
                  Due (optional)
                </span>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-lg"
                />
                <FieldError message={errors.dueAt} />
              </label>
            </div>
          </Card>

          <div className="flex gap-3">
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? 'Assigning…' : 'Assign worksheet'}
            </Button>
            <Link
              to={`/teacher/classes/${classId}`}
              className="rounded-xl px-4 py-2 font-semibold text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </Link>
          </div>
        </form>
      )}
    </div>
  );
}

function Radio({
  name,
  checked,
  onChange,
  label,
  hint,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="mt-2 flex items-start gap-2">
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className="mt-1 size-5"
      />
      <span>
        <span className="font-medium text-slate-800">{label}</span>
        {hint ? <span className="block text-sm text-slate-500">{hint}</span> : null}
      </span>
    </label>
  );
}

function FieldError({ message }: { message?: string | undefined }) {
  return message ? <p className="mt-1 text-sm text-red-700">{message}</p> : null;
}
