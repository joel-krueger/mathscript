import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { gradeLabel } from '@mathscript/shared';
import { useClass } from '../classes/api';
import { GRADE_OPTIONS } from '../classes/options';
import { Card, LoadError, Loading, SelectField } from '../components/ui';
import { useClassOverview } from './api';
import { STATUS_INFO } from './format';
import { StatusIcon, StatusLegend } from './status';

/**
 * T11.6: the class heatmap, students × skills, filtered by grade and domain. Headers stick while
 * the grid scrolls; each cell opens that student's report at that skill.
 */
export function ClassProgressPage() {
  const { classId = '' } = useParams();
  const cls = useClass(classId);
  const [grade, setGrade] = useState<number>();
  const [domain, setDomain] = useState('');
  const overview = useClassOverview(classId, grade, domain || undefined);
  const data = overview.data;

  return (
    <div className="space-y-5">
      <Link
        to={`/teacher/classes/${classId}/dashboard`}
        className="text-sm font-semibold text-indigo-700 hover:underline"
      >
        ← Class dashboard
      </Link>
      <h2 className="text-2xl font-bold text-slate-800">
        {cls.data ? `${cls.data.class.name} · ` : ''}Progress grid
      </h2>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-44">
          <SelectField
            label="Grade"
            value={String(grade ?? data?.grade ?? cls.data?.class.gradeLevel ?? 0)}
            onChange={(e) => {
              setGrade(Number(e.target.value));
              setDomain('');
            }}
            options={GRADE_OPTIONS}
          />
        </div>
        <div className="w-72 max-w-full">
          <SelectField
            label="Domain"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            options={[
              { value: '', label: 'All domains' },
              ...(data?.domains ?? []).map((d) => ({ value: d, label: d })),
            ]}
          />
        </div>
      </div>
      <StatusLegend />
      {overview.isPending ? (
        <Loading />
      ) : overview.error ? (
        <LoadError error={overview.error} retry={() => overview.refetch()} />
      ) : !data || data.students.length === 0 ? (
        <Card>
          <p className="text-slate-700">No students in this class yet.</p>
        </Card>
      ) : data.skills.length === 0 ? (
        <Card>
          <p className="text-slate-700">
            No {gradeLabel(data.grade)} skills have practice problems yet.
          </p>
        </Card>
      ) : (
        <div
          className="max-h-[70vh] overflow-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200"
          tabIndex={0}
          role="region"
          aria-label="Progress grid"
        >
          <table className="border-separate border-spacing-0 text-sm">
            <caption className="sr-only">
              Each student’s status on each {gradeLabel(data.grade)} skill
            </caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="sticky top-0 left-0 z-30 border-b border-slate-200 bg-white px-3 py-2 text-left align-bottom font-semibold text-slate-600"
                >
                  Student
                </th>
                {data.skills.map((s) => (
                  <th
                    key={s.id}
                    scope="col"
                    title={`${s.name} (${s.standardCode})`}
                    className="sticky top-0 z-20 h-52 border-b border-slate-200 bg-white px-1 pb-2 align-bottom font-normal text-slate-700"
                  >
                    <span className="inline-block max-h-48 overflow-hidden text-left [writing-mode:vertical-rl] rotate-180 whitespace-nowrap text-ellipsis">
                      {s.name}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.students.map((st, i) => {
                const name = `${st.firstName} ${st.lastInitial}.`;
                return (
                  <tr key={st.id} className="group">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 border-b border-slate-100 bg-white px-3 py-1 text-left font-semibold whitespace-nowrap text-slate-800 group-hover:bg-slate-50"
                    >
                      <Link to={`/students/${st.id}/report`} className="hover:underline">
                        {name}
                      </Link>
                    </th>
                    {data.skills.map((s, j) => {
                      const status = data.statuses[i]?.[j] ?? 'not_started';
                      return (
                        <td
                          key={s.id}
                          className="border-b border-slate-100 p-0.5 text-center group-hover:bg-slate-50"
                        >
                          <Link
                            to={`/students/${st.id}/report#skill-${s.id}`}
                            aria-label={`${name}, ${s.name}: ${STATUS_INFO[status].label}`}
                            title={`${name} · ${s.name}: ${STATUS_INFO[status].label}`}
                            className="inline-flex rounded-md p-0.5 hover:ring-2 hover:ring-indigo-300 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                          >
                            <StatusIcon status={status} size={22} />
                          </Link>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
