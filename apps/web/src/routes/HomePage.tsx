import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { HOME_PATH, roleOf, useAuth } from '../auth/auth';
import { getHealth } from '../lib/api';

export function HomePage() {
  const { auth } = useAuth();
  const health = useQuery({ queryKey: ['health'], queryFn: getHealth, retry: false });

  return (
    <div className="space-y-8">
      <section className="rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
        <h2 className="text-2xl font-bold text-slate-800">
          Math practice that adapts to every child
        </h2>
        {auth ? (
          <Link
            to={HOME_PATH[roleOf(auth)]}
            className="mt-6 inline-block rounded-xl bg-indigo-600 px-6 py-3 text-lg font-semibold text-white hover:bg-indigo-700"
          >
            Go to my page
          </Link>
        ) : (
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <Link
              to="/student/login"
              className="rounded-2xl bg-emerald-500 px-6 py-6 text-center text-2xl font-bold text-white hover:bg-emerald-600"
            >
              I’m a student
            </Link>
            <Link
              to="/login"
              className="rounded-2xl bg-indigo-600 px-6 py-6 text-center text-2xl font-bold text-white hover:bg-indigo-700"
            >
              Teachers &amp; parents
            </Link>
          </div>
        )}
      </section>

      <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <h2 className="text-sm font-medium text-slate-500">System status</h2>
        <div className="mt-2" role="status">
          {health.isPending ? (
            <p className="text-slate-500">Checking API…</p>
          ) : health.isError ? (
            <p className="text-red-600">API unavailable: {health.error.message}</p>
          ) : health.data.ok ? (
            <p className="font-semibold text-emerald-600">API OK</p>
          ) : (
            <p className="text-red-600">API reported a problem</p>
          )}
        </div>
      </section>
    </div>
  );
}
