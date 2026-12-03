import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  Assignment,
  ClassSummary,
  RosterStudent,
  SkillTreeResponse,
  WorksheetReviewResponse,
} from '@mathscript/shared';
import { apiError, renderApp, stubApi, studentAuth, teacherAuth } from '../test/harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const me = { 'GET /auth/me': { body: { auth: teacherAuth } } };
const room: ClassSummary = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Room 12 Math',
  gradeLevel: 0,
  classCode: 'MATH23',
  timezone: 'America/Chicago',
  createdAt: '2026-09-01T12:00:00.000Z',
  archivedAt: null,
  studentCount: 2,
};
const amara: RosterStudent = {
  id: '22222222-2222-4222-8222-222222222221',
  firstName: 'Amara',
  lastInitial: 'O',
  gradeLevel: 0,
  studentCode: '1001',
  enrolledAt: '2026-09-01T12:00:00.000Z',
  parentCount: 0,
};
const ben: RosterStudent = {
  ...amara,
  id: '22222222-2222-4222-8222-222222222222',
  firstName: 'Ben',
  studentCode: '1002',
};
const tree: SkillTreeResponse = {
  grade: 0,
  domains: [
    {
      name: 'Counting and Cardinality',
      clusters: [
        {
          name: 'Count',
          standards: [
            {
              code: 'K.CC.B.5',
              description: 'Count up to 20 objects.',
              skills: [
                {
                  id: '33333333-3333-4333-8333-333333333331',
                  slug: 'count-objects-to-10',
                  name: 'Count objects to 10',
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
};
const classRoutes = {
  ...me,
  'GET /classes/11111111-1111-4111-8111-111111111111': { body: { class: room } },
  'GET /classes/11111111-1111-4111-8111-111111111111/students': {
    body: { students: [amara, ben] },
  },
  'GET /skills?grade=0': { body: tree },
};

const assignment: Assignment = {
  batchId: 'b1',
  mode: 'interactive',
  source: 'skill',
  createdAt: '2026-11-30T15:00:00.000Z',
  dueAt: null,
  skills: ['Count objects to 10'],
  itemCount: 10,
  worksheets: [
    {
      worksheetId: 'w1',
      student: { id: 's1', firstName: 'Amara', lastInitial: 'O' },
      status: 'completed',
      completedAt: '2026-11-30T16:00:00.000Z',
      total: 10,
      answered: 10,
      correct: 9,
    },
    {
      worksheetId: 'w2',
      student: { id: 's2', firstName: 'Ben', lastInitial: 'O' },
      status: 'assigned',
      completedAt: null,
      total: 10,
      answered: 0,
      correct: 0,
    },
  ],
};

describe('create worksheet (T7.9)', () => {
  it('assigns chosen skills to some students and returns to the class', async () => {
    const calls = stubApi({
      ...classRoutes,
      'GET /classes/11111111-1111-4111-8111-111111111111/worksheets': { body: { assignments: [] } },
      'POST /worksheets': {
        status: 201,
        body: {
          batchId: 'b1',
          worksheets: [
            {
              id: 'w1',
              studentId: '22222222-2222-4222-8222-222222222222',
              shortCode: 'ABCDEFGH',
              itemCount: 6,
            },
          ],
        },
      },
    });
    renderApp('/teacher/classes/11111111-1111-4111-8111-111111111111/worksheets/new');
    await screen.findByRole('heading', { name: 'New worksheet' });

    // Nothing chosen yet: the form says so without calling the API.
    fireEvent.click(screen.getByRole('button', { name: 'Assign worksheet' }));
    expect(await screen.findByText(/skill/i, { selector: 'p.text-red-700' })).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Some students'));
    fireEvent.click(screen.getByLabelText('Ben O.'));
    fireEvent.click(await screen.findByRole('checkbox', { name: /Count objects to 10/ }));
    fireEvent.change(screen.getByLabelText('Problems'), { target: { value: '6' } });
    fireEvent.change(screen.getByLabelText('Difficulty'), { target: { value: '2' } });
    fireEvent.click(screen.getByLabelText(/^Paper/));
    fireEvent.click(screen.getByRole('button', { name: 'Assign worksheet' }));

    expect(await screen.findByText('Assigned to 1 student.')).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      classId: '11111111-1111-4111-8111-111111111111',
      studentIds: ['22222222-2222-4222-8222-222222222222'],
      mode: 'paper',
      source: 'skill',
      skillIds: ['33333333-3333-4333-8333-333333333331'],
      count: 6,
      difficulty: 2,
      dueAt: null,
    });
  });

  it('adaptive needs no skills and shows API errors', async () => {
    const calls = stubApi({
      ...classRoutes,
      'POST /worksheets': apiError(
        409,
        'NOTHING_TO_PRACTICE',
        'Nobody has anything to practice yet.',
      ),
    });
    renderApp('/teacher/classes/11111111-1111-4111-8111-111111111111/worksheets/new');
    fireEvent.click(await screen.findByLabelText(/^Adaptive/));
    expect(screen.queryByRole('checkbox', { name: /Count objects/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Assign worksheet' }));
    expect(await screen.findByText('Nobody has anything to practice yet.')).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      source: 'adaptive',
      difficulty: 'auto',
    });
  });
});

describe('class assignments (T7.7, T7.10)', () => {
  it('lists progress per student and cancels after confirming', async () => {
    let assignments = [assignment];
    const calls = stubApi({
      ...classRoutes,
      'GET /classes': { body: { classes: [room] } },
      'GET /classes/11111111-1111-4111-8111-111111111111/worksheets': () => ({
        body: { assignments },
      }),
      'POST /classes/11111111-1111-4111-8111-111111111111/assignments/b1/cancel': () => {
        assignments = [];
        return { body: { cancelled: 1 } };
      },
    });
    renderApp('/teacher/classes/11111111-1111-4111-8111-111111111111');
    await screen.findByText('1 of 2 done');
    const list = screen.getByRole('list', { name: 'Assignments' });
    expect(within(list).getByRole('link', { name: 'Amara O.' }).getAttribute('href')).toBe(
      '/teacher/worksheets/w1',
    );
    expect(screen.getByRole('link', { name: 'New worksheet' }).getAttribute('href')).toBe(
      '/teacher/classes/11111111-1111-4111-8111-111111111111/worksheets/new',
    );

    fireEvent.click(within(list).getByRole('button', { name: 'Cancel assignment' }));
    fireEvent.click(within(list).getByRole('button', { name: 'Yes, cancel it' }));
    expect(await screen.findByText('No worksheets assigned yet.')).toBeTruthy();
    expect(
      calls.some(
        (c) => c.path === '/classes/11111111-1111-4111-8111-111111111111/assignments/b1/cancel',
      ),
    ).toBe(true);
  });
});

describe('worksheet review (T7.11)', () => {
  const review: WorksheetReviewResponse = {
    worksheet: {
      id: 'w1',
      shortCode: 'ABCDEFGH',
      mode: 'interactive',
      source: 'skill',
      status: 'in_progress',
      dueAt: null,
      createdAt: '2026-11-30T15:00:00.000Z',
      completedAt: null,
      skills: ['Add within 5'],
      total: 2,
      answered: 1,
      correct: 0,
      student: { id: 's1', firstName: 'Amara', lastInitial: 'O' },
      createdByRole: 'teacher',
      items: [
        {
          id: 'i1',
          position: 1,
          skill: { id: 'k3', name: 'Add within 5' },
          difficulty: 1,
          isReview: false,
          prompt: [{ type: 'text', value: 'What is 2 + 1?' }],
          correctAnswer: '3',
          explanation: null,
          attempt: {
            response: '4',
            isCorrect: false,
            timeMs: 4200,
            source: 'interactive',
            createdAt: '2026-11-30T15:05:00.000Z',
          },
        },
        {
          id: 'i2',
          position: 2,
          skill: { id: 'k3', name: 'Add within 5' },
          difficulty: 1,
          isReview: true,
          prompt: [{ type: 'text', value: 'What is 1 + 1?' }],
          correctAnswer: '2',
          explanation: null,
          attempt: null,
        },
      ],
    },
  };

  it('shows each answer next to the right one, and cancels an open worksheet', async () => {
    const calls = stubApi({
      ...me,
      'GET /worksheets/w1': { body: review },
      'POST /worksheets/w1/cancel': { body: { cancelled: 1 } },
    });
    renderApp('/teacher/worksheets/w1');
    const items = await screen.findByRole('list', { name: 'Problems' });
    await within(items).findByText('What is 2 + 1?');
    expect(within(items).getByText('What is 2 + 1?')).toBeTruthy();
    expect(within(items).getByText(/4 ✗/)).toBeTruthy();
    expect(within(items).getByText('not answered')).toBeTruthy();
    expect(within(items).getByText(/review/)).toBeTruthy();
    expect(screen.getByText(/0 of 2 right · 1 unanswered/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel worksheet' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/worksheets/w1/cancel')).toBe(true));
  });
});

describe('student home', () => {
  it('lists assigned worksheets', async () => {
    stubApi({
      'GET /auth/me': { body: { auth: studentAuth } },
      'GET /me/worksheets': {
        body: {
          worksheets: [
            {
              id: 'w1',
              mode: 'interactive',
              source: 'skill',
              status: 'in_progress',
              dueAt: null,
              createdAt: '2026-11-30T15:00:00.000Z',
              skills: ['Add within 5'],
              total: 10,
              answered: 3,
              correct: 3,
            },
          ],
        },
      },
    });
    renderApp('/student');
    const list = await screen.findByRole('list', { name: 'Your worksheets' });
    expect(within(list).getByText('Add within 5')).toBeTruthy();
    expect(within(list).getByText('3 of 10 done')).toBeTruthy();
  });
});
