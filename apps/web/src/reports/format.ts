import type { Assignment, ProgressStatus, SkillProgress } from '@mathscript/shared';

// Phase 11 report helpers (status labels and colors, list selections).

export const STATUS_INFO: Record<
  ProgressStatus,
  { label: string; fill: string; ink: string; ring: string }
> = {
  not_started: { label: 'Not started', fill: '#f1f5f9', ink: '#64748b', ring: '#cbd5e1' },
  learning: { label: 'Learning', fill: '#257de0', ink: '#ffffff', ring: '#257de0' },
  mastered: { label: 'Mastered', fill: '#0aac23', ink: '#ffffff', ring: '#0aac23' },
  needs_review: { label: 'Needs review', fill: '#fbb315', ink: '#0b0b0b', ring: '#d99400' },
  flagged: { label: 'Flagged', fill: '#dc3c3d', ink: '#ffffff', ring: '#dc3c3d' },
};

export const STATUS_ORDER: ProgressStatus[] = [
  'mastered',
  'learning',
  'needs_review',
  'flagged',
  'not_started',
];

export const percent = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);

/** Skills to work on: flagged first, then needs review, then the lowest-scoring in progress. */
export function skillsToWorkOn(skills: SkillProgress[], count = 3): SkillProgress[] {
  const rank = { flagged: 0, needs_review: 1, learning: 2 } as const;
  return skills
    .filter((s): s is SkillProgress & { status: keyof typeof rank } => s.status in rank)
    .sort((a, b) => rank[a.status] - rank[b.status] || a.masteryScore - b.masteryScore)
    .slice(0, count);
}

/** Open assignments: due ones first (soonest first), then the newest. */
export function openAssignments(assignments: Assignment[]) {
  return assignments
    .filter((a) => a.worksheets.some((w) => w.status === 'assigned' || w.status === 'in_progress'))
    .sort((a, b) =>
      a.dueAt && b.dueAt
        ? a.dueAt.localeCompare(b.dueAt)
        : a.dueAt
          ? -1
          : b.dueAt
            ? 1
            : b.createdAt.localeCompare(a.createdAt),
    );
}
