import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, renderApp, signedOut, studentAuth, stubApi } from '../test/harness';
import { CLASS_CODE_STORAGE_KEY } from './StudentLoginPage';

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('StudentLoginPage (T2.10)', () => {
  it('signs in, remembers the class code, and greets the student', async () => {
    const calls = stubApi({
      'GET /auth/me': { body: signedOut },
      'POST /auth/student-login': { body: { auth: studentAuth } },
    });
    renderApp('/student/login');
    fill('Class code', 'math23');
    fill('My code', '1001');
    fireEvent.click(screen.getByRole('button', { name: 'Let’s go!' }));

    expect(await screen.findByRole('heading', { name: 'Hi, Amara!' })).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      classCode: 'MATH23',
      studentCode: '1001',
    });
    expect(window.localStorage.getItem(CLASS_CODE_STORAGE_KEY)).toBe('MATH23');
  });

  it('prefills a remembered class code', async () => {
    window.localStorage.setItem(CLASS_CODE_STORAGE_KEY, 'MATH23');
    stubApi({ 'GET /auth/me': { body: signedOut } });
    renderApp('/student/login');
    expect((screen.getByLabelText('Class code') as HTMLInputElement).value).toBe('MATH23');
  });

  it('keeps only digits in the student code', async () => {
    stubApi({ 'GET /auth/me': { body: signedOut } });
    renderApp('/student/login');
    fill('My code', '12ab3');
    expect((screen.getByLabelText('My code') as HTMLInputElement).value).toBe('123');
  });

  it('shows friendly validation messages', async () => {
    stubApi({ 'GET /auth/me': { body: signedOut } });
    renderApp('/student/login');
    fireEvent.click(screen.getByRole('button', { name: 'Let’s go!' }));
    expect(await screen.findByText('Class codes have 6 letters and numbers')).toBeTruthy();
    expect(screen.getByText('Your code has 4 numbers')).toBeTruthy();
  });

  it('shows the API message for wrong codes', async () => {
    stubApi({
      'GET /auth/me': { body: signedOut },
      'POST /auth/student-login': apiError(
        401,
        'INVALID_STUDENT_CODES',
        'Those codes didn’t work. Check them with your teacher.',
      ),
    });
    renderApp('/student/login');
    fill('Class code', 'MATH23');
    fill('My code', '9999');
    fireEvent.click(screen.getByRole('button', { name: 'Let’s go!' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Check them with your teacher',
    );
  });

  it('still works when localStorage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    stubApi({
      'GET /auth/me': { body: signedOut },
      'POST /auth/student-login': { body: { auth: studentAuth } },
    });
    renderApp('/student/login');
    fill('Class code', 'MATH23');
    fill('My code', '1001');
    fireEvent.click(screen.getByRole('button', { name: 'Let’s go!' }));
    expect(await screen.findByRole('heading', { name: 'Hi, Amara!' })).toBeTruthy();
  });

  it('"I’m done" signs the student out and returns to student sign-in', async () => {
    let auth: unknown = { auth: studentAuth };
    stubApi({
      'GET /auth/me': () => ({ body: auth }),
      'POST /auth/logout': () => {
        auth = { auth: null };
        return { status: 204 };
      },
    });
    renderApp('/student');
    fireEvent.click(await screen.findByRole('button', { name: 'I’m done' }));
    await waitFor(() => expect(screen.getByLabelText('My code')).toBeTruthy());
  });
});
