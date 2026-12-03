import { useState } from 'react';
import { Link } from 'react-router';
import { gradeLabel } from '@mathscript/shared';
import { useAuth } from '../../auth/auth';
import { useChildren } from '../../classes/api';
import { Card, LoadError, Loading, linkButtonClass } from '../../components/ui';
import { ChildSummary } from '../../reports/ChildSummary';

/** T3.9 + T11.8: a card for each linked child, with this week's practice and progress. */
export function ParentHome() {
  const { auth } = useAuth();
  const name = auth?.kind === 'user' ? auth.user.displayName : '';
  const children = useChildren();
  const list = children.data?.children ?? [];
  const [now] = useState(() => Date.now());

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold text-slate-800">Welcome, {name}</h2>
        {list.length ? (
          <Link to="/parent/add-child" className={linkButtonClass}>
            Add a child
          </Link>
        ) : null}
      </div>
      {children.isPending ? <Loading /> : null}
      {children.error ? (
        <LoadError error={children.error} retry={() => children.refetch()} />
      ) : null}
      {children.isSuccess && list.length === 0 ? (
        <Card>
          <h3 className="text-lg font-bold text-slate-800">Add your child</h3>
          <p className="mt-2 text-slate-600">
            Your child’s teacher can give you an invite code. Enter it to see your child’s practice
            here.
          </p>
          <Link to="/parent/add-child" className={`${linkButtonClass} mt-4`}>
            Enter an invite code
          </Link>
        </Card>
      ) : null}
      {list.length ? (
        <ul className="grid gap-4 sm:grid-cols-2" aria-label="Your children">
          {list.map((child) => (
            <li key={child.id} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <h3 className="text-xl font-bold text-slate-800">
                {child.firstName} {child.lastInitial}.
              </h3>
              <p className="text-sm text-slate-500">{gradeLabel(child.gradeLevel)}</p>
              <p className="mt-3 text-sm text-slate-600">
                {child.classes.length
                  ? child.classes.map((c) => c.name).join(', ')
                  : 'Not in a class right now'}
              </p>
              <ChildSummary studentId={child.id} now={now} />
              <div className="mt-4 flex flex-wrap gap-2">
                <Link to={`/students/${child.id}/report`} className={linkButtonClass}>
                  Progress report
                </Link>
                <Link
                  to={`/parent/children/${child.id}/worksheets/new`}
                  className={linkButtonClass}
                >
                  Print practice
                </Link>
                <Link to={`/parent/children/${child.id}`} className={linkButtonClass}>
                  Paper practice
                </Link>
              </div>
              <p className="mt-4 text-sm">
                <Link
                  to={`/parent/children/${child.id}/delete`}
                  className="text-slate-600 underline hover:text-red-700"
                >
                  Delete {child.firstName}’s data
                </Link>
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
