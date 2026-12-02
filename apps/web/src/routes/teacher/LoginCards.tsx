import { Link, useParams } from 'react-router';
import { useClass, useRoster } from '../../classes/api';
import { Button, LoadError, Loading } from '../../components/ui';

/** T3.7: one cut-out card per student with the class code and their student code. */
export function LoginCards() {
  const { classId = '' } = useParams();
  const cls = useClass(classId);
  const roster = useRoster(classId);
  const origin = window.location.origin;

  const error = cls.error ?? roster.error;
  if (error) return <LoadError error={error} />;
  if (!cls.data || !roster.data) return <Loading />;
  const c = cls.data.class;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          to={`/teacher/classes/${c.id}`}
          className="text-sm font-semibold text-indigo-700 hover:underline"
        >
          ← Back to {c.name}
        </Link>
        <Button onClick={() => window.print()}>Print</Button>
      </div>
      <h2 className="text-2xl font-bold text-slate-800 print:hidden">Login cards: {c.name}</h2>
      <ul className="grid gap-4 sm:grid-cols-2 print:grid-cols-2" aria-label="Login cards">
        {roster.data.students.map((s) => (
          <li
            key={s.id}
            className="break-inside-avoid rounded-2xl border-2 border-dashed border-slate-300 bg-white p-5"
          >
            <p className="text-2xl font-bold text-slate-800">
              {s.firstName} {s.lastInitial}.
            </p>
            <p className="text-sm text-slate-500">{c.name}</p>
            <dl className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <dt className="text-sm text-slate-500">Class code</dt>
                <dd className="font-mono text-2xl font-bold tracking-widest text-indigo-700">
                  {c.classCode}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">My code</dt>
                <dd className="font-mono text-2xl font-bold tracking-widest text-indigo-700">
                  {s.studentCode}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-slate-500">Sign in at {origin}/student/login</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
