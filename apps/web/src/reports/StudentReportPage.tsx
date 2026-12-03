import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import {
  gradeLabel,
  type ProgressDomain,
  type ProgressStatus,
  type StudentProgressResponse,
} from '@mathscript/shared';
import { useAuth } from '../auth/auth';
import { Button, Card, LoadError, Loading } from '../components/ui';
import { SkillBrowser } from '../skills/SkillBrowser';
import { formatDate } from '../worksheets/format';
import { useStudentActivity, useStudentProgress } from './api';
import { percent } from './format';
import { StatusBadge, StatusIcon, StatusLegend } from './status';
import { WeeklyChart } from './WeeklyChart';

/**
 * T11.4: one student's progress, for their teacher and their parents alike. T11.5's skill map
 * and T11.9's print layout live here too (Print hides the controls and the map).
 */
export function StudentReportPage() {
  const { studentId = '' } = useParams();
  const progress = useStudentProgress(studentId);
  const { auth } = useAuth();
  const home = auth?.kind === 'user' && auth.user.role === 'parent' ? '/parent' : '/teacher';

  if (progress.isPending) return <Loading />;
  if (progress.error) return <LoadError error={progress.error} retry={() => progress.refetch()} />;
  const report = progress.data;
  const name = `${report.student.firstName} ${report.student.lastInitial}.`;

  return (
    <div className="space-y-6 print:space-y-4">
      <div className="print:hidden">
        <Link to={home} className="text-sm font-semibold text-indigo-700 hover:underline">
          ← Home
        </Link>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-800">{name} · Progress report</h2>
          <p className="text-slate-500">
            {gradeLabel(report.student.gradeLevel)} ·{' '}
            {report.summary.lastPracticedAt
              ? `last practiced ${formatDate(report.summary.lastPracticedAt)}`
              : 'no practice yet'}
            <span className="hidden print:inline">
              {' '}
              · printed {formatDate(new Date().toISOString())}
            </span>
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => window.print()}
          className="print:hidden"
        >
          Print report
        </Button>
      </div>

      <SummaryTiles report={report} />

      <Card className="print:break-inside-avoid print:shadow-none">
        <h3 className="text-lg font-bold text-slate-800">Practice by week</h3>
        <ActivitySection studentId={studentId} />
      </Card>

      <Card className="print:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-bold text-slate-800">Skills</h3>
          <StatusLegend />
        </div>
        <SkillTables domains={report.domains} />
      </Card>

      <RecentWorksheets studentId={studentId} />

      <Card className="print:hidden">
        <h3 className="text-lg font-bold text-slate-800">Skill map</h3>
        <p className="mt-1 mb-4 text-sm text-slate-600">
          Every skill in a grade, colored by {report.student.firstName}’s progress.
        </p>
        <SkillMap studentId={studentId} initialGrade={practicedGrade(report)} />
      </Card>
    </div>
  );
}

/** The grade the student practices most (often below their grade level), else their grade. */
function practicedGrade(report: StudentProgressResponse): number {
  const byGrade = new Map<number, number>();
  for (const d of report.domains) {
    for (const s of d.skills) byGrade.set(d.grade, (byGrade.get(d.grade) ?? 0) + s.attempts);
  }
  const [best] = [...byGrade].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  return best?.[0] ?? report.student.gradeLevel;
}

