import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { LoadError, Loading } from '../components/ui';
import { errorsFromApi } from '../lib/forms';
import { useMyWorksheets, usePractice } from './api';
import { formatDate } from './format';

/** T8.1: big cards for assigned worksheets, and the Practice button. */
export function MyWorksheets() {
  const mine = useMyWorksheets();
  const practice = usePractice();
  const navigate = useNavigate();
  const [practiceError, setPracticeError] = useState<string>();

  return (
    <div className="space-y-8">
      <div>
        <button
          type="button"
          disabled={practice.isPending}
          onClick={() => {
            setPracticeError(undefined);
            practice.mutate(undefined, {
              onSuccess: (res) => navigate(`/student/worksheets/${res.worksheet.id}`),
              onError: (err) => setPracticeError(errorsFromApi(err).form),
            });
          }}
          className="w-full rounded-3xl bg-amber-400 px-8 py-6 text-3xl font-bold text-amber-950 shadow-sm hover:bg-amber-300 focus:ring-4 focus:ring-amber-200 focus:outline-none disabled:opacity-60 sm:w-auto"
        >
          <span aria-hidden="true">✏️ </span>
          {practice.isPending ? 'Getting ready…' : 'Practice'}
        </button>
        {practiceError ? (
          <p role="alert" className="mt-3 text-xl text-slate-600">
            {practiceError}
          </p>
        ) : null}
      </div>

      <div>
        <h3 className="mb-3 text-2xl font-bold text-slate-700">From your teacher</h3>
        {mine.isPending ? <Loading /> : null}
        {mine.error ? <LoadError error={mine.error} retry={() => mine.refetch()} /> : null}
        {mine.data && mine.data.worksheets.length === 0 ? (
          <p className="text-xl text-slate-500">Nothing right now.</p>
        ) : null}
        {mine.data && mine.data.worksheets.length > 0 ? (
          <ul className="grid gap-4 text-left sm:grid-cols-2" aria-label="Your worksheets">
            {mine.data.worksheets.map((w) => {
              const body = (
                <>
                  <p className="text-2xl font-bold text-slate-800">{w.skills.join(', ')}</p>
                  <p className="mt-1 text-lg text-slate-600">
                    {w.mode === 'paper'
                      ? 'On paper'
                      : w.answered === 0
                        ? `${w.total} problems`
                        : `${w.answered} of ${w.total} done`}
                    {w.dueAt ? ` · due ${formatDate(w.dueAt)}` : ''}
                  </p>
                  {w.mode === 'interactive' ? (
                    <p className="mt-3 text-xl font-bold text-indigo-700">
                      {w.answered === 0 ? 'Start' : 'Keep going'} <span aria-hidden="true">→</span>
                    </p>
                  ) : null}
                </>
              );
              return (
                <li key={w.id}>
                  {w.mode === 'interactive' ? (
                    <Link
                      to={`/student/worksheets/${w.id}`}
                      className="block h-full rounded-3xl bg-indigo-50 p-6 ring-2 ring-indigo-100 hover:bg-indigo-100 focus:ring-4 focus:ring-indigo-300 focus:outline-none"
                    >
                      {body}
                    </Link>
                  ) : (
                    <div className="h-full rounded-3xl bg-slate-50 p-6 ring-2 ring-slate-100">
                      {body}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
