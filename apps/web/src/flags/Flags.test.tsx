import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TeacherFlag } from '@mathscript/shared';
import { renderApp, stubApi, teacherAuth } from '../test/harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const CLASS = '22222222-2222-4222-8222-222222222222';
const STUDENT = '33333333-3333-4333-8333-333333333333';
const SKILL = '11111111-1111-4111-8111-111111111111';

const flag = (over: Partial<TeacherFlag> = {}): TeacherFlag => ({
  id: 'f1',
  status: 'open',
  reason: '2 of the first 3 answers after the lesson were wrong',
  note: null,
  createdAt: '2026-12-02T15:00:00.000Z',
  resolvedAt: null,
  resolvedBy: null,
  student: { id: STUDENT, firstName: 'Diego', lastInitial: 'R' },
  skill: { id: SKILL, name: 'Add within 5' },
  class: { id: CLASS, name: 'Room K' },
  recentWrong: [
    {
      prompt: [{ type: 'text', value: 'What is 2 + 2?' }],
      response: '5',
      correctAnswer: '4',
      source: 'interactive',
      createdAt: '2026-12-02T14:59:00.000Z',
    },
    {
      prompt: [{ type: 'text', value: 'What is 1 + 3?' }],
      response: null,
      correctAnswer: '4',
      source: 'paper',
      createdAt: '2026-12-02T14:58:00.000Z',
    },
  ],
  ...over,
});

const me = { 'GET /auth/me': { body: { auth: teacherAuth } } };

describe('flag inbox (T10.5)', () => {
  it('the nav badge counts new flags and links to the inbox', async () => {
    stubApi({
      ...me,
      'GET /classes': { body: { classes: [] } },
      'GET /flags?status=open': { body: { flags: [flag(), flag({ id: 'f2' })] } },
    });
    renderApp('/teacher');
    const link = await screen.findByRole('link', { name: 'Flags, 2 new' });
    expect(link.getAttribute('href')).toBe('/teacher/flags');
  });

  it('a teacher works a flag through: details, easier practice, resolve with a note', async () => {
    let current = flag();
    const calls = stubApi({
      ...me,
      'GET /flags?status=open': () => ({
        body: { flags: current.status === 'open' ? [current] : [] },
      }),
      'GET /flags?status=unresolved': () => ({
        body: { flags: current.status === 'resolved' ? [] : [current] },
      }),
      'POST /worksheets': { status: 201, body: { worksheets: [], batchId: 'b1' } },
      'POST /flags/f1/acknowledge': () => {
        current = { ...current, status: 'acknowledged' };
        return { body: { flag: current } };
      },
      'POST /flags/f1/resolve': (body) => {
        current = {
          ...current,
          status: 'resolved',
          note: (body as { note: string }).note,
          resolvedAt: '2026-12-03T10:00:00.000Z',
        };
        return { body: { flag: current } };
      },
    });
    renderApp('/teacher/flags');
    const card = (await screen.findByRole('heading', { name: 'Diego R. · Add within 5' })).closest(
      'li',
    )!;
    const inCard = within(card);
    expect(inCard.getByText('New')).toBeTruthy();
    expect(inCard.getByText(/after the lesson were wrong/)).toBeTruthy();

    fireEvent.click(inCard.getByRole('button', { name: /Show recent wrong answers \(2\)/ }));
    const rows = within(inCard.getByRole('table')).getAllByRole('row');
    expect(rows.map((r) => r.textContent)).toEqual([
      'ProblemDiego saidCorrect',
      'What is 2 + 2?54',
      'What is 1 + 3?marked wrong (paper)4',
    ]);

    fireEvent.click(inCard.getByRole('button', { name: 'Assign easier practice' }));
    expect((await screen.findByRole('status')).textContent).toBe(
      'Assigned 10 easier Add within 5 problems to Diego R.',
    );
    expect(calls.find((c) => c.method === 'POST' && c.path === '/worksheets')?.body).toEqual({
      classId: CLASS,
      studentIds: [STUDENT],
      mode: 'interactive',
      source: 'skill',
      skillIds: [SKILL],
      count: 10,
      difficulty: 1,
    });
    expect(await within(card).findByText('Seen')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('link', { name: /Flags, \d+ new/ })).toBeNull());

    fireEvent.click(within(card).getByRole('button', { name: 'Resolve…' }));
    fireEvent.change(within(card).getByLabelText('Note (optional)'), {
      target: { value: 'Practiced with counters.' },
    });
    fireEvent.click(within(card).getByRole('button', { name: 'Resolve flag' }));
    expect(await screen.findByText('No flags right now. Everyone is on track.')).toBeTruthy();
    expect(calls.find((c) => c.path === '/flags/f1/resolve')?.body).toEqual({
      note: 'Practiced with counters.',
    });
  });

  it('“Mark as seen” acknowledges; the resolved tab shows notes', async () => {
    const calls = stubApi({
      ...me,
      'GET /flags?status=unresolved': { body: { flags: [flag()] } },
      'GET /flags?status=resolved': {
        body: {
          flags: [
            flag({
              id: 'f9',
              status: 'resolved',
              note: 'Better now.',
              resolvedAt: '2026-12-03T10:00:00.000Z',
              resolvedBy: { displayName: 'Ms. Rivera' },
            }),
          ],
        },
      },
      'POST /flags/f1/acknowledge': { body: { flag: flag({ status: 'acknowledged' }) } },
    });
    renderApp('/teacher/flags');
    fireEvent.click(await screen.findByRole('button', { name: 'Mark as seen' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/flags/f1/acknowledge')).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Resolved' }));
    expect(await screen.findByText(/by Ms\. Rivera/)).toBeTruthy();
    expect(screen.getByText('Better now.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Assign easier practice' })).toBeNull();
  });
});
