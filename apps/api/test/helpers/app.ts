import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { DEFAULT_APP_ORIGIN, buildApp, type BuildAppOptions } from '../../src/app.js';
import { sign } from '@fastify/cookie';
import { SESSION_COOKIE, createSession, type SessionOwner } from '../../src/auth/sessions.js';
import { testDb } from './db.js';

/** Fixed so tests can sign cookies themselves (e.g. to test tampering). */
export const TEST_SESSION_SECRET = 'test-session-secret-at-least-32-characters-long';
export const TEST_ORIGIN = DEFAULT_APP_ORIGIN;

/** Rate limits are off unless a test passes `rateLimits` (tests log in many times from one IP). */
export function buildTestApp(opts: Partial<BuildAppOptions> = {}): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    db: testDb(),
    rateLimits: false,
    ...opts,
    auth: { sessionSecret: TEST_SESSION_SECRET, ...opts.auth },
  });
}

/** The `ms_session=<value>` pair from a response's Set-Cookie, or undefined if none was set. */
export function sessionCookie(res: LightMyRequestResponse): string | undefined {
  const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE);
  return cookie && cookie.value ? `${SESSION_COOKIE}=${cookie.value}` : undefined;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Sends a request like the web app would: with the allowed Origin (unless overridden) and the
 * given session cookie.
 */
export function send(
  app: FastifyInstance,
  method: Method,
  url: string,
  opts: { payload?: unknown; cookie?: string; origin?: string | null; ip?: string } = {},
) {
  const headers: Record<string, string> = {};
  if (opts.origin !== null) headers.origin = opts.origin ?? TEST_ORIGIN;
  if (opts.cookie) headers.cookie = opts.cookie;
  return app.inject({
    method,
    url,
    headers,
    ...(opts.payload === undefined ? {} : { payload: opts.payload as object }),
    ...(opts.ip ? { remoteAddress: opts.ip } : {}),
  });
}

/** Registers an adult through the API and returns the session cookie. */
export async function registerAndSignIn(
  app: FastifyInstance,
  overrides: Partial<{ email: string; role: 'teacher' | 'parent'; password: string }> = {},
): Promise<string> {
  const res = await send(app, 'POST', '/api/auth/register', {
    payload: {
      email: `adult${Math.random().toString(36).slice(2)}@example.test`,
      password: 'a good long password',
      displayName: 'Test Adult',
      role: 'teacher',
      acceptedTerms: true,
      ...overrides,
    },
  });
  if (res.statusCode !== 201) throw new Error(`register failed: ${res.statusCode} ${res.body}`);
  const cookie = sessionCookie(res);
  if (!cookie) throw new Error('register did not set a session cookie');
  return cookie;
}

/** A session cookie for an existing user or student, created directly in the database. */
export async function cookieFor(owner: SessionOwner): Promise<string> {
  const { token } = await createSession(testDb(), owner);
  return `${SESSION_COOKIE}=${sign(token, TEST_SESSION_SECRET)}`;
}
