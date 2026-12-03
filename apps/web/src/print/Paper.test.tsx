import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ParentChild, ReviewWorksheet, SkillTreeResponse } from '@mathscript/shared';
import { apiError, parentAuth, renderApp, stubApi, teacherAuth } from '../test/harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const asTeacher = { 'GET /auth/me': { body: { auth: teacherAuth } } };
const asParent = { 'GET /auth/me': { body: { auth: parentAuth } } };

const STUDENT = '22222222-2222-4222-8222-222222222221';
const SKILL = '33333333-3333-4333-8333-333333333331';

const item = (n: number, attempt: ReviewWorksheet['items'][number]['attempt'] = null) => ({
  id: `i${n}`,
  position: n,
  skill: { id: 'k1', name: 'Add within 5' },
  difficulty: 1,
  isReview: false,
  prompt: [{ type: 'text' as const, value: `What is ${n} + 1?` }],
  correctAnswer: String(n + 1),
  explanation: null,
  attempt,
});

function sheet(over: Partial<ReviewWorksheet> = {}): ReviewWorksheet {
  return {
    id: 'w1',
    shortCode: 'K7M2QX9P',
    mode: 'paper',
    source: 'skill',
    status: 'assigned',
    dueAt: null,
    createdAt: '2026-12-01T15:00:00.000Z',
    completedAt: null,
    skills: ['Add within 5'],
    total: 3,
    answered: 0,
    correct: 0,
    student: { id: STUDENT, firstName: 'Amara', lastInitial: 'O' },
    createdByRole: 'teacher',
    items: [item(1), item(2), item(3)],
    ...over,
  };
}

describe('printing (T9.1, T9.2)', () => {
  it('the worksheet has name and date lines and the code, but no answers', async () => {
    stubApi({ ...asTeacher, 'GET /worksheets/w1': { body: { worksheet: sheet() } } });
    renderApp('/print/worksheets/w1');
    const page = await screen.findByRole('article', { name: 'Worksheet for Amara O.' });
    expect(within(page).getByText('Name:')).toBeTruthy();
    expect(within(page).getByText('Date:')).toBeTruthy();
    expect(within(page).getAllByText('K7M2QX9P')).toHaveLength(2); // header and footer
    expect(within(page).getAllByRole('listitem')).toHaveLength(3);
    expect(within(page).queryByText('2')).toBeNull();
    expect(screen.getByRole('link', { name: 'Show the answer key' }).getAttribute('href')).toBe(
      '/print/worksheets/w1/key',
    );
  });

  it('the answer key fills in the answers', async () => {
    stubApi({ ...asTeacher, 'GET /worksheets/w1': { body: { worksheet: sheet() } } });
    renderApp('/print/worksheets/w1/key');
    const page = await screen.findByRole('article', { name: 'Answer key for Amara O.' });
    expect(within(page).getByText('2')).toBeTruthy();
    expect(within(page).getByText('4')).toBeTruthy();
  });

  it('a batch prints one worksheet per student', async () => {
    const ben = sheet({ id: 'w2', student: { id: 's2', firstName: 'Ben', lastInitial: 'K' } });
    stubApi({
      ...asTeacher,
      'GET /worksheets/batches/b1': { body: { worksheets: [sheet(), ben] } },
    });
    renderApp('/print/batch/b1');
    expect(await screen.findAllByRole('article')).toHaveLength(2);
    expect(screen.getByText(/for 2 students, one per page/)).toBeTruthy();
  });
});

