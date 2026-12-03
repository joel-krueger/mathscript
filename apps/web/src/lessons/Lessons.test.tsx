import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LessonResponse, StudentItem } from '@mathscript/shared';
import { renderApp, stubApi, studentAuth, teacherAuth } from '../test/harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SKILL = '11111111-1111-4111-8111-111111111111';

const lesson: LessonResponse = {
  lesson: {
    id: 'l1',
    skill: { id: SKILL, name: 'Add within 5' },
    title: 'Adding up to 5',
    version: 2,
    blocks: [
      { type: 'heading', text: 'Putting groups together' },
      {
        type: 'paragraph',
        inline: [
          { type: 'text', value: 'When we ' },
          { type: 'text', value: 'add', bold: true },
          { type: 'text', value: ', we count them all.' },
        ],
      },
      { type: 'list', items: [[{ type: 'text', value: 'Count the first group.' }]] },
      { type: 'visual', visual: { kind: 'tenFrame', filled: 4 } },
      {
        type: 'example',
        difficulty: 1,
        prompt: [{ type: 'text', value: 'What is 2 + 1?' }],
        answer: '3',
        steps: [
          { type: 'text', value: 'Start at 2.' },
          { type: 'text', value: 'Count 1 more: 3.' },
        ],
      },
    ],
  },
};

describe('lesson viewer (T10.2)', () => {
  it('a teacher previews a lesson and steps through the worked example', async () => {
    stubApi({
      'GET /auth/me': { body: { auth: teacherAuth } },
      [`GET /skills/${SKILL}/lesson`]: { body: lesson },
    });
    renderApp(`/skills/${SKILL}/lesson`);
    expect(await screen.findByRole('heading', { name: 'Adding up to 5' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Putting groups together' })).toBeTruthy();
    expect(screen.getByText('add').tagName).toBe('STRONG');
    expect(screen.getByText('Count the first group.')).toBeTruthy();
    expect(screen.getByText(/version 2/)).toBeTruthy();

    const example = screen.getByRole('region', { name: 'Example 1' });
    expect(within(example).getByText('What is 2 + 1?')).toBeTruthy();
    expect(within(example).queryByText('Start at 2.')).toBeNull();
    fireEvent.click(within(example).getByRole('button', { name: 'Show me how' }));
    expect(within(example).getByText('Start at 2.')).toBeTruthy();
    expect(within(example).queryByText('Count 1 more: 3.')).toBeNull();
    fireEvent.click(within(example).getByRole('button', { name: 'Next step' }));
    expect(within(example).getByText('Count 1 more: 3.')).toBeTruthy();
    fireEvent.click(within(example).getByRole('button', { name: 'Show the answer' }));
    expect(within(example).getByText(/The answer is/).textContent).toContain('3');
    expect(within(example).queryByRole('button')).toBeNull();
  });

  it('says so when a skill has no lesson', async () => {
    stubApi({ 'GET /auth/me': { body: { auth: teacherAuth } } });
    renderApp(`/skills/${SKILL}/lesson`);
    expect(await screen.findByText('This skill doesn’t have a lesson yet.')).toBeTruthy();
  });
});

describe('lessons in the player (T10.3)', () => {
  const item = (n: number): StudentItem => ({
    id: `i${n}`,
    position: n,
    skillId: SKILL,
    prompt: [{ type: 'math', latex: `${n} + 1 = \\, ?` }],
    input: { type: 'integer' },
    result: null,
  });
  const worksheet = {
    worksheet: {
      id: 'w1',
      mode: 'interactive' as const,
      source: 'skill' as const,
      status: 'in_progress' as const,
      dueAt: null,
      createdAt: '2026-12-01T15:00:00.000Z',
      skills: ['Add within 5'],
      total: 2,
      answered: 0,
      correct: 0,
      items: [item(1), item(2)],
    },
  };
  const wrong = (showLesson: boolean) => ({
    body: {
      result: 'recorded',
      isCorrect: false,
      correctAnswer: '2',
      explanation: null,
      showLesson,
      remaining: 1,
    },
  });

  it('the Help button opens the lesson; Escape returns to the same problem', async () => {
    stubApi({
      'GET /auth/me': { body: { auth: studentAuth } },
      'GET /me/worksheets/w1': { body: worksheet },
      [`GET /skills/${SKILL}/lesson`]: { body: lesson },
    });
    renderApp('/student/worksheets/w1');
    await screen.findByText('Problem 1 of 2');
    const help = await screen.findByRole('button', { name: 'Help: see the lesson' });
    help.focus(); // a real click focuses the button; jsdom doesn't
    fireEvent.click(help);
    const dialog = screen.getByRole('dialog', { name: /Help/ });
    expect(within(dialog).getByRole('heading', { name: 'Adding up to 5' })).toBeTruthy();
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Problem 1 of 2')).toBeTruthy();
    expect(document.activeElement).toBe(help);
  });

  it('no lesson, no Help button', async () => {
    stubApi({
      'GET /auth/me': { body: { auth: studentAuth } },
      'GET /me/worksheets/w1': { body: worksheet },
    });
    renderApp('/student/worksheets/w1');
    await screen.findByText('Problem 1 of 2');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: /Help/ })).toBeNull();
  });

  it('when the answer says showLesson, “Let’s review!” opens the lesson, then the worksheet goes on', async () => {
    stubApi({
      'GET /auth/me': { body: { auth: studentAuth } },
      'GET /me/worksheets/w1': { body: worksheet },
      [`GET /skills/${SKILL}/lesson`]: { body: lesson },
      'POST /me/worksheets/w1/items/i1/answer': wrong(true),
    });
    renderApp('/student/worksheets/w1');
    await screen.findByRole('button', { name: 'Help: see the lesson' });
    fireEvent.click(screen.getByRole('button', { name: '5' }));
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Not quite')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Let’s review!' }));
    const dialog = screen.getByRole('dialog', { name: /Let’s review!/ });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep going' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('Problem 2 of 2')).toBeTruthy();
  });

  it('a wrong answer without showLesson just shows Next', async () => {
    stubApi({
      'GET /auth/me': { body: { auth: studentAuth } },
      'GET /me/worksheets/w1': { body: worksheet },
      [`GET /skills/${SKILL}/lesson`]: { body: lesson },
      'POST /me/worksheets/w1/items/i1/answer': wrong(false),
    });
    renderApp('/student/worksheets/w1');
    await screen.findByRole('button', { name: 'Help: see the lesson' });
    fireEvent.click(screen.getByRole('button', { name: '5' }));
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    await screen.findByText('Not quite');
    expect(screen.getByRole('button', { name: 'Next' })).toBeTruthy();
  });
});

describe('skill catalog (T10.2)', () => {
  it('links skills that have a lesson', async () => {
    stubApi({
      'GET /auth/me': { body: { auth: teacherAuth } },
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
                          id: SKILL,
                          slug: 'a',
                          name: 'Add within 5',
                          status: 'active',
                          hasLesson: true,
                        },
                        {
                          id: 'x',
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
    renderApp('/skills');
    const link = await screen.findByRole('link', { name: 'Lesson: Add within 5' });
    expect(link.getAttribute('href')).toBe(`/skills/${SKILL}/lesson`);
    expect(screen.queryByRole('link', { name: 'Lesson: Add within 10' })).toBeNull();
  });
});
