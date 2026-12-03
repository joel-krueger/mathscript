import { Link } from 'react-router';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  gradeLabel,
  type DomainNode,
  type ProgressStatus,
  type SkillNode,
} from '@mathscript/shared';
import { StatusBadge } from '../reports/status';
import { GRADE_OPTIONS } from '../classes/options';
import { LoadError, Loading, SelectField } from '../components/ui';
import { useSkillTree } from './api';

// T4.5: the skill catalog as a collapsible tree (Domain -> Cluster -> Standard -> Skill) with a
// grade selector. In "select" mode each skill gets a checkbox, and domains and clusters get a
// select-all checkbox. Reused for picking worksheet skills (P7) and for reports (P11).

type Props = {
  initialGrade?: number;
  onGradeChange?: (grade: number) => void;
  mode?: 'browse' | 'select';
  /** Selected skill ids (select mode). */
  selected?: ReadonlySet<string>;
  onSelectedChange?: (next: Set<string>) => void;
  /** Which skills can be selected. Default: active skills (pending ones have no problems yet). */
  canSelect?: (skill: SkillNode) => boolean;
  /** T11.5 skill map: a status per skill (browse mode), shown with its icon and label. */
  statusOf?: (skillId: string) => ProgressStatus | undefined;
};

const defaultCanSelect = (skill: SkillNode) => skill.status === 'active';

