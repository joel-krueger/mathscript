import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ParentChild } from '@mathscript/shared';
import { apiError, parentAuth, renderApp, stubApi } from '../../test/harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const me = { 'GET /auth/me': { body: { auth: parentAuth } } };
const amara: ParentChild = {
  id: 's1',
  firstName: 'Amara',
  lastInitial: 'O',
  gradeLevel: 3,
  classes: [{ id: 'c1', name: 'Room 12 Math' }],
};
const ben: ParentChild = { ...amara, id: 's2', firstName: 'Ben', gradeLevel: 0, classes: [] };

describe('parent home (T3.9)', () => {
  it('a parent with two children sees two cards', async () => {
    stubApi({ ...me, 'GET /parent/children': { body: { children: [amara, ben] } } });
    renderApp('/parent');
    const list = await screen.findByRole('list', { name: 'Your children' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByText('Room 12 Math')).toBeTruthy();
    expect(within(list).getByText('Kindergarten')).toBeTruthy();
    expect(within(list).getByText('Not in a class right now')).toBeTruthy();
  });
});

describe('add a child (T3.8)', () => {
  it('validates, shows API errors, and shows the child after redeeming', async () => {
    let children: ParentChild[] = [];
    const calls = stubApi({
      ...me,
      'GET /parent/children': () => ({ body: { children } }),
      'POST /parent/invites/redeem': (body) => {
        if ((body as { code: string }).code === 'EXPEREDX') {
          return apiError(400, 'INVITE_CODE_EXPIRED', 'That invite code has expired.', {
            field: 'code',
          });
        }
        children = [amara];
        return { status: 201, body: { child: amara } };
      },
    });
    renderApp('/parent');
    fireEvent.click(await screen.findByRole('link', { name: 'Enter an invite code' }));

    const input = await screen.findByLabelText('Invite code');
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add child' }));
    expect(await screen.findByText('Invite codes have 8 letters and numbers')).toBeTruthy();

    fireEvent.change(input, { target: { value: 'expe-redx' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add child' }));
    expect(await screen.findByText('That invite code has expired.')).toBeTruthy();

    fireEvent.change(input, { target: { value: 'ABCD-EFGH' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add child' }));
    const list = await screen.findByRole('list', { name: 'Your children' });
    expect(within(list).getByText('Amara O.')).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST').at(-1)?.body).toEqual({ code: 'ABCDEFGH' });
  });
});
