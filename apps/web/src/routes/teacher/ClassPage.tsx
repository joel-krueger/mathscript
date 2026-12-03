import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import {
  addStudentSchema,
  gradeLabel,
  parseRosterLines,
  updateClassSchema,
  updateStudentSchema,
  type ClassSummary,
  type IssuedCode,
  type RosterLineError,
  type RosterStudent,
} from '@mathscript/shared';
import {
  formatCode,
  formatDate,
  useAddStudent,
  useArchiveClass,
  useBulkAddStudents,
  useClass,
  useClasses,
  useCreateParentInvite,
  useCreateTransferCode,
  useMoveStudent,
  useNewYear,
  useRedeemTransfer,
  useRegenerateClassCode,
  useRegenerateStudentCode,
  useRemoveStudent,
  useRoster,
  useUpdateClass,
  useUpdateStudent,
} from '../../classes/api';
import { FormError, TextField } from '../../components/TextField';
import {
  Button,
  Card,
  LoadError,
  Loading,
  Notice,
  SelectField,
  linkButtonClass,
} from '../../components/ui';
import { isApiError } from '../../lib/api';
import { errorsFromApi, fieldErrorsFromIssues, type FieldErrors } from '../../lib/forms';
import { GRADE_OPTIONS, timeZoneOptions } from '../../classes/options';
import { ClassAssignments } from '../../worksheets/ClassAssignments';

const confirmAction = (message: string) => window.confirm(message);
const fullName = (s: { firstName: string; lastInitial: string }) =>
  `${s.firstName} ${s.lastInitial}.`;

/** T3.7: one class — its code, roster, and every roster action. */
export function ClassPage() {
  const { classId = '' } = useParams();
  const cls = useClass(classId);
  const roster = useRoster(classId);
  const location = useLocation();
  // A notice passed by the page we came from (e.g. "Assigned to 24 students.").
  const [notice, setNotice] = useState<string | undefined>(
    (location.state as { notice?: string } | null)?.notice,
  );

  if (cls.isPending) return <Loading />;
  if (cls.error) {
    return (
      <div className="space-y-4">
        <BackLink />
        <LoadError error={cls.error} retry={() => cls.refetch()} />
      </div>
    );
  }
  const c = cls.data.class;
  const locked = Boolean(c.archivedAt);

  return (
    <div className="space-y-6">
      <BackLink />
      <ClassHeader cls={c} onNotice={setNotice} />
      {notice ? <Notice>{notice}</Notice> : null}
      {locked ? (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-amber-800">
          This class is archived. Students can’t sign in, and the roster can’t be changed.
        </p>
      ) : (
        <AddStudents classId={c.id} onNotice={setNotice} />
      )}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-bold text-slate-800">
            Students{roster.data ? ` (${roster.data.students.length})` : ''}
          </h3>
          {roster.data?.students.length ? (
            <Link to={`/teacher/classes/${c.id}/cards`} className={linkButtonClass}>
              Print login cards
            </Link>
          ) : null}
        </div>
        {roster.isPending ? <Loading /> : null}
        {roster.error ? <LoadError error={roster.error} retry={() => roster.refetch()} /> : null}
        {roster.data && roster.data.students.length === 0 ? (
          <p className="mt-3 text-slate-600">No students yet.</p>
        ) : null}
        {roster.data?.students.length ? (
          <ul className="mt-4 divide-y divide-slate-100" aria-label="Roster">
            {roster.data.students.map((s) => (
              <StudentRow key={s.id} cls={c} student={s} locked={locked} onNotice={setNotice} />
            ))}
          </ul>
        ) : null}
      </Card>

      <ClassAssignments classId={c.id} locked={locked} />

      {locked ? null : <ReceiveTransfer classId={c.id} onNotice={setNotice} />}
    </div>
  );
}

function BackLink() {
  return (
    <Link to="/teacher" className="text-sm font-semibold text-indigo-700 hover:underline">
      ← All classes
    </Link>
  );
}

// -----------------------------------------------------------------------------------------------
// Header: code, settings, new year, archive
// -----------------------------------------------------------------------------------------------

