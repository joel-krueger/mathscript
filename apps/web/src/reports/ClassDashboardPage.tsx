import { Link, useParams } from 'react-router';
import { useClass } from '../classes/api';
import { Card, LoadError, Loading, linkButtonClass } from '../components/ui';
import { useFlags } from '../flags/api';
import { formatDate } from '../worksheets/format';
import { useClassAssignments } from '../worksheets/api';
import { useClassDashboard } from './api';
import { openAssignments, percent } from './format';

/**
 * T11.7: a class at a glance: open flags, worksheets due or in progress, students who haven't
 * practiced in 7 days (by the class's calendar), and the skills the class finds hardest.
 */
export function ClassDashboardPage() {
  const { classId = '' } = useParams();
  const cls = useClass(classId);
  const dashboard = useClassDashboard(classId);

  return (
    <div className="space-y-6">
      <Link
        to={`/teacher/classes/${classId}`}
        className="text-sm font-semibold text-indigo-700 hover:underline"
      >
        ← Class roster
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold text-slate-800">
          {cls.data ? `${cls.data.class.name} · ` : ''}Dashboard
        </h2>
        <Link to={`/teacher/classes/${classId}/progress`} className={linkButtonClass}>
          Progress grid
        </Link>
      </div>
      {dashboard.isPending ? (
        <Loading />
      ) : dashboard.error ? (
        <LoadError error={dashboard.error} retry={() => dashboard.refetch()} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <FlagsCard classId={classId} />
          <AssignmentsCard classId={classId} />
          <Card>
            <h3 className="text-lg font-bold text-slate-800">Haven’t practiced in 7 days</h3>
            {dashboard.data.inactive.length === 0 ? (
              <p className="mt-2 text-slate-600">Everyone has practiced this week.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100" aria-label="Haven’t practiced">
                {dashboard.data.inactive.map((s) => (
                  <li key={s.id} className="flex justify-between gap-3 py-2">
                    <Link
                      to={`/students/${s.id}/report`}
                      className="font-semibold text-slate-800 hover:underline"
                    >
                      {s.firstName} {s.lastInitial}.
                    </Link>
                    <span className="text-sm text-slate-500">
                      {s.lastPracticedAt ? `last ${formatDate(s.lastPracticedAt)}` : 'never'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <h3 className="text-lg font-bold text-slate-800">Hardest skills</h3>
            <p className="text-sm text-slate-500">Lowest accuracy in the last 30 days</p>
            {dashboard.data.weakestSkills.length === 0 ? (
              <p className="mt-2 text-slate-600">Not enough practice yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100" aria-label="Hardest skills">
                {dashboard.data.weakestSkills.map((s) => (
                  <li key={s.id} className="flex items-baseline justify-between gap-3 py-2">
                    <span className="text-slate-800">{s.name}</span>
                    <span className="text-sm whitespace-nowrap text-slate-600 tabular-nums">
                      <strong className="text-base text-slate-900">{percent(s.accuracy)}</strong>{' '}
                      right · {s.students} students
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

function FlagsCard({ classId }: { classId: string }) {
  const flags = useFlags('unresolved');
  const mine = (flags.data?.flags ?? []).filter((f) => f.class.id === classId);
  return (
    <Card>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-bold text-slate-800">Flags</h3>
        <Link to="/teacher/flags" className="text-sm font-semibold text-indigo-700 hover:underline">
          Open inbox
        </Link>
      </div>
      {flags.isPending ? (
        <Loading />
      ) : mine.length === 0 ? (
        <p className="mt-2 text-slate-600">No students need help right now.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100" aria-label="Flags in this class">
          {mine.slice(0, 5).map((f) => (
            <li key={f.id} className="flex justify-between gap-3 py-2">
              <span className="text-slate-800">
                <strong>
                  {f.student.firstName} {f.student.lastInitial}.
                </strong>{' '}
                · {f.skill.name}
              </span>
              <span className="text-sm text-slate-500">{f.status === 'open' ? 'New' : 'Seen'}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function AssignmentsCard({ classId }: { classId: string }) {
  const assignments = useClassAssignments(classId);
  const open = openAssignments(assignments.data?.assignments ?? []);
  const now = new Date().toISOString();
  return (
    <Card>
      <h3 className="text-lg font-bold text-slate-800">Due or in progress</h3>
      {assignments.isPending ? (
        <Loading />
      ) : open.length === 0 ? (
        <p className="mt-2 text-slate-600">No open worksheets.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100" aria-label="Open worksheets">
          {open.slice(0, 6).map((a) => {
            const done = a.worksheets.filter((w) => w.status === 'completed').length;
            const started = a.worksheets.filter((w) => w.status === 'in_progress').length;
            const overdue = a.dueAt !== null && a.dueAt < now;
            return (
              <li key={a.batchId} className="py-2">
                <p className="text-slate-800">{a.skills.join(', ')}</p>
                <p className="text-sm text-slate-500">
                  {a.dueAt ? (
                    <span className={overdue ? 'font-semibold text-red-700' : ''}>
                      {overdue ? 'Overdue · was due' : 'Due'} {formatDate(a.dueAt)}
                    </span>
                  ) : (
                    `Assigned ${formatDate(a.createdAt)}`
                  )}{' '}
                  · {done} of {a.worksheets.length} done
                  {started ? ` · ${started} in progress` : ''}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
