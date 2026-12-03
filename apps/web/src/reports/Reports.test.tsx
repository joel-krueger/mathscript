import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  Assignment,
  ClassDashboardResponse,
  ClassOverviewResponse,
  SkillProgress,
  StudentActivityResponse,
  StudentProgressResponse,
  TeacherFlag,
} from '@mathscript/shared';
import { parentAuth, renderApp, stubApi, teacherAuth } from '../test/harness';
import { openAssignments, skillsToWorkOn } from './format';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const S = '33333333-3333-4333-8333-333333333333';
const K1 = '11111111-1111-4111-8111-111111111111';
const K2 = '11111111-1111-4111-8111-111111111112';
const K3 = '11111111-1111-4111-8111-111111111113';

const skill = (over: Partial<SkillProgress>): SkillProgress => ({
  id: K1,
  slug: 'add-within-5',
  name: 'Add within 5',
  grade: 0,
  standardCode: 'K.OA.A.5',
  available: true,
  status: 'not_started',
  masteryScore: 0,
  attempts: 0,
  correct: 0,
  accuracy: null,
  lastPracticedAt: null,
  masteredAt: null,
  ...over,
});

const progress: StudentProgressResponse = {
  student: { id: S, firstName: 'Diego', lastInitial: 'R', gradeLevel: 0 },
  grade: null,
  summary: {
    mastered: 1,
    learning: 1,
    needsReview: 0,
    flagged: 1,
    notStarted: 1,
    attempts: 30,
    correct: 21,
    accuracy: 0.7,
    lastPracticedAt: '2026-12-02T15:00:00.000Z',
  },
  domains: [
    {
      grade: 0,
      name: 'Operations and Algebraic Thinking',
      skills: [
        skill({ status: 'flagged', attempts: 10, correct: 4, accuracy: 0.4, masteryScore: 0.2 }),
        skill({
          id: K2,
          slug: 'add-within-10',
          name: 'Add within 10',
          status: 'mastered',
          attempts: 12,
          correct: 11,
          accuracy: 11 / 12,
          masteredAt: '2026-12-01T15:00:00.000Z',
        }),
        skill({
          id: K3,
          slug: 'sub',
          name: 'Subtract within 5',
          status: 'learning',
          attempts: 8,
          correct: 6,
          accuracy: 0.75,
          masteryScore: 0.5,
        }),
        skill({ id: 'p1', slug: 'pending', name: 'Pending skill', available: false }),
      ],
    },
  ],
};

const weeks = Array.from({ length: 12 }, (_, i) => ({
  weekStart: new Date(Date.UTC(2026, 8, 14 + i * 7)).toISOString().slice(0, 10),
  problems: i === 11 ? 10 : i === 10 ? 20 : 0,
  correct: i === 11 ? 8 : i === 10 ? 13 : 0,
}));

const worksheet = (id: string, n: number) => ({
  id,
  completedAt: '2026-12-02T15:00:00.000Z',
  mode: 'interactive' as const,
  source: 'skill' as const,
  assignedBy: n === 2 ? ('parent' as const) : ('teacher' as const),
  skills: [`Skill ${n}`],
  correct: n,
  total: 5,
});

const activity = (page: 1 | 2): StudentActivityResponse => ({
  worksheets: page === 1 ? [worksheet('w1', 1), worksheet('w2', 2)] : [worksheet('w3', 3)],
  nextCursor: page === 1 ? 'w2' : null,
  weeks,
  timeZone: 'America/Chicago',
});

const reportRoutes = {
  [`GET /students/${S}/progress`]: { body: progress },
  [`GET /students/${S}/activity?weeks=12`]: { body: activity(1) },
  [`GET /students/${S}/activity?weeks=12&cursor=w2`]: { body: activity(2) },
};

