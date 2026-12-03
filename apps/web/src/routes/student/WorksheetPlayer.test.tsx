import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StudentItem, StudentWorksheetResponse } from '@mathscript/shared';
import { apiError, renderApp, stubApi, studentAuth } from '../../test/harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const me = { 'GET /auth/me': { body: { auth: studentAuth } } };

const item = (n: number, answered = false): StudentItem => ({
  id: `i${n}`,
  position: n,
  skillId: 'k1',
  prompt: [{ type: 'math', latex: `${n} + 1 = \\, ?` }],
  input: { type: 'integer' },
  result: answered ? { response: String(n + 1), isCorrect: true } : null,
});

function worksheet(
  items: StudentItem[],
  over: Partial<StudentWorksheetResponse['worksheet']> = {},
) {
  const answered = items.filter((i) => i.result).length;
  return {
    worksheet: {
      id: 'w1',
      mode: 'interactive' as const,
      source: 'skill' as const,
      status: answered ? ('in_progress' as const) : ('assigned' as const),
      dueAt: null,
      createdAt: '2026-12-01T15:00:00.000Z',
      skills: ['Add within 5'],
      total: items.length,
      answered,
      correct: answered,
      items,
      ...over,
    },
  };
}

const typeAnswer = (digits: string) => {
  for (const d of digits) fireEvent.click(screen.getByRole('button', { name: d }));
};

describe('worksheet player (T8.3, T8.4)', () => {
  it('a student works through a worksheet and sees the summary', async () => {
    const answers: unknown[] = [];
    stubApi({
      ...me,
      'GET /me/worksheets/w1': { body: worksheet([item(1), item(2)]) },
      'POST /me/worksheets/w1/items/i1/answer': (body) => {
        answers.push(body);
        return {
          body: {
            result: 'recorded',
            isCorrect: true,
            correctAnswer: '2',
            explanation: null,
            showLesson: false,
            remaining: 1,
          },
        };
      },
      'POST /me/worksheets/w1/items/i2/answer': (body) => {
        answers.push(body);
        return {
          body: {
            result: 'recorded',
            isCorrect: false,
            correctAnswer: '3',
            explanation: [{ type: 'text', value: '2 and 1 more make 3.' }],
            showLesson: false,
            remaining: 0,
          },
        };
      },
      'POST /me/worksheets/w1/complete': {
        body: {
          worksheetId: 'w1',
          correct: 1,
          total: 2,
          skills: [{ skillId: 'k1', name: 'Add within 5', correct: 1, total: 2 }],
          newlyMastered: [{ skillId: 'k1', name: 'Add within 5' }],
        },
      },
    });
    renderApp('/student/worksheets/w1');
    expect(await screen.findByText('Problem 1 of 2')).toBeTruthy();
    const check = screen.getByRole('button', { name: 'Check' });
    expect(check).toHaveProperty('disabled', true);

    typeAnswer('2');
    fireEvent.click(check);
    expect(await screen.findByText('Great job!')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(await screen.findByText('Problem 2 of 2')).toBeTruthy();
    typeAnswer('4');
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Not quite')).toBeTruthy();
    expect(screen.getByText('2 and 1 more make 3.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));

    expect(await screen.findByText('You finished!')).toBeTruthy();
    expect(screen.getByText(/New skill mastered/)).toBeTruthy();
    expect(answers).toMatchObject([{ response: '2' }, { response: '4' }]);
    expect(typeof (answers[0] as { timeMs: unknown }).timeMs).toBe('number');
  });

  it('resumes at the first unanswered problem', async () => {
    stubApi({
      ...me,
      'GET /me/worksheets/w1': { body: worksheet([item(1, true), item(2, true), item(3)]) },
    });
    renderApp('/student/worksheets/w1');
    expect(await screen.findByText('Problem 3 of 3')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('2');
  });

  it('an unreadable answer gets a hint and can be fixed', async () => {
    stubApi({
      ...me,
      'GET /me/worksheets/w1': { body: worksheet([item(1)]) },
      'POST /me/worksheets/w1/items/i1/answer': {
        body: { result: 'invalid', message: 'Type a whole number.' },
      },
    });
    renderApp('/student/worksheets/w1');
    await screen.findByText('Problem 1 of 1');
    typeAnswer('1');
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Type a whole number.');
    expect(screen.getByRole('button', { name: 'Check' })).toBeTruthy();
  });

  it('paper worksheets are not answered on screen', async () => {
    stubApi({ ...me, 'GET /me/worksheets/w1': { body: worksheet([item(1)], { mode: 'paper' }) } });
    renderApp('/student/worksheets/w1');
    expect(await screen.findByText('This one is on paper')).toBeTruthy();
  });
});

describe('student home (T8.1)', () => {
  it('Practice opens the practice worksheet', async () => {
    const practice = worksheet([item(1)], { id: 'p1', source: 'placement' });
    stubApi({
      ...me,
      'GET /me/worksheets': { body: { worksheets: [] } },
      'POST /me/practice': {
        body: { kind: 'placement', created: true, worksheet: practice.worksheet },
      },
    });
    renderApp('/student');
    expect(await screen.findByText('Nothing right now.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Practice/ }));
    expect(await screen.findByText('Problem 1 of 1')).toBeTruthy();
  });

  it('says so when there is nothing to practice', async () => {
    stubApi({
      ...me,
      'GET /me/worksheets': { body: { worksheets: [] } },
      'POST /me/practice': apiError(
        409,
        'NOTHING_TO_PRACTICE',
        'Nothing to practice yet. Ask your teacher.',
      ),
    });
    renderApp('/student');
    fireEvent.click(await screen.findByRole('button', { name: /Practice/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Nothing to practice yet');
  });

  it('assigned worksheets link to the player', async () => {
    stubApi({
      ...me,
      'GET /me/worksheets': { body: { worksheets: [worksheet([item(1)]).worksheet] } },
    });
    renderApp('/student');
    const list = await screen.findByRole('list', { name: 'Your worksheets' });
    expect(within(list).getByRole('link').getAttribute('href')).toBe('/student/worksheets/w1');
  });
});