function ClassHeader({ cls, onNotice }: { cls: ClassSummary; onNotice: (m: string) => void }) {
  const regenerate = useRegenerateClassCode(cls.id);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const locked = Boolean(cls.archivedAt);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800">{cls.name}</h2>
          <p className="text-slate-500">
            {gradeLabel(cls.gradeLevel)}
            {locked ? ' · Archived' : ''}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm text-slate-500">Class code</p>
          <p
            className="font-mono text-3xl font-bold tracking-widest text-indigo-700"
            data-testid="class-code"
          >
            {cls.classCode}
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link to={`/teacher/classes/${cls.id}/dashboard`} className={linkButtonClass}>
          Dashboard
        </Link>
        <Link to={`/teacher/classes/${cls.id}/progress`} className={linkButtonClass}>
          Progress grid
        </Link>
        {locked ? null : (
          <Button
            variant="secondary"
            size="sm"
            disabled={regenerate.isPending}
            onClick={() => {
              if (
                confirmAction(
                  'Make a new class code? The old code stops working and every student in this class is signed out.',
                )
              ) {
                regenerate.mutate(undefined, {
                  onSuccess: ({ class: updated }) =>
                    onNotice(`New class code: ${updated.classCode}. Reprint the login cards.`),
                });
              }
            }}
          >
            New class code
          </Button>
        )}
        <Button
          variant="secondary"
          size="sm"
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen((o) => !o)}
        >
          Class settings
        </Button>
      </div>
      {settingsOpen ? <ClassSettings cls={cls} onClose={() => setSettingsOpen(false)} /> : null}
    </Card>
  );
}