describe('student report (T11.4, T11.5, T11.9)', () => {
  it('a teacher sees tiles, the weekly chart (and table), skills, and worksheets', async () => {
    stubApi({ 'GET /auth/me': { body: { auth: teacherAuth } }, ...reportRoutes });
    renderApp(`/students/${S}/report`);
    expect(await screen.findByRole('heading', { name: 'Diego R. · Progress report' })).toBeTruthy();
    const tiles = screen.getAllByRole('definition').map((d) => d.textContent);
    expect(tiles).toEqual(['1', '1', '0', '1', '70%', '30']);
    expect(screen.getByRole('link', { name: '← Home' }).getAttribute('href')).toBe('/teacher');

    const chart = await screen.findByRole('img', { name: /30 in all, 21 right \(70%\)/ });
    expect(chart).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show as table' }));
    const table = screen.getByRole('table', { name: 'Problems per week' });
    expect(within(table).getAllByRole('row').at(-1)?.textContent).toMatch(/10880%$/);

    // Pending skills nobody has practiced are left out of the skill tables.
    expect(screen.queryByText('Pending skill')).toBeNull();
    const row = screen.getByRole('rowheader', { name: 'Add within 5' }).closest('tr')!;
    expect(row.textContent).toContain('Flagged');
    expect(row.textContent).toContain('40%');

    const finished = await screen.findByRole('list', { name: 'Finished worksheets' });
    expect(within(finished).getAllByRole('listitem')).toHaveLength(2);
    expect(within(finished).getByText(/home practice/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(within(finished).getAllByRole('listitem')).toHaveLength(3));
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('a parent opens the same report; the skill map colors the grade’s skills', async () => {
    stubApi({
      'GET /auth/me': { body: { auth: parentAuth } },
      ...reportRoutes,
      [`GET /students/${S}/progress?grade=0`]: {
        body: { ...progress, grade: 0 },
      },
      'GET /skills?grade=0': {
        body: {
          grade: 0,
          domains: [
            {
              name: 'Operations and Algebraic Thinking',
              clusters: [
                {
                  name: 'Addition',
                  standards: [
                    {
                      code: 'K.OA.A.5',
                      description: 'Add within 5.',
                      skills: [
                        {
                          id: K1,
                          slug: 'a',
                          name: 'Add within 5',
                          status: 'active',
                          hasLesson: false,
                        },
                        {
                          id: K2,
                          slug: 'b',
                          name: 'Add within 10',
                          status: 'active',
                          hasLesson: false,
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    });
    renderApp(`/students/${S}/report`);
    await screen.findByRole('heading', { name: 'Diego R. · Progress report' });
    expect(screen.getByRole('link', { name: '← Home' }).getAttribute('href')).toBe('/parent');
    const map = await screen.findByRole('list', { name: 'Kindergarten skills' });
    await waitFor(() => expect(within(map).getByText('Mastered')).toBeTruthy());
    expect(within(map).getByText('Flagged')).toBeTruthy();
  });

  it('Print report calls the browser’s print', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    stubApi({ 'GET /auth/me': { body: { auth: teacherAuth } }, ...reportRoutes });
    renderApp(`/students/${S}/report`);
    fireEvent.click(await screen.findByRole('button', { name: 'Print report' }));
    expect(print).toHaveBeenCalled();
  });
});

const overview = (domain: string | null): ClassOverviewResponse => ({
  grade: 0,
  domain,
  domains: ['Counting and Cardinality', 'Operations and Algebraic Thinking'],
  students: [
    { id: S, firstName: 'Diego', lastInitial: 'R' },
    { id: 's2', firstName: 'Fatima', lastInitial: 'S' },
  ],
  skills: [
    {
      id: K1,
      name: 'Add within 5',
      grade: 0,
      domain: 'Operations and Algebraic Thinking',
      standardCode: 'K.OA.A.5',
    },
    ...(domain
      ? []
      : [
          {
            id: K2,
            name: 'Count to 10',
            grade: 0,
            domain: 'Counting and Cardinality',
            standardCode: 'K.CC.B.5',
          },
        ]),
  ],
  statuses: domain
    ? [['flagged'], ['learning']]
    : [
        ['flagged', 'mastered'],
        ['learning', 'not_started'],
      ],
});

describe('class heatmap (T11.6)', () => {
  it('shows every student × skill with links to the student’s skill; filters by domain', async () => {
    const calls = stubApi({
      'GET /auth/me': { body: { auth: teacherAuth } },
      'GET /classes/c1': { body: { class: { id: 'c1', name: 'Room K', gradeLevel: 0 } } },
      'GET /classes/c1/overview': { body: overview(null) },
      'GET /classes/c1/overview?domain=Operations+and+Algebraic+Thinking': {
        body: overview('Operations and Algebraic Thinking'),
      },
    });
    renderApp('/teacher/classes/c1/progress');
    const cell = await screen.findByRole('link', { name: 'Diego R., Add within 5: Flagged' });
    expect(cell.getAttribute('href')).toBe(`/students/${S}/report#skill-${K1}`);
    expect(screen.getByRole('link', { name: 'Fatima S., Count to 10: Not started' })).toBeTruthy();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Student',
      'Add within 5',
      'Count to 10',
    ]);

    fireEvent.change(screen.getByLabelText('Domain'), {
      target: { value: 'Operations and Algebraic Thinking' },
    });
    await waitFor(() => expect(screen.queryByRole('link', { name: /Count to 10/ })).toBeNull());
    expect(calls.some((c) => c.path.includes('domain='))).toBe(true);
  });
});

describe('class dashboard (T11.7)', () => {
  const flag = (id: string, classId: string, name: string): TeacherFlag => ({
    id,
    status: 'open',
    reason: 'Struggling',
    note: null,
    createdAt: '2026-12-02T15:00:00.000Z',
    resolvedAt: null,
    resolvedBy: null,
    student: { id: `st-${id}`, firstName: name, lastInitial: 'X' },
    skill: { id: K1, name: 'Add within 5' },
    class: { id: classId, name: 'Room' },
    recentWrong: [],
  });
  const assignment = (batchId: string, dueAt: string | null, statuses: string[]): Assignment => ({
    batchId,
    mode: 'interactive',
    source: 'skill',
    createdAt: '2026-11-20T15:00:00.000Z',
    dueAt,
    skills: [`Skills ${batchId}`],
    itemCount: 10,
    worksheets: statuses.map((status, i) => ({
      worksheetId: `${batchId}-${i}`,
      student: { id: `s${i}`, firstName: `S${i}`, lastInitial: 'X' },
      status: status as Assignment['worksheets'][number]['status'],
      completedAt: null,
      total: 10,
      answered: 0,
      correct: 0,
    })),
  });

  it('shows flags for this class, open work, inactive students, and the hardest skills', async () => {
    const dashboard: ClassDashboardResponse = {
      timeZone: 'America/Chicago',
      inactive: [
        {
          id: S,
          firstName: 'Diego',
          lastInitial: 'R',
          lastPracticedAt: '2026-11-20T15:00:00.000Z',
        },
        { id: 's9', firstName: 'Zoe', lastInitial: 'Q', lastPracticedAt: null },
      ],
      weakestSkills: [{ id: K1, name: 'Add within 5', students: 4, attempts: 40, accuracy: 0.55 }],
      openFlags: 1,
    };
    stubApi({
      'GET /auth/me': { body: { auth: teacherAuth } },
      'GET /classes/c1': { body: { class: { id: 'c1', name: 'Room K', gradeLevel: 0 } } },
      'GET /classes/c1/dashboard': { body: dashboard },
      'GET /flags?status=unresolved': {
        body: { flags: [flag('f1', 'c1', 'Diego'), flag('f2', 'other', 'Elsewhere')] },
      },
      'GET /classes/c1/worksheets': {
        body: {
          assignments: [
            assignment('done', '2026-11-25T05:00:00.000Z', ['completed', 'completed']),
            assignment('nodue', null, ['in_progress', 'assigned']),
            assignment('due', '2099-01-01T05:00:00.000Z', ['completed', 'in_progress', 'assigned']),
          ],
        },
      },
    });
    renderApp('/teacher/classes/c1/dashboard');
    expect(await screen.findByRole('heading', { name: 'Room K · Dashboard' })).toBeTruthy();
    const flags = await screen.findByRole('list', { name: 'Flags in this class' });
    expect(
      within(flags)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Diego X. · Add within 5New']);
    const open = await screen.findByRole('list', { name: 'Open worksheets' });
    expect(
      within(open)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      expect.stringMatching(/^Skills dueDue .* · 1 of 3 done · 1 in progress$/),
      expect.stringMatching(/^Skills nodueAssigned .* · 0 of 2 done · 1 in progress$/),
    ]);
    const inactive = screen.getByRole('list', { name: 'Haven’t practiced' });
    expect(within(inactive).getByText('never')).toBeTruthy();
    expect(within(inactive).getByRole('link', { name: 'Diego R.' }).getAttribute('href')).toBe(
      `/students/${S}/report`,
    );
    expect(screen.getByRole('list', { name: 'Hardest skills' }).textContent).toContain('55%');
  });
});

describe('parent dashboard (T11.8)', () => {
  it('each child card shows this week, recently mastered, and skills to work on', async () => {
    vi.setSystemTime(new Date('2026-12-03T15:00:00.000Z'));
    stubApi({
      'GET /auth/me': { body: { auth: parentAuth } },
      'GET /parent/children': {
        body: {
          children: [
            {
              id: S,
              firstName: 'Diego',
              lastInitial: 'R',
              gradeLevel: 0,
              classes: [{ id: 'c1', name: 'Room K' }],
            },
          ],
        },
      },
      [`GET /students/${S}/progress`]: { body: progress },
      [`GET /students/${S}/activity?weeks=1`]: {
        body: { ...activity(1), weeks: weeks.slice(-1) },
      },
    });
    renderApp('/parent');
    expect(await screen.findByText('10 problems, 80% right')).toBeTruthy();
    expect(screen.getByText('Recently mastered')).toBeTruthy();
    expect(screen.getByText('Add within 10')).toBeTruthy();
    const workOn = screen.getByText('To work on').nextElementSibling!;
    expect(
      within(workOn as HTMLElement)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Add within 5Flagged', 'Subtract within 5Learning']);
    expect(screen.getByRole('link', { name: 'Progress report' }).getAttribute('href')).toBe(
      `/students/${S}/report`,
    );
    expect(screen.getByRole('link', { name: 'Print practice' }).getAttribute('href')).toBe(
      `/parent/children/${S}/worksheets/new`,
    );
    vi.useRealTimers();
  });
});

describe('report helpers', () => {
  it('skills to work on: flagged, needs review, then the weakest in progress', () => {
    const list = skillsToWorkOn([
      skill({ id: 'a', status: 'learning', masteryScore: 0.6 }),
      skill({ id: 'b', status: 'mastered' }),
      skill({ id: 'c', status: 'learning', masteryScore: 0.2 }),
      skill({ id: 'd', status: 'needs_review' }),
      skill({ id: 'e', status: 'flagged' }),
    ]);
    expect(list.map((s) => s.id)).toEqual(['e', 'd', 'c']);
  });

  it('open assignments: due soonest first, then newest without a due date', () => {
    const a = (batchId: string, dueAt: string | null, createdAt: string) =>
      ({
        batchId,
        dueAt,
        createdAt,
        worksheets: [{ status: 'assigned' }],
      }) as unknown as Assignment;
    expect(
      openAssignments([
        a('n1', null, '2026-11-01'),
        a('d2', '2026-12-09', '2026-11-01'),
        a('n2', null, '2026-11-05'),
        a('d1', '2026-12-04', '2026-11-01'),
      ]).map((x) => x.batchId),
    ).toEqual(['d1', 'd2', 'n2', 'n1']);
  });
});
