import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SentryReporter,
  parseDsn,
  parseStack,
  scrubPath,
  toReportable,
  type ErrorContext,
  type ErrorReporter,
} from '../../src/monitoring/error-reporter.js';
import { buildTestApp, cookieFor, send } from '../helpers/app.js';
import { createUser } from '../helpers/factories.js';

describe('SentryReporter (T12.8)', () => {
  const DSN = 'https://abc123@glitchtip.internal:8000/7';

  it('turns a DSN into the store endpoint and key', () => {
    expect(parseDsn(DSN)).toEqual({
      storeUrl: 'https://glitchtip.internal:8000/api/7/store/',
      publicKey: 'abc123',
    });
    expect(() => parseDsn('https://glitchtip.internal/7')).toThrow();
  });

  it('strips queries and ids from paths, so reset tokens and ids never leave', () => {
    expect(scrubPath('/reset-password?token=secret')).toBe('/reset-password');
    expect(scrubPath('/students/01a23d8e-573d-77db-a5af-141b8d925c21/report#skill-x')).toBe(
      '/students/:id/report',
    );
  });

  it('keeps the type and message of errors and of browser reports', () => {
    expect(toReportable(new TypeError('boom'))).toMatchObject({
      type: 'TypeError',
      message: 'boom',
    });
    const report = { type: 'TypeError', message: 'x is undefined', stack: 'at f (a.js:1:2)' };
    expect(toReportable(report)).toEqual(report);
    expect(toReportable({ message: 1 })).toEqual({ type: 'Error', message: 'Non-error thrown' });
  });

  it('parses V8 stacks into frames, oldest first', () => {
    const frames = parseStack(
      'Error: boom\n    at inner (file:///app/dist/server.js:10:5)\n    at outer (/app/node_modules/x/index.js:2:1)',
    );
    expect(frames).toEqual([
      {
        function: 'outer',
        filename: '/app/node_modules/x/index.js',
        lineno: 2,
        colno: 1,
        in_app: false,
      },
      { function: 'inner', filename: '/app/dist/server.js', lineno: 10, colno: 5, in_app: true },
    ]);
  });

  it('sends only the error and its tags, and caps events per minute', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 200 }));
    const reporter = new SentryReporter({
      dsn: DSN,
      environment: 'staging',
      release: 'v1.2.3',
      maxPerMinute: 2,
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    const err = new Error('Lookup failed for ann@example.test');
    for (let i = 0; i < 3; i++) reporter.capture(err, { source: 'api', route: '/api/x/:id' });
    await reporter.flush();
    expect(fetch).toHaveBeenCalledTimes(2);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://glitchtip.internal:8000/api/7/store/');
    expect((init.headers as Record<string, string>)['x-sentry-auth']).toContain(
      'sentry_key=abc123',
    );
    const event = JSON.parse(String(init.body));
    expect(event).toMatchObject({
      environment: 'staging',
      release: 'v1.2.3',
      tags: { source: 'api', route: '/api/x/:id' },
      exception: { values: [{ type: 'Error', value: 'Lookup failed for [email]' }] },
    });
    expect(Object.keys(event).sort()).toEqual(
      [
        'environment',
        'event_id',
        'exception',
        'level',
        'logger',
        'platform',
        'release',
        'tags',
        'timestamp',
      ].sort(),
    );
  });

  it('a tracker that is down is logged, never thrown', async () => {
    const onSendError = vi.fn();
    const reporter = new SentryReporter({
      dsn: DSN,
      environment: 'test',
      release: 'dev',
      fetch: (async () => new Response(null, { status: 503 })) as unknown as typeof fetch,
      onSendError,
    });
    reporter.capture(new Error('x'), { source: 'api' });
    await reporter.flush();
    expect(onSendError).toHaveBeenCalledOnce();
  });
});

describe('error reporting in the API (T12.8)', () => {
  const captured: { error: unknown; context: ErrorContext }[] = [];
  const reporter: ErrorReporter = {
    capture: (error, context) => captured.push({ error, context }),
    flush: async () => {},
  };
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildTestApp({
      errorReporter: reporter,
      version: 'v9.9.9',
      apiPlugins: [
        async (api) => {
          api.get('/t/boom/:id', async () => {
            throw new Error('kaboom');
          });
          api.get('/t/missing', async () => {
            const e = new Error('nope') as Error & { statusCode: number };
            e.statusCode = 404;
            throw e;
          });
        },
      ],
    });
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => {
    captured.length = 0;
  });

  it('/health reports the version', async () => {
    expect((await send(app, 'GET', '/health')).json()).toEqual({ ok: true, version: 'v9.9.9' });
  });

  it('reports 5xx errors with the route pattern, not 4xx ones', async () => {
    const res = await send(app, 'GET', '/api/t/boom/123?secret=1');
    expect(res.statusCode).toBe(500);
    expect(captured).toHaveLength(1);
    expect(captured[0]!.context).toMatchObject({
      source: 'api',
      route: '/api/t/boom/:id',
      method: 'GET',
      requestId: res.json().error.requestId,
    });
    await send(app, 'GET', '/api/t/missing');
    expect(captured).toHaveLength(1);
  });

  it('forwards browser errors with a scrubbed path, signed in or not', async () => {
    const res = await send(app, 'POST', '/api/client-errors', {
      payload: {
        type: 'TypeError',
        message: 'x is undefined',
        stack:
          'TypeError: x is undefined\n    at f (https://app.example/assets/index-abc.js:1:200)',
        path: '/reset-password?token=abc',
        release: 'v9.9.9',
      },
    });
    expect(res.statusCode).toBe(204);
    expect(captured[0]).toMatchObject({
      error: { type: 'TypeError', message: 'x is undefined' },
      context: { source: 'web', path: '/reset-password' },
    });
  });

  it('rejects malformed browser reports and needs the app origin (CSRF)', async () => {
    expect(
      (await send(app, 'POST', '/api/client-errors', { payload: { message: 1 } })).statusCode,
    ).toBe(400);
    const foreign = await send(app, 'POST', '/api/client-errors', {
      payload: { message: 'x', path: '/' },
      origin: 'https://evil.example',
    });
    expect(foreign.statusCode).toBe(403);
    expect(captured).toHaveLength(0);
  });

  it('an admin can throw a deliberate error, which is reported; nobody else can', async () => {
    const admin = await createUser({ role: 'admin' });
    const teacher = await createUser();
    const asTeacher = await send(app, 'POST', '/api/admin/debug/error', {
      cookie: await cookieFor({ userId: teacher.id }),
    });
    expect(asTeacher.statusCode).toBe(403);
    expect(captured).toHaveLength(0);
    const res = await send(app, 'POST', '/api/admin/debug/error', {
      cookie: await cookieFor({ userId: admin.id }),
    });
    expect(res.statusCode).toBe(500);
    expect(res.json().error.message).toBe('Something went wrong');
    expect(captured[0]!.context.route).toBe('/api/admin/debug/error');
  });
});