function SummaryTiles({ report }: { report: StudentProgressResponse }) {
  const s = report.summary;
  const tiles: { label: string; value: string; status?: ProgressStatus }[] = [
    { label: 'Mastered', value: String(s.mastered), status: 'mastered' },
    { label: 'Learning', value: String(s.learning), status: 'learning' },
    { label: 'Needs review', value: String(s.needsReview), status: 'needs_review' },
    ...(s.flagged
      ? [{ label: 'Flagged', value: String(s.flagged), status: 'flagged' as const }]
      : []),
    { label: 'Accuracy', value: percent(s.accuracy) },
    { label: 'Problems answered', value: String(s.attempts) },
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 print:grid-cols-6">
      {tiles.map((t) => (
        <div
          key={t.label}
          className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 print:shadow-none"
        >
          <dt className="flex items-center gap-1.5 text-sm text-slate-600">
            {t.status ? <StatusIcon status={t.status} size={16} /> : null}
            {t.label}
          </dt>
          <dd className="mt-1 text-3xl font-bold text-slate-900">{t.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ActivitySection({ studentId }: { studentId: string }) {
  const activity = useStudentActivity(studentId);
  if (activity.isPending) return <Loading />;
  if (activity.error) return <LoadError error={activity.error} retry={() => activity.refetch()} />;
  const weeks = activity.data.pages[0]?.weeks ?? [];
  return (
    <div className="mt-3">
      {weeks.every((w) => w.problems === 0) ? (
        <p className="text-slate-600">No practice in the last {weeks.length} weeks.</p>
      ) : (
        <WeeklyChart weeks={weeks} />
      )}
    </div>
  );
}

function SkillTables({ domains }: { domains: ProgressDomain[] }) {
  const { hash } = useLocation();
  const target = hash.startsWith('#skill-') ? hash.slice(7) : null;
  useEffect(() => {
    if (target) document.getElementById(`skill-${target}`)?.scrollIntoView?.({ block: 'center' });
  }, [target]);

  // Skills without practice problems yet (and never practiced) are left out.
  const shown = domains
    .map((d) => ({ ...d, skills: d.skills.filter((s) => s.available || s.attempts) }))
    .filter((d) => d.skills.length);
  if (!shown.length) return <p className="mt-3 text-slate-600">No skills to show yet.</p>;
  return (
    <div className="mt-4 space-y-5">
      {shown.map((d) => (
        <section key={`${d.grade}-${d.name}`} className="print:break-inside-avoid">
          <h4 className="font-semibold text-slate-700">
            {gradeLabel(d.grade)} · {d.name}
          </h4>
          <div
            className="mt-1 overflow-x-auto"
            tabIndex={0}
            role="region"
            aria-label={`${gradeLabel(d.grade)} ${d.name} skills`}
          >
            <table className="w-full min-w-[32rem] text-left text-sm">
              <thead className="text-slate-500">
                <tr>
                  <th scope="col" className="py-1 pr-3 font-semibold">
                    Skill
                  </th>
                  <th scope="col" className="py-1 pr-3 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="py-1 pr-3 text-right font-semibold">
                    Accuracy
                  </th>
                  <th scope="col" className="py-1 pr-3 text-right font-semibold">
                    Problems
                  </th>
                  <th scope="col" className="py-1 font-semibold">
                    Last practiced
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800 tabular-nums">
                {d.skills.map((s) => (
                  <tr
                    key={s.id}
                    id={`skill-${s.id}`}
                    className={s.id === target ? 'bg-amber-50 outline-2 outline-amber-400' : ''}
                  >
                    <th scope="row" className="py-1.5 pr-3 font-normal">
                      {s.name}
                    </th>
                    <td className="py-1.5 pr-3">
                      <StatusBadge status={s.status} />
                    </td>
                    <td className="py-1.5 pr-3 text-right">{percent(s.accuracy)}</td>
                    <td className="py-1.5 pr-3 text-right">{s.attempts}</td>
                    <td className="py-1.5">
                      {s.lastPracticedAt ? formatDate(s.lastPracticedAt) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

function RecentWorksheets({ studentId }: { studentId: string }) {
  const activity = useStudentActivity(studentId);
  const worksheets = activity.data?.pages.flatMap((p) => p.worksheets) ?? [];
  if (!activity.data) return null;
  return (
    <Card className="print:hidden">
      <h3 className="text-lg font-bold text-slate-800">Finished worksheets</h3>
      {worksheets.length === 0 ? (
        <p className="mt-2 text-slate-600">None yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100" aria-label="Finished worksheets">
          {worksheets.map((w) => (
            <li key={w.id} className="flex items-baseline justify-between gap-3 py-2">
              <span className="min-w-0 text-slate-800">
                {w.skills.join(', ')}
                <span className="text-sm text-slate-500">
                  {' '}
                  · {formatDate(w.completedAt)}
                  {w.mode === 'paper' ? ' · paper' : ''}
                  {w.assignedBy === 'parent' ? ' · home practice' : ''}
                </span>
              </span>
              <span className="shrink-0 font-semibold whitespace-nowrap text-slate-700 tabular-nums">
                {w.correct} of {w.total}
              </span>
            </li>
          ))}
        </ul>
      )}
      {activity.hasNextPage ? (
        <Button
          variant="secondary"
          size="sm"
          className="mt-3"
          disabled={activity.isFetchingNextPage}
          onClick={() => activity.fetchNextPage()}
        >
          {activity.isFetchingNextPage ? 'Loading…' : 'Show more'}
        </Button>
      ) : null}
    </Card>
  );
}

function SkillMap({ studentId, initialGrade }: { studentId: string; initialGrade: number }) {
  const [grade, setGrade] = useState(initialGrade);
  const progress = useStudentProgress(studentId, grade);
  const statuses = new Map<string, ProgressStatus>(
    (progress.data?.domains ?? []).flatMap((d) => d.skills.map((s) => [s.id, s.status] as const)),
  );
  return (
    <div className="space-y-3">
      <StatusLegend />
      <SkillBrowser
        initialGrade={initialGrade}
        onGradeChange={setGrade}
        statusOf={(id) => statuses.get(id) ?? (progress.data ? 'not_started' : undefined)}
      />
    </div>
  );
}
