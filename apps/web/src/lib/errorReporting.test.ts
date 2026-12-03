import { afterEach, describe, expect, it, vi } from 'vitest';
import { reportError, resetErrorReporting } from './errorReporting';

describe('reportError (T12.8)', () => {
  afterEach(() => {
    resetErrorReporting();
    vi.unstubAllGlobals();
  });

  it('posts the error and page path once per distinct error', () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    window.history.pushState({}, '', '/teacher/classes/abc?tab=x');
    reportError(new TypeError('x is undefined'));
    reportError(new TypeError('x is undefined'));
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/client-errors');
    expect(JSON.parse(String(init.body))).toMatchObject({
      type: 'TypeError',
      message: 'x is undefined',
      path: '/teacher/classes/abc',
    });
  });

  it('stops after ten errors on one page', () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    for (let i = 0; i < 15; i++) reportError(new Error(`e${i}`));
    expect(fetch).toHaveBeenCalledTimes(10);
  });
});
