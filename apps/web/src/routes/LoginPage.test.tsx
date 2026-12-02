import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, renderApp, signedOut, stubApi, teacherAuth } from '../test/harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('LoginPage (T2.9)', () => {
  it('shows validation messages without calling the API', async () => {
    const calls = stubApi({ 'GET /auth/me': { body: signedOut } });
    renderApp('/login');

    fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter a valid email address')).toBeTruthy();
    expect(screen.getByText('Enter your password')).toBeTruthy();
    expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('shows the API message for wrong credentials', async () => {
    stubApi({
      'GET /auth/me': { body: signedOut },
      'POST /auth/login': apiError(
        401,
        'INVALID_CREDENTIALS',
        'That email and password don’t match an account',
      ),
    });
    renderApp('/login');
    fill('Email', 'teacher@example.com');
    fill('Password', 'wrong');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect((await screen.findByRole('alert')).textContent).toContain('don’t match an account');
  });

  it('signs in and goes to the teacher home', async () => {
    const calls = stubApi({
      'GET /auth/me': { body: signedOut },
      'POST /auth/login': { body: { auth: teacherAuth } },
    });
    renderApp('/login');
    fill('Email', ' Teacher@Example.com ');
    fill('Password', 'dev-teacher-pass');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Welcome, Ms. Rivera' })).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      email: 'teacher@example.com',
      password: 'dev-teacher-pass',
    });
  });

  it('returns to the protected page after signing in', async () => {
    stubApi({
      'GET /auth/me': { body: signedOut },
      'POST /auth/login': { body: { auth: teacherAuth } },
    });
    renderApp('/teacher');
    await screen.findByRole('heading', { name: 'Sign in' }); // redirected after the auth check
    fill('Email', 'teacher@example.com');
    fill('Password', 'dev-teacher-pass');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Welcome, Ms. Rivera' })).toBeTruthy();
  });
});

describe('RegisterPage (T2.9)', () => {
  it('requires teachers to confirm the terms', async () => {
    const calls = stubApi({ 'GET /auth/me': { body: signedOut } });
    renderApp('/register');
    fill('Your name', 'Ms. Rivera');
    fill('Email', 'new@example.com');
    fill('Password', 'a long enough password');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Please confirm your school has authorized you')).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('registers a parent (no terms) and goes to the parent home', async () => {
    const calls = stubApi({
      'GET /auth/me': { body: signedOut },
      'POST /auth/register': {
        status: 201,
        body: {
          auth: {
            kind: 'user',
            user: { id: 'p', email: 'p@example.com', role: 'parent', displayName: 'Sam' },
          },
        },
      },
      'GET /parent/children': { body: { children: [] } },
    });
    renderApp('/register');
    fireEvent.click(screen.getByLabelText('parent'));
    expect(screen.queryByRole('checkbox')).toBeNull();
    fill('Your name', 'Sam');
    fill('Email', 'p@example.com');
    fill('Password', 'a long enough password');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('heading', { name: 'Add your child' })).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ role: 'parent' });
    expect(calls.find((c) => c.method === 'POST')?.body).not.toHaveProperty('acceptedTerms');
  });

  it('shows "email taken" next to the email field', async () => {
    stubApi({
      'GET /auth/me': { body: signedOut },
      'POST /auth/register': apiError(
        409,
        'EMAIL_TAKEN',
        'An account with that email already exists',
        {
          field: 'email',
        },
      ),
    });
    renderApp('/register');
    fill('Your name', 'Ms. Rivera');
    fill('Email', 'teacher@example.com');
    fill('Password', 'a long enough password');
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('An account with that email already exists')).toBeTruthy();
    expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true');
  });
});
