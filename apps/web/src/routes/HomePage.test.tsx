import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp, signedOut, stubApi, teacherAuth } from '../test/harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('HomePage', () => {
  it('shows "API OK" when /api/health succeeds', async () => {
    stubApi({ 'GET /auth/me': { body: signedOut }, 'GET /health': { body: { ok: true } } });
    renderApp('/');
    expect(await screen.findByText('API OK')).toBeTruthy();
  });

  it('shows an error message when the request fails', async () => {
    stubApi({ 'GET /auth/me': { body: signedOut }, 'GET /health': { status: 502 } });
    renderApp('/');
    expect(await screen.findByText(/API unavailable/)).toBeTruthy();
  });

  it('offers student and grown-up sign-in when signed out', async () => {
    stubApi({ 'GET /auth/me': { body: signedOut }, 'GET /health': { body: { ok: true } } });
    renderApp('/');
    expect((await screen.findByRole('link', { name: 'I’m a student' })).getAttribute('href')).toBe(
      '/student/login',
    );
    expect(screen.getByRole('link', { name: 'Teachers & parents' }).getAttribute('href')).toBe(
      '/login',
    );
  });

  it('links a signed-in user to their page', async () => {
    stubApi({
      'GET /auth/me': { body: { auth: teacherAuth } },
      'GET /health': { body: { ok: true } },
    });
    renderApp('/');
    expect((await screen.findByRole('link', { name: 'Go to my page' })).getAttribute('href')).toBe(
      '/teacher',
    );
  });
});