describe('entering paper results (T9.4)', () => {
  it('finds a worksheet by code and saves ✓/✗ marks', async () => {
    let saved: unknown;
    stubApi({
      ...asTeacher,
      'GET /worksheets/by-code/K7M2QX9P': { body: { worksheetId: 'w1' } },
      'GET /worksheets/w1': { body: { worksheet: sheet() } },
      'POST /worksheets/w1/results': (body) => {
        saved = body;
        return {
          body: {
            worksheet: sheet({
              status: 'completed',
              answered: 3,
              correct: 2,
              items: [
                item(1, {
                  response: null,
                  isCorrect: false,
                  timeMs: null,
                  source: 'paper',
                  createdAt: '',
                }),
                item(2, {
                  response: null,
                  isCorrect: true,
                  timeMs: null,
                  source: 'paper',
                  createdAt: '',
                }),
                item(3, {
                  response: null,
                  isCorrect: true,
                  timeMs: null,
                  source: 'paper',
                  createdAt: '',
                }),
              ],
            }),
          },
        };
      },
    });
    renderApp('/results');
    fireEvent.change(await screen.findByLabelText('Worksheet code'), {
      target: { value: 'k7m2qx9p' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Find worksheet' }));

    const problems = await screen.findByRole('list', { name: 'Problems' });
    const save = screen.getByRole('button', { name: 'Save results' });
    expect(save).toHaveProperty('disabled', true);
    fireEvent.click(within(problems).getAllByRole('button', { name: 'Wrong' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Mark the rest right' }));
    expect(screen.getByText('3 of 3 marked')).toBeTruthy();
    fireEvent.click(save);

    expect(await screen.findByText('Saved. 2 of 3 right.')).toBeTruthy();
    expect(saved).toEqual({
      marks: [
        { itemId: 'i1', isCorrect: false },
        { itemId: 'i2', isCorrect: true },
        { itemId: 'i3', isCorrect: true },
      ],
    });
  });

  it('an unknown code shows on the field', async () => {
    stubApi({
      ...asTeacher,
      'GET /worksheets/by-code/ZZZZZZZZ': apiError(
        404,
        'WORKSHEET_NOT_FOUND',
        'No worksheet with that code',
        {
          field: 'code',
        },
      ),
    });
    renderApp('/results');
    fireEvent.change(await screen.findByLabelText('Worksheet code'), {
      target: { value: 'ZZZZZZZZ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Find worksheet' }));
    expect(await screen.findByText('No worksheet with that code')).toBeTruthy();
  });

  it('a parent can’t enter results on teacher work', async () => {
    stubApi({ ...asParent, 'GET /worksheets/w1': { body: { worksheet: sheet() } } });
    renderApp('/results/w1');
    expect(
      await screen.findByText('Your child’s teacher enters results for this worksheet.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save results' })).toBeNull();
  });
});

describe('parent paper practice (T9.3)', () => {
  const child: ParentChild = {
    id: STUDENT,
    firstName: 'Amara',
    lastInitial: 'O',
    gradeLevel: 0,
    classes: [{ id: 'c1', name: 'Room K' }],
  };
  const tree: SkillTreeResponse = {
    grade: 0,
    domains: [
      {
        name: 'Operations',
        clusters: [
          {
            name: 'Add',
            standards: [
              {
                code: 'K.OA.A.5',
                description: 'Add within 5.',
                skills: [
                  {
                    id: SKILL,
                    slug: 'add-within-5',
                    name: 'Add within 5',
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

  it('makes a worksheet by skill and opens it for printing', async () => {
    let sent: unknown;
    stubApi({
      ...asParent,
      'GET /parent/children': { body: { children: [child] } },
      'GET /skills?grade=0': { body: tree },
      [`POST /students/${STUDENT}/worksheets`]: (body) => {
        sent = body;
        return {
          status: 201,
          body: {
            batchId: null,
            worksheets: [{ id: 'w1', studentId: STUDENT, shortCode: 'K7M2QX9P', itemCount: 3 }],
          },
        };
      },
      'GET /worksheets/w1': { body: { worksheet: sheet({ createdByRole: 'parent' }) } },
    });
    renderApp(`/parent/children/${STUDENT}/worksheets/new`);
    fireEvent.click(await screen.findByLabelText('Skills I choose'));
    fireEvent.click(await screen.findByRole('checkbox', { name: /Add within 5/ }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Problems' }), {
      target: { value: '3' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Make and print' }));
    expect(await screen.findByRole('article', { name: 'Worksheet for Amara O.' })).toBeTruthy();
    expect(sent).toEqual({ source: 'skill', skillIds: [SKILL], count: 3, difficulty: 'auto' });
  });

  it('lists the child’s worksheets with print, key, and results links', async () => {
    stubApi({
      ...asParent,
      'GET /parent/children': { body: { children: [child] } },
      [`GET /students/${STUDENT}/worksheets`]: {
        body: {
          worksheets: [{ ...sheet({ createdByRole: 'parent' }), items: undefined }],
        },
      },
    });
    renderApp(`/parent/children/${STUDENT}`);
    const list = await screen.findByRole('list', { name: 'Worksheets' });
    expect(within(list).getByRole('link', { name: 'Print' }).getAttribute('href')).toBe(
      '/print/worksheets/w1',
    );
    expect(within(list).getByRole('link', { name: 'Enter results' }).getAttribute('href')).toBe(
      '/results/w1',
    );
  });
});
