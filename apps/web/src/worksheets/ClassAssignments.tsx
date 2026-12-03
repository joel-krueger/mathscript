import { useState } from 'react';
import { Link } from 'react-router';
import { Button, Card, LoadError, Loading, linkButtonClass } from '../components/ui';
import { errorsFromApi } from '../lib/forms';
import { useCancelAssignment, useClassAssignments } from './api';
import { SOURCE_LABEL, STATUS_LABEL, formatDate } from './format';

/** T7.7/T7.10: the class's assignments with each student's progress, on the class page. */
export function ClassAssignments({ classId, locked }: { classId: string; locked: boolean }) {
  const assignments = useClassAssignments(classId);
  const cancel = useCancelAssignment(classId);
  const [confirming, setConfirming] = useState<string>();
  const [error, setError] = useState<string>();

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-bold text-slate-800">Worksheets</h3>
        {locked ? null : (
          <Link to={`/teacher/classes/${classId}/worksheets/new`} className={linkButtonClass}>
            New worksheet
          </Link>
        )}
      </div>
      {assignments.isPending ? <Loading /> : null}
      {assignments.error ? (
        <LoadError error={assignments.error} retry={() => assignments.refetch()} />
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-red-700">
          {error}
        </p>
      ) : null}
      {assignments.data && assignments.data.assignments.length === 0 ? (
        <p className="mt-3 text-slate-600">No worksheets assigned yet.</p>
      ) : null}
      <ul className="mt-4 space-y-4" aria-label="Assignments">
        {assignments.data?.assignments.map((a) => {
          const done = a.worksheets.filter((w) => w.status === 'completed').length;
          const open = a.worksheets.some((w) => w.status !== 'completed');
          return (
            <li key={a.batchId} className="rounded-xl p-4 ring-1 ring-slate-200">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-800">{a.skills.join(', ')}</p>
                  <p className="text-sm text-slate-500">
                    {SOURCE_LABEL[a.source]} · {a.mode === 'paper' ? 'Paper' : 'On screen'} ·{' '}
                    {a.itemCount} problems · assigned {formatDate(a.createdAt)}
                    {a.dueAt ? ` · due ${formatDate(a.dueAt)}` : ''}
                  </p>
                  <p className="text-sm text-slate-600">
                    {done} of {a.worksheets.length} done
                  </p>
                  {a.mode === 'paper' ? (
                    <p className="mt-1 flex flex-wrap gap-x-4 text-sm font-semibold text-indigo-700">
                      <Link to={`/print/batch/${a.batchId}`} className="hover:underline">
                        Print all
                      </Link>
                      <Link to={`/print/batch/${a.batchId}/key`} className="hover:underline">
                        Answer keys
                      </Link>
                    </p>
                  ) : null}
                </div>
                {open && !locked ? (
                  confirming === a.batchId ? (
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={cancel.isPending}
                        onClick={() =>
                          cancel.mutate(a.batchId, {
                            onSuccess: () => setConfirming(undefined),
                            onError: (err) => setError(errorsFromApi(err).form),
                          })
                        }
                      >
                        Yes, cancel it
                      </Button>
                      <Button size="sm" variant="quiet" onClick={() => setConfirming(undefined)}>
                        Keep
                      </Button>
                    </div>
                  ) : (
                    <Button size="sm" variant="quiet" onClick={() => setConfirming(a.batchId)}>
                      Cancel assignment
                    </Button>
                  )
                ) : null}
              </div>
              <ul className="mt-3 divide-y divide-slate-100">
                {a.worksheets.map((w) => (
                  <li
                    key={w.worksheetId}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <Link
                      to={`/teacher/worksheets/${w.worksheetId}`}
                      className="font-medium text-indigo-700 hover:underline"
                    >
                      {w.student.firstName} {w.student.lastInitial}.
                    </Link>
                    <span className="flex items-center gap-3 text-sm text-slate-600">
                      {STATUS_LABEL[w.status]}
                      {w.answered ? ` · ${w.correct}/${w.answered} right` : ''}
                      {a.mode === 'paper' && w.status !== 'completed' ? (
                        <Link
                          to={`/results/${w.worksheetId}`}
                          className="font-semibold text-indigo-700 hover:underline"
                          aria-label={`Enter results for ${w.student.firstName} ${w.student.lastInitial}.`}
                        >
                          Enter results
                        </Link>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