function ClassSettings({ cls, onClose }: { cls: ClassSummary; onClose: () => void }) {
  const navigate = useNavigate();
  const update = useUpdateClass(cls.id);
  const archive = useArchiveClass(cls.id);
  const newYear = useNewYear(cls.id);
  const [values, setValues] = useState({
    name: cls.name,
    gradeLevel: String(cls.gradeLevel),
    timezone: cls.timezone,
  });
  const [nextName, setNextName] = useState(cls.name);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();
  const locked = Boolean(cls.archivedAt);

  const fail = (err: unknown) => {
    const { fields, form } = errorsFromApi(err);
    setErrors(fields);
    setFormError(form);
  };

  function onSave(event: FormEvent) {
    event.preventDefault();
    const parsed = updateClassSchema.safeParse({
      ...values,
      gradeLevel: Number(values.gradeLevel),
    });
    if (!parsed.success) return setErrors(fieldErrorsFromIssues(parsed.error.issues));
    setErrors({});
    setFormError(undefined);
    update.mutate(parsed.data, { onSuccess: onClose, onError: fail });
  }

  return (
    <div className="mt-6 space-y-6 border-t border-slate-100 pt-6">
      <form className="space-y-4" onSubmit={onSave} noValidate aria-label="Class settings">
        <FormError message={formError} />
        <TextField
          label="Class name"
          value={values.name}
          onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))}
          error={errors.name}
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
        <Button type="submit" size="sm" disabled={update.isPending}>
          Save changes
        </Button>
      </form>

      {locked ? null : (
        <>
          <div className="rounded-xl bg-slate-50 p-4">
            <h4 className="font-semibold text-slate-800">Start a new school year</h4>
            <p className="mt-1 text-sm text-slate-600">
              Creates a {cls.gradeLevel < 8 ? gradeLabel(cls.gradeLevel + 1) : 'next-grade'} class
              with the same students and student codes, and a new class code. This class is
              archived. Students keep all their progress.
            </p>
            {cls.gradeLevel >= 8 ? (
              <p className="mt-2 text-sm text-slate-500">Grade 8 is the last grade.</p>
            ) : (
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div className="min-w-0 flex-1">
                  <TextField
                    label="New class name"
                    value={nextName}
                    onChange={(e) => setNextName(e.target.value)}
                  />
                </div>
                <Button
                  size="sm"
                  disabled={newYear.isPending}
                  onClick={() => {
                    if (
                      !confirmAction(
                        `Start a new year from ${cls.name}? This class will be archived.`,
                      )
                    )
                      return;
                    newYear.mutate(
                      { name: nextName.trim() || undefined },
                      {
                        onSuccess: ({ class: next }) => navigate(`/teacher/classes/${next.id}`),
                        onError: fail,
                      },
                    );
                  }}
                >
                  Start new year
                </Button>
              </div>
            )}
          </div>
          <div className="rounded-xl bg-red-50/50 p-4">
            <h4 className="font-semibold text-slate-800">Archive this class</h4>
            <p className="mt-1 text-sm text-slate-600">
              Students can no longer sign in with this class code. You can still see their history.
            </p>
            <Button
              variant="danger"
              size="sm"
              className="mt-3"
              disabled={archive.isPending}
              onClick={() => {
                if (confirmAction(`Archive ${cls.name}? Students won’t be able to sign in.`)) {
                  archive.mutate(undefined, { onSuccess: onClose, onError: fail });
                }
              }}
            >
              Archive class
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------------------------
// Adding students: one at a time, or a pasted list
// -----------------------------------------------------------------------------------------------

function AddStudents({ classId, onNotice }: { classId: string; onNotice: (m: string) => void }) {
  const [mode, setMode] = useState<'one' | 'bulk'>('one');
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-bold text-slate-800">Add students</h3>
        <div role="tablist" aria-label="How to add" className="flex rounded-xl bg-slate-100 p-1">
          {(
            [
              ['one', 'One student'],
              ['bulk', 'Paste a list'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              onClick={() => setMode(value)}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
                mode === value ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-sm text-slate-500">Only first names and last initials are stored.</p>
      {mode === 'one' ? (
        <AddOneStudent classId={classId} onNotice={onNotice} />
      ) : (
        <BulkAdd classId={classId} onNotice={onNotice} />
      )}
    </Card>
  );
}

function AddOneStudent({ classId, onNotice }: { classId: string; onNotice: (m: string) => void }) {
  const add = useAddStudent(classId);
  const empty = { firstName: '', lastInitial: '', studentCode: '' };
  const [values, setValues] = useState(empty);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const parsed = addStudentSchema.safeParse({
      ...values,
      studentCode: values.studentCode.trim() || undefined,
    });
    if (!parsed.success) return setErrors(fieldErrorsFromIssues(parsed.error.issues));
    setErrors({});
    add.mutate(parsed.data, {
      onSuccess: ({ student }) => {
        setValues(empty);
        onNotice(`Added ${fullName(student)} with code ${student.studentCode}.`);
      },
      onError: (err) => {
        const { fields, form } = errorsFromApi(err);
        setErrors(fields);
        setFormError(form);
      },
    });
  }

  return (
    <form className="mt-4 space-y-4" onSubmit={onSubmit} noValidate aria-label="Add one student">
      <FormError message={formError} />
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
        <TextField
          label="First name"
          value={values.firstName}
          onChange={(e) => setValues((v) => ({ ...v, firstName: e.target.value }))}
          error={errors.firstName}
          autoComplete="off"
        />
        <TextField
          label="Last initial"
          value={values.lastInitial}
          maxLength={2}
          onChange={(e) => setValues((v) => ({ ...v, lastInitial: e.target.value }))}
          error={errors.lastInitial}
          autoComplete="off"
        />
        <TextField
          label="Student code"
          value={values.studentCode}
          inputMode="numeric"
          maxLength={4}
          onChange={(e) => setValues((v) => ({ ...v, studentCode: e.target.value }))}
          error={errors.studentCode}
          hint="Optional: 4 digits."
          autoComplete="off"
        />
      </div>
      <Button type="submit" disabled={add.isPending}>
        {add.isPending ? 'Adding…' : 'Add student'}
      </Button>
    </form>
  );
}

function BulkAdd({ classId, onNotice }: { classId: string; onNotice: (m: string) => void }) {
  const bulk = useBulkAddStudents(classId);
  const [text, setText] = useState('');
  const [lineErrors, setLineErrors] = useState<RosterLineError[]>([]);
  const [formError, setFormError] = useState<string>();
  const count = parseRosterLines(text).names.length;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const { names, errors } = parseRosterLines(text);
    setLineErrors(errors);
    if (errors.length) return;
    if (names.length === 0) return setFormError('Paste at least one name.');
    bulk.mutate(text, {
      onSuccess: ({ students }) => {
        setText('');
        onNotice(`Added ${students.length} ${students.length === 1 ? 'student' : 'students'}.`);
      },
      onError: (err) => {
        const lines = isApiError(err)
          ? (err.details as { lines?: RosterLineError[] } | undefined)?.lines
          : undefined;
        if (lines) setLineErrors(lines);
        else setFormError(errorsFromApi(err).form ?? 'Something went wrong.');
      },
    });
  }

  return (
    <form className="mt-4 space-y-3" onSubmit={onSubmit} noValidate aria-label="Paste a list">
      <FormError message={formError} />
      <label className="block text-sm font-medium text-slate-700" htmlFor="bulk-names">
        Names, one per line
      </label>
      <textarea
        id="bulk-names"
        rows={8}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'Amara Okafor\nBen K.\nWong, Chen'}
        aria-invalid={lineErrors.length ? true : undefined}
        className="block w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm shadow-sm focus:border-indigo-500 focus:ring-4 focus:ring-indigo-200 focus:outline-none"
      />
      {lineErrors.length ? (
        <div role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          <p className="font-semibold">Fix these lines, then try again:</p>
          <ul className="mt-1 list-disc pl-5">
            {lineErrors.map((e) => (
              <li key={e.line}>
                Line {e.line} (“{e.text}”): {e.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <Button type="submit" disabled={bulk.isPending}>
        {bulk.isPending
          ? 'Adding…'
          : count
            ? `Add ${count} ${count === 1 ? 'student' : 'students'}`
            : 'Add students'}
      </Button>
    </form>
  );
}

// -----------------------------------------------------------------------------------------------
// One roster row and its actions
// -----------------------------------------------------------------------------------------------

type Panel = 'edit' | 'invite' | 'move' | 'transfer' | null;

function StudentRow({
  cls,
  student,
  locked,
  onNotice,
}: {
  cls: ClassSummary;
  student: RosterStudent;
  locked: boolean;
  onNotice: (m: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const regenerate = useRegenerateStudentCode(cls.id, student.id);
  const remove = useRemoveStudent(cls.id, student.id);
  const name = fullName(student);
  const toggle = (p: Panel) => setPanel((cur) => (cur === p ? null : p));

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold text-slate-800">{name}</p>
          <p className="text-sm text-slate-500">
            {student.parentCount
              ? `${student.parentCount} ${student.parentCount === 1 ? 'parent' : 'parents'} linked`
              : 'No parent linked'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            to={`/students/${student.id}/report`}
            className="text-sm font-semibold text-indigo-700 hover:underline"
            aria-label={`Progress report for ${name}`}
          >
            Report
          </Link>
          <span
            className="font-mono text-xl font-bold tracking-widest text-slate-700"
            aria-label={`Code for ${name}`}
          >
            {student.studentCode}
          </span>
          {locked ? null : (
            <Button
              variant="secondary"
              size="sm"
              aria-expanded={open}
              aria-label={`Manage ${name}`}
              onClick={() => {
                setOpen((o) => !o);
                setPanel(null);
              }}
            >
              Manage
            </Button>
          )}
        </div>
      </div>

      {open ? (
        <div className="mt-3 rounded-xl bg-slate-50 p-4">
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => toggle('edit')}>
              Edit
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={regenerate.isPending}
              onClick={() => {
                if (confirmAction(`Give ${name} a new code? Their old code stops working.`)) {
                  regenerate.mutate(undefined, {
                    onSuccess: ({ student: s }) =>
                      onNotice(`${name}’s new code is ${s.studentCode}.`),
                  });
                }
              }}
            >
              New code
            </Button>
            <Button variant="secondary" size="sm" onClick={() => toggle('invite')}>
              Invite a parent
            </Button>
            <Button variant="secondary" size="sm" onClick={() => toggle('move')}>
              Move to another class
            </Button>
            <Button variant="secondary" size="sm" onClick={() => toggle('transfer')}>
              Transfer to another teacher
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={remove.isPending}
              onClick={() => {
                if (
                  confirmAction(
                    `Remove ${name} from ${cls.name}? Their progress is kept, and you can add them back with a transfer code.`,
                  )
                ) {
                  remove.mutate(undefined, { onSuccess: () => onNotice(`Removed ${name}.`) });
                }
              }}
            >
              Remove
            </Button>
          </div>
          {panel === 'edit' ? (
            <EditStudent
              classId={cls.id}
              student={student}
              onDone={() => {
                setPanel(null);
                onNotice(`Saved ${name}.`);
              }}
            />
          ) : null}
          {panel === 'invite' ? <ParentInvite cls={cls} student={student} /> : null}
          {panel === 'move' ? (
            <MoveStudent cls={cls} student={student} onNotice={onNotice} />
          ) : null}
          {panel === 'transfer' ? <TransferCode cls={cls} student={student} /> : null}
        </div>
      ) : null}
    </li>
  );
}

function EditStudent({
  classId,
  student,
  onDone,
}: {
  classId: string;
  student: RosterStudent;
  onDone: () => void;
}) {
  const update = useUpdateStudent(classId, student.id);
  const [values, setValues] = useState({
    firstName: student.firstName,
    lastInitial: student.lastInitial,
    studentCode: student.studentCode,
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(undefined);
    const parsed = updateStudentSchema.safeParse(values);
    if (!parsed.success) return setErrors(fieldErrorsFromIssues(parsed.error.issues));
    setErrors({});
    update.mutate(parsed.data, {
      onSuccess: onDone,
      onError: (err) => {
        const { fields, form } = errorsFromApi(err);
        setErrors(fields);
        setFormError(form);
      },
    });
  }

  return (
    <form className="mt-4 space-y-3" onSubmit={onSubmit} noValidate aria-label="Edit student">
      <FormError message={formError} />
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
        <TextField
          label="First name"
          value={values.firstName}
          onChange={(e) => setValues((v) => ({ ...v, firstName: e.target.value }))}
          error={errors.firstName}
        />
        <TextField
          label="Last initial"
          value={values.lastInitial}
          maxLength={2}
          onChange={(e) => setValues((v) => ({ ...v, lastInitial: e.target.value }))}
          error={errors.lastInitial}
        />
        <TextField
          label="Student code"
          value={values.studentCode}
          inputMode="numeric"
          maxLength={4}
          onChange={(e) => setValues((v) => ({ ...v, studentCode: e.target.value }))}
          error={errors.studentCode}
        />
      </div>
      <Button type="submit" size="sm" disabled={update.isPending}>
        Save
      </Button>
    </form>
  );
}

/** A code shown large, with its expiry and instructions. */
function CodeSlip({
  title,
  issued,
  children,
}: {
  title: string;
  issued: IssuedCode;
  children: ReactNode;
}) {
  return (
    <div className="print-area mt-4 rounded-xl border-2 border-dashed border-slate-300 bg-white p-5">
      <h4 className="text-lg font-bold text-slate-800">{title}</h4>
      <p
        className="mt-3 font-mono text-3xl font-bold tracking-widest text-indigo-700"
        data-testid="issued-code"
      >
        {formatCode(issued.code)}
      </p>
      <p className="mt-1 text-sm text-slate-500">
        Works once. Expires {formatDate(issued.expiresAt)}.
      </p>
      <div className="mt-3 text-sm text-slate-700">{children}</div>
    </div>
  );
}

/** T3.8: a printable invite slip for a parent. */
function ParentInvite({ cls, student }: { cls: ClassSummary; student: RosterStudent }) {
  const create = useCreateParentInvite(cls.id, student.id);
  const origin = window.location.origin;
  return (
    <div className="mt-4">
      {create.data ? (
        <>
          <CodeSlip title={`Connect to ${fullName(student)} on MathScript`} issued={create.data}>
            <ol className="list-decimal space-y-1 pl-5">
              <li>
                Go to <strong>{origin}/register</strong> and create a parent account (or sign in).
              </li>
              <li>
                Choose <strong>Add a child</strong> and type the code above.
              </li>
            </ol>
            <p className="mt-2 text-slate-500">From {cls.name}</p>
          </CodeSlip>
          <div className="mt-3 flex gap-2">
            <Button size="sm" onClick={() => window.print()}>
              Print
            </Button>
            <Button variant="quiet" size="sm" onClick={() => create.mutate()}>
              Make another code
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-slate-600">
            Make a one-time code for one of {student.firstName}’s parents. Each parent needs their
            own code.
          </p>
          <Button
            size="sm"
            className="mt-2"
            disabled={create.isPending}
            onClick={() => create.mutate()}
          >
            Make invite code
          </Button>
        </>
      )}
      {create.error ? <FormError message={create.error.message} /> : null}
    </div>
  );
}

function MoveStudent({
  cls,
  student,
  onNotice,
}: {
  cls: ClassSummary;
  student: RosterStudent;
  onNotice: (m: string) => void;
}) {
  const classes = useClasses();
  const move = useMoveStudent(cls.id, student.id);
  const targets = (classes.data?.classes ?? []).filter((c) => c.id !== cls.id && !c.archivedAt);
  const [toClassId, setToClassId] = useState('');
  const selected = toClassId || targets[0]?.id || '';

  if (classes.isPending) return <Loading />;
  if (targets.length === 0) {
    return (
      <p className="mt-4 text-sm text-slate-600">
        You have no other active classes. To send {student.firstName} to another teacher, use
        “Transfer to another teacher”.
      </p>
    );
  }
  return (
    <div className="mt-4 flex flex-wrap items-end gap-3">
      <div className="min-w-0 flex-1">
        <SelectField
          label="Move to"
          value={selected}
          onChange={(e) => setToClassId(e.target.value)}
          options={targets.map((c) => ({ value: c.id, label: c.name }))}
        />
      </div>
      <Button
        size="sm"
        disabled={move.isPending || !selected}
        onClick={() =>
          move.mutate(selected, {
            onSuccess: () => {
              const target = targets.find((t) => t.id === selected);
              onNotice(`Moved ${fullName(student)} to ${target?.name ?? 'the other class'}.`);
            },
          })
        }
      >
        Move
      </Button>
      {move.error ? <FormError message={move.error.message} /> : null}
    </div>
  );
}

function TransferCode({ cls, student }: { cls: ClassSummary; student: RosterStudent }) {
  const create = useCreateTransferCode(cls.id, student.id);
  return (
    <div className="mt-4">
      {create.data ? (
        <CodeSlip title={`Transfer code for ${fullName(student)}`} issued={create.data}>
          <p>
            Give this to the new teacher. When they enter it on their class page,{' '}
            {student.firstName} moves to their class with all progress, and leaves {cls.name}.
          </p>
        </CodeSlip>
      ) : (
        <>
          <p className="text-sm text-slate-600">
            Make a one-time code for {student.firstName}’s new teacher. {student.firstName} stays in
            this class until they use it.
          </p>
          <Button
            size="sm"
            className="mt-2"
            disabled={create.isPending}
            onClick={() => create.mutate()}
          >
            Make transfer code
          </Button>
        </>
      )}
      {create.error ? <FormError message={create.error.message} /> : null}
    </div>
  );
}

function ReceiveTransfer({
  classId,
  onNotice,
}: {
  classId: string;
  onNotice: (m: string) => void;
}) {
  const redeem = useRedeemTransfer(classId);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    redeem.mutate(code, {
      onSuccess: ({ student }) => {
        setCode('');
        onNotice(`${fullName(student)} joined this class with code ${student.studentCode}.`);
      },
      onError: (err) => {
        const { fields, form } = errorsFromApi(err);
        setError(fields.code ?? form);
      },
    });
  }

  return (
    <Card>
      <h3 className="text-lg font-bold text-slate-800">Receive a student from another teacher</h3>
      <form className="mt-3 flex flex-wrap items-start gap-3" onSubmit={onSubmit} noValidate>
        <div className="min-w-0 flex-1">
          <TextField
            label="Transfer code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            error={error}
            autoComplete="off"
            autoCapitalize="characters"
          />
        </div>
        <Button type="submit" className="mt-6" disabled={redeem.isPending || !code.trim()}>
          Add to class
        </Button>
      </form>
    </Card>
  );
}
