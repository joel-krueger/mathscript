import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { afterSignInPath } from './auth';
import {
  parentAuth,
  renderApp,
  signedOut,
  studentAuth,
  stubApi,
  teacherAuth,
} from '../test/harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('protected routes (T2.8)', () => {
  it('visiting /teacher signed out redirects to the sign-in page', async () => {
    stubApi({ 'GET /auth/me': { body: signedOut } });
    renderApp('/teacher');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
  });

  it('visiting /student signed out goes to the student sign-in page', async () => {
    stubApi({ 'GET /auth/me': { body: signedOut } });
    renderApp('/student');
    expect(await screen.findByLabelText('My code')).toBeTruthy();
  });

  it('shows the page to the right role', async () => {
    stubApi({ 'GET /auth/me': { body: { auth: teacherAuth } } });
    renderApp('/teacher');
    expect(await screen.findByRole('heading', { name: 'Welcome, Ms. Rivera' })).toBeTruthy();
  });

  it('sends a signed-in user with another role to their own home', async () => {
    stubApi({
      'GET /auth/me': { body: { auth: parentAuth } },
      'GET /parent/children': { body: { children: [] } },
    });
    renderApp('/teacher');
    expect(await screen.findByRole('heading', { name: 'Add your child' })).toBeTruthy();
  });

  it('sends a student away from teacher pages', async () => {
    stubApi({ 'GET /auth/me': { body: { auth: studentAuth } } });
    renderApp('/teacher');
    expect(await screen.findByRole('heading', { name: 'Hi, Amara!' })).toBeTruthy();
  });

  it('offers a retry when the auth check fails', async () => {
    stubApi({ 'GET /auth/me': { status: 503, body: {} } });
    renderApp('/teacher');
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('afterSignInPath', () => {
  it('returns to the page that required sign-in when it belongs to the role', () => {
    expect(afterSignInPath(teacherAuth, '/teacher')).toBe('/teacher');
    expect(afterSignInPath(teacherAuth, '/teacher/classes/1')).toBe('/teacher/classes/1');
  });

  it('otherwise goes home, ignoring other roles’ pages and lookalike prefixes', () => {
    expect(afterSignInPath(teacherAuth, '/parent')).toBe('/teacher');
    expect(afterSignInPath(teacherAuth, '/teachers-lounge')).toBe('/teacher');
    expect(afterSignInPath(teacherAuth, 'https://evil.example')).toBe('/teacher');
    expect(afterSignInPath(studentAuth, undefined)).toBe('/student');
  });
});

describe('signing out', () => {
  it('the header Sign out button logs out and goes home', async () => {
    let auth = { auth: teacherAuth } as { auth: typeof teacherAuth | null };
    const calls = stubApi({
      'GET /auth/me': () => ({ body: auth }),
      'POST /auth/logout': () => {
        auth = { auth: null };
        return { status: 204 };
      },
      'GET /health': { body: { ok: true } },
    });
    renderApp('/teacher');

    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('link', { name: 'I’m a student' })).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.path === '/auth/logout')).toBe(true));
  });
});
