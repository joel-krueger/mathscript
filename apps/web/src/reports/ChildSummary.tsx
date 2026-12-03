import { useStudentActivity, useStudentProgress } from './api';
import { percent, skillsToWorkOn } from './format';
import { StatusBadge } from './status';

const RECENT_DAYS = 14;

/** T11.8: this week's practice, recently mastered skills, and skills to work on. */
export function ChildSummary({ studentId, now }: { studentId: string; now: number }) {
  const progress = useStudentProgress(studentId);
  const activity = useStudentActivity(studentId, 1);
  if (progress.isPending || activity.isPending) {
    return <p className="mt-3 text-sm text-slate-500">Loading progress…</p>;
  }
  if (progress.error || activity.error) {
    return <p className="mt-3 text-sm text-slate-500">Progress isn’t available right now.</p>;
  }
  const week = activity.data.pages[0]?.weeks.at(-1);
  const skills = progress.data.domains.flatMap((d) => d.skills);
  const mastered = skills
    .filter(
      (s) =>
        s.status === 'mastered' &&
        s.masteredAt &&
        now - Date.parse(s.masteredAt) < RECENT_DAYS * 86_400_000,
    )
    .slice(0, 3);
  const workOn = skillsToWorkOn(skills);

  return (
    <div className="mt-4 space-y-3 text-sm">
      <p className="text-slate-700">
        <span className="font-semibold">This week:</span>{' '}
        {week?.problems
          ? `${week.problems} problems, ${percent(week.correct / week.problems)} right`
          : 'no practice yet'}
      </p>
      {mastered.length ? (
        <div>
          <p className="font-semibold text-slate-700">Recently mastered</p>
          <ul className="mt-1 space-y-1">
            {mastered.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2">
                <span>{s.name}</span>
                <StatusBadge status="mastered" />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {workOn.length ? (
        <div>
          <p className="font-semibold text-slate-700">To work on</p>
          <ul className="mt-1 space-y-1">
            {workOn.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2">
                <span>{s.name}</span>
                <StatusBadge status={s.status} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
