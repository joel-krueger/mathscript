import { LoadError, Loading } from '../components/ui';
import { useMyWorksheets } from './api';
import { formatDate } from './format';

/** The student's assigned worksheets (the full player arrives in Phase 8). */
export function MyWorksheets() {
  const mine = useMyWorksheets();
  if (mine.isPending) return <Loading />;
  if (mine.error) return <LoadError error={mine.error} retry={() => mine.refetch()} />;
  if (mine.data.worksheets.length === 0) {
    return <p className="text-lg text-slate-500">No worksheets right now.</p>;
  }
  return (
    <ul className="space-y-3 text-left" aria-label="Your worksheets">
      {mine.data.worksheets.map((w) => (
        <li key={w.id} className="rounded-2xl bg-indigo-50 p-5 ring-1 ring-indigo-100">
          <p className="text-xl font-bold text-slate-800">{w.skills.join(', ')}</p>
          <p className="text-slate-600">
            {w.mode === 'paper' ? 'Paper worksheet' : `${w.answered} of ${w.total} done`}
            {w.dueAt ? ` · due ${formatDate(w.dueAt)}` : ''}
          </p>
        </li>
      ))}
    </ul>
  );
}