export function SkillBrowser({
  initialGrade = 0,
  onGradeChange,
  mode = 'browse',
  selected = new Set(),
  onSelectedChange,
  canSelect = defaultCanSelect,
  statusOf,
}: Props) {
  const [grade, setGrade] = useState(initialGrade);
  const tree = useSkillTree(grade);
  const selecting = mode === 'select';

  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(selected);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    onSelectedChange?.(next);
  };
  const selectableIds = (skills: SkillNode[]) => skills.filter(canSelect).map((s) => s.id);

  return (
    <div className="space-y-4">
      <div className="max-w-xs">
        <SelectField
          label="Grade"
          value={String(grade)}
          onChange={(e) => {
            const g = Number(e.target.value);
            setGrade(g);
            onGradeChange?.(g);
          }}
          options={GRADE_OPTIONS}
        />
      </div>
      {tree.isPending ? <Loading label="Loading skills…" /> : null}
      {tree.error ? <LoadError error={tree.error} retry={() => tree.refetch()} /> : null}
      {tree.data && tree.data.domains.length === 0 ? (
        <p className="text-slate-600">No skills for {gradeLabel(grade)} yet.</p>
      ) : null}
      {tree.data?.domains.length ? (
        <ul className="space-y-3" aria-label={`${gradeLabel(grade)} skills`}>
          {tree.data.domains.map((domain) => {
            const domainSkills = skillsOf(domain);
            return (
              <li key={domain.name} className="rounded-2xl bg-white ring-1 ring-slate-200">
                <Group
                  level="domain"
                  title={domain.name}
                  count={domainSkills.length}
                  checkbox={
                    selecting
                      ? groupCheckbox(selectableIds(domainSkills), selected, toggle, domain.name)
                      : null
                  }
                >
                  <ul className="space-y-2 px-4 pb-4">
                    {domain.clusters.map((cluster) => {
                      const clusterSkills = cluster.standards.flatMap((s) => s.skills);
                      return (
                        <li key={cluster.name} className="rounded-xl bg-slate-50">
                          <Group
                            level="cluster"
                            title={cluster.name}
                            count={clusterSkills.length}
                            checkbox={
                              selecting
                                ? groupCheckbox(
                                    selectableIds(clusterSkills),
                                    selected,
                                    toggle,
                                    cluster.name,
                                  )
                                : null
                            }
                          >
                            <ul className="space-y-3 px-4 pb-3">
                              {cluster.standards.map((standard) => (
                                <li key={standard.code}>
                                  <p className="text-sm text-slate-500">
                                    <span className="font-mono font-semibold text-slate-600">
                                      {standard.code}
                                    </span>{' '}
                                    {standard.description}
                                  </p>
                                  <ul className="mt-1 space-y-1">
                                    {standard.skills.map((skill) => (
                                      <SkillRow
                                        key={skill.id}
                                        skill={skill}
                                        selecting={selecting}
                                        enabled={canSelect(skill)}
                                        checked={selected.has(skill.id)}
                                        onToggle={(on) => toggle([skill.id], on)}
                                        status={statusOf?.(skill.id)}
                                      />
                                    ))}
                                  </ul>
                                </li>
                              ))}
                            </ul>
                          </Group>
                        </li>
                      );
                    })}
                  </ul>
                </Group>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

const skillsOf = (domain: DomainNode) =>
  domain.clusters.flatMap((c) => c.standards.flatMap((s) => s.skills));

function groupCheckbox(
  ids: string[],
  selected: ReadonlySet<string>,
  toggle: (ids: string[], on: boolean) => void,
  name: string,
) {
  const count = ids.filter((id) => selected.has(id)).length;
  return (
    <TriStateCheckbox
      label={`Select all in ${name}`}
      checked={ids.length > 0 && count === ids.length}
      indeterminate={count > 0 && count < ids.length}
      disabled={ids.length === 0}
      onChange={(on) => toggle(ids, on)}
    />
  );
}

function TriStateCheckbox({
  label,
  checked,
  indeterminate,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  indeterminate: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      aria-checked={indeterminate ? 'mixed' : checked}
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="h-5 w-5 rounded border-slate-300 disabled:opacity-40"
    />
  );
}

/** A collapsible section; open by default. */
function Group({
  level,
  title,
  count,
  checkbox,
  children,
}: {
  level: 'domain' | 'cluster';
  title: string;
  count: number;
  checkbox: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  const regionId = useId();
  return (
    <>
      <div className={`flex items-center gap-3 ${level === 'domain' ? 'p-4' : 'px-4 py-3'}`}>
        {checkbox}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? regionId : undefined}
          onClick={() => setOpen((o) => !o)}
          className={`flex flex-1 items-center justify-between gap-3 text-left focus:ring-4 focus:ring-indigo-200 focus:outline-none ${
            level === 'domain'
              ? 'text-lg font-bold text-slate-800'
              : 'text-base font-semibold text-slate-700'
          }`}
        >
          <span>{title}</span>
          <span className="shrink-0 text-sm font-normal text-slate-500">
            {count} {count === 1 ? 'skill' : 'skills'} <span aria-hidden>{open ? '▾' : '▸'}</span>
          </span>
        </button>
      </div>
      {open ? <div id={regionId}>{children}</div> : null}
    </>
  );
}

function SkillRow({
  skill,
  selecting,
  enabled,
  checked,
  onToggle,
  status,
}: {
  skill: SkillNode;
  status?: ProgressStatus | undefined;
  selecting: boolean;
  enabled: boolean;
  checked: boolean;
  onToggle: (on: boolean) => void;
}) {
  const pending =
    skill.status === 'pending' ? (
      <span className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-slate-600">
        Coming soon
      </span>
    ) : null;
  if (!selecting) {
    return (
      <li className="flex flex-wrap items-center gap-2 py-1 pl-2 text-slate-800">
        <span>{skill.name}</span>
        {status ? <StatusBadge status={status} /> : null}
        {pending}
        {skill.hasLesson ? (
          <Link
            to={`/skills/${skill.id}/lesson`}
            className="shrink-0 text-sm font-semibold text-indigo-600 hover:underline"
            aria-label={`Lesson: ${skill.name}`}
          >
            Lesson
          </Link>
        ) : null}
      </li>
    );
  }
  return (
    <li>
      <label
        className={`flex items-center gap-3 rounded-lg py-1.5 pl-2 ${
          enabled ? 'cursor-pointer text-slate-800 hover:bg-white' : 'text-slate-400'
        }`}
      >
        <input
          type="checkbox"
          checked={checked}
          disabled={!enabled}
          onChange={(e) => onToggle(e.target.checked)}
          className="h-5 w-5 rounded border-slate-300"
        />
        <span>{skill.name}</span>
        {pending}
      </label>
    </li>
  );
}
