import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SkillTreeResponse } from '@mathscript/shared';
import { renderApp, stubApi, teacherAuth } from '../test/harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const kTree: SkillTreeResponse = {
  grade: 0,
  domains: [
    {
      name: 'Counting and Cardinality',
      clusters: [
        {
          name: 'Count to tell the number of objects',
          standards: [
            {
              code: 'K.CC.B.5',
              description: 'Count up to 20 objects.',
              skills: [
                {
                  id: 'k1',
                  slug: 'count-objects-to-10',
                  name: 'Count objects to 10',
                  status: 'active',
                  hasLesson: false,
                },
                {
                  id: 'k2',
                  slug: 'count-objects-to-20',
                  name: 'Count objects to 20',
                  status: 'pending',
                  hasLesson: false,
                },
              ],
            },
          ],
        },
        {
          name: 'Compare numbers',
          standards: [
            {
              code: 'K.CC.C.7',
              description: 'Compare two numbers.',
              skills: [
                {
                  id: 'k3',
                  slug: 'compare-numbers-to-10',
                  name: 'Compare numbers to 10',
                  status: 'active',
                  hasLesson: false,
                },
              ],
            },
          ],
        },
      ],
    },
    {
      name: 'Operations and Algebraic Thinking',
      clusters: [
        {
          name: 'Add and subtract',
          standards: [
            {
              code: 'K.OA.A.5',
              description: 'Add and subtract within 5.',
              skills: [
                {
                  id: 'k4',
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

function stub() {
  return stubApi({
    'GET /auth/me': { body: { auth: teacherAuth } },
    'GET /skills?grade=0': { body: kTree },
    'GET /skills?grade=4': { body: { grade: 4, domains: [] } },
  });
}

describe('SkillBrowser (T4.5)', () => {
  it('shows the tree for the chosen grade, in order, with pending skills marked', async () => {
    stub();
    renderApp('/skills');
    const tree = await screen.findByRole('list', { name: 'Kindergarten skills' });
    const domains = within(tree).getAllByRole('button', { expanded: true });
    expect(domains.map((b) => b.textContent?.replace(/\d+ skills?.*/, ''))).toEqual([
      'Counting and Cardinality',
      'Count to tell the number of objects',
      'Compare numbers',
      'Operations and Algebraic Thinking',
      'Add and subtract',
    ]);
    expect(within(tree).getByText('K.CC.B.5')).toBeTruthy();
    expect(within(tree).getAllByText('Coming soon')).toHaveLength(1);
    expect(within(tree).queryByRole('checkbox')).toBeNull();
  });

  it('collapses and expands groups', async () => {
    stub();
    renderApp('/skills');
    const button = await screen.findByRole('button', { name: /^Compare numbers/ });
    expect(screen.getByText('Compare numbers to 10')).toBeTruthy();
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Compare numbers to 10')).toBeNull();
    fireEvent.click(button);
    expect(screen.getByText('Compare numbers to 10')).toBeTruthy();
  });

  it('switches grades and says when a grade has no skills yet', async () => {
    stub();
    renderApp('/skills');
    await screen.findByRole('list', { name: 'Kindergarten skills' });
    fireEvent.change(screen.getByLabelText('Grade'), { target: { value: '4' } });
    expect(await screen.findByText('No skills for Grade 4 yet.')).toBeTruthy();
  });

  it('select mode: skill checkboxes, select-all per group, pending skills disabled', async () => {
    stub();
    renderApp('/skills');
    await screen.findByRole('list', { name: 'Kindergarten skills' });
    fireEvent.click(screen.getByLabelText('Try selecting skills'));

    const pending = screen.getByRole('checkbox', { name: /Count objects to 20/ });
    expect((pending as HTMLInputElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('checkbox', { name: /Count objects to 10/ }));
    expect(screen.getByRole('status').textContent).toBe('1 skill selected');
    const domainBox = screen.getByRole('checkbox', {
      name: 'Select all in Counting and Cardinality',
    }) as HTMLInputElement;
    expect(domainBox.indeterminate).toBe(true);
    // The cluster with only that active skill is fully selected.
    expect(
      (
        screen.getByRole('checkbox', {
          name: 'Select all in Count to tell the number of objects',
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);

    fireEvent.click(domainBox);
    expect(screen.getByRole('status').textContent).toBe('2 skills selected');
    expect(domainBox.checked).toBe(true);
    expect(domainBox.indeterminate).toBe(false);

    fireEvent.click(domainBox);
    expect(screen.getByRole('status').textContent).toBe('0 skills selected');
  });
});
