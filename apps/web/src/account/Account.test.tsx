import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminUserLookupResponse, ParentChild, PublicAuth } from '@mathscript/shared';
import { apiError, parentAuth, renderApp, stubApi, teacherAuth } from '../test/harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const me = (auth: PublicAuth | null) => ({ 'GET /auth/me': { body: { auth } } });
const sent = {
  status: 201,
  body: { requestId: 'r1', sentTo: 'pa•••@example.com', expiresAt: '2026-12-03T12:30:00.000Z' },
};
const S = '33333333-3333-4333-8333-333333333333';
const amara: ParentChild = {
  id: S,
  firstName: 'Amara',
  lastInitial: 'O',
  gradeLevel: 0,
  classes: [],
};

describe('password reset (T12.3)', () => {
  it('asks for a link from the sign-in page', async () => {
    const calls = stubApi({ ...me(null), 'POST /auth/password-reset': { status: 204 } });
    renderApp('/login');
    fireEvent.click(await screen.findByRole('link', { name: 'Forgot your password?' }));
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a link' }));
    expect(await screen.findByText('Enter a valid email address')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'Sam@Example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Email me a link' }));
    expect(await screen.findByText(/we’ve emailed it a link/)).toBeTruthy();
    expect(calls.find((c) => c.path === '/auth/password-reset')?.body).toEqual({
      email: 'sam@example.com',
    });
  });

  it('sets a new password from the emailed link, and explains an expired link', async () => {
    let expired = false;
    const calls = stubApi({
      ...me(null),
      'POST /auth/password-reset/confirm': () =>
        expired
          ? apiError(400, 'RESET_LINK_INVALID', 'This reset link has expired or was already used.')
          : { status: 204 },
    });
    renderApp('/reset-password?token=abcdefghijklmnopqrstuvwxyz');
    fireEvent.change(await screen.findByLabelText('New password'), {
      target: { value: 'a new long password' },
    });
    fireEvent.change(screen.getByLabelText('Type it again'), { target: { value: 'different' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByText('The passwords don’t match')).toBeTruthy();

    expired = true;
    fireEvent.change(screen.getByLabelText('Type it again'), {
      target: { value: 'a new long password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByText(/expired or was already used/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ask for a new link' })).toBeTruthy();

    expired = false;
    fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByText(/Your password has been changed/)).toBeTruthy();
    expect(calls.at(-1)?.body).toEqual({
      token: 'abcdefghijklmnopqrstuvwxyz',
      password: 'a new long password',
    });
  });
});

describe('data deletion (T12.10)', () => {
  it('a parent deletes a child’s data with the emailed code', async () => {
    const calls = stubApi({
      ...me(parentAuth),
      'GET /parent/children': { body: { children: [amara] } },
      [`POST /students/${S}/deletion-code`]: sent,
      [`POST /students/${S}/delete`]: (body) =>
        (body as { code: string }).code === '123456'
          ? { status: 204 }
          : apiError(400, 'CODE_INVALID', 'That code isn’t right.'),
    });
    renderApp(`/parent/children/${S}/delete`);
    expect(await screen.findByRole('heading', { name: 'Delete Amara’s data' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Email a confirmation code' }));
    expect(await screen.findByText(/We emailed a 6-digit code to pa•••@example.com/)).toBeTruthy();
    expect(calls.some((c) => c.path.endsWith('/delete'))).toBe(false);

    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete Amara’s data' }));
    expect(await screen.findByText('The code has 6 numbers')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete Amara’s data' }));
    expect(await screen.findByText('That code isn’t right.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete Amara’s data' }));
    expect(await screen.findByText('Amara’s data has been deleted.')).toBeTruthy();
  });

  it('the parent home links to it', async () => {
    stubApi({ ...me(parentAuth), 'GET /parent/children': { body: { children: [amara] } } });
    renderApp('/parent');
    const link = await screen.findByRole('link', { name: 'Delete Amara’s data' });
    expect(link.getAttribute('href')).toBe(`/parent/children/${S}/delete`);
  });

  it('a teacher deletes their account and is signed out; a 409 is explained', async () => {
    let blocked = true;
    stubApi({
      ...me(teacherAuth),
      'GET /flags?status=open': { body: { flags: [] } },
      'POST /me/deletion-code': () =>
        blocked
          ? apiError(
              409,
              'ACCOUNT_HAS_STUDENTS',
              'You’re the only teacher of a class that still has students.',
            )
          : sent,
      'POST /me/delete': { status: 204 },
    });
    renderApp('/account');
    fireEvent.click(await screen.findByRole('button', { name: 'Email a confirmation code' }));
    expect(await screen.findByText(/only teacher of a class/)).toBeTruthy();
    blocked = false;
    fireEvent.click(screen.getByRole('button', { name: 'Email a confirmation code' }));
    fireEvent.change(await screen.findByLabelText('Code'), { target: { value: '000111' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete my account' }));
    expect(await screen.findByRole('heading', { name: 'Account deleted' })).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('link', { name: 'Sign in' })).toBeTruthy());
  });

  it('the header links to the account page', async () => {
    stubApi({ ...me(parentAuth), 'GET /parent/children': { body: { children: [] } } });
    renderApp('/parent');
    fireEvent.click(await screen.findByRole('link', { name: 'Account: Sam Okafor' }));
    expect(await screen.findByRole('heading', { name: 'Your account' })).toBeTruthy();
  });

  it('admins find an account and delete a child after the parent reads out the code', async () => {
    const adminAuth: PublicAuth = {
      kind: 'user',
      user: { id: 'a1', email: 'admin@example.com', role: 'admin', displayName: 'Support' },
    };
    const lookup: AdminUserLookupResponse = {
      user: {
        id: '22222222-2222-4222-8222-222222222222',
        email: 'parent@example.com',
        role: 'parent',
        displayName: 'Sam Okafor',
        createdAt: '2026-12-01T00:00:00.000Z',
        children: [{ id: S, firstName: 'Amara', lastInitial: 'O', gradeLevel: 0 }],
      },
    };
    const calls = stubApi({
      ...me(adminAuth),
      'GET /admin/users?email=parent%40example.com': { body: lookup },
      'POST /admin/deletions': sent,
      'POST /admin/deletions/r1/confirm': { status: 204 },
    });
    renderApp('/admin');
    fireEvent.change(await screen.findByLabelText('Account email'), {
      target: { value: 'parent@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Amara’s data' }));
    fireEvent.click(screen.getByRole('button', { name: 'Email a confirmation code' }));
    expect(await screen.findByText(/Ask the account holder to read it to you/)).toBeTruthy();
    expect(calls.find((c) => c.path === '/admin/deletions')?.body).toEqual({
      target: 'student',
      studentId: S,
      parentUserId: lookup.user!.id,
    });
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '424242' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm deletion' }));
    expect(await screen.findByText(/Done: delete amara o\.’s data/)).toBeTruthy();
  });
});
