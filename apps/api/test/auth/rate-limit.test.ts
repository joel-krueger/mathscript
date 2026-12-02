import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_RATE_LIMITS } from '../../src/auth/rate-limits.js';
import { buildTestApp, send } from '../helpers/app.js';
import { createClass, createStudent, enroll } from '../helpers/factories.js';

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const withLimits = async () => (app = await buildTestApp({ rateLimits: DEFAULT_RATE_LIMITS }));

describe('login rate limiting (T2.7)', () => {
  it('the 11th adult login from one IP within a minute gets 429', async () => {
    const a = await withLimits();
    const login = (i: number) =>
      send(a, 'POST', '/api/auth/login', {
        payload: { email: `user${i}@example.test`, password: 'wrong password' },
        ip: '203.0.113.7',
      });

    for (let i = 1; i <= 10; i++) expect((await login(i)).statusCode).toBe(401);
    const eleventh = await login(11);
    expect(eleventh.statusCode).toBe(429);
    expect(eleventh.json().error.code).toBe('RATE_LIMITED');
    expect(eleventh.headers['retry-after']).toBeDefined();

    // A different IP is unaffected.
    const other = await send(a, 'POST', '/api/auth/login', {
      payload: { email: 'x@example.test', password: 'wrong password' },
      ip: '198.51.100.9',
    });
    expect(other.statusCode).toBe(401);
  });

  it('limits register per IP too', async () => {
    const a = await withLimits();
    const register = () =>
      send(a, 'POST', '/api/auth/register', { payload: {}, ip: '203.0.113.8' });
    for (let i = 1; i <= 10; i++) expect((await register()).statusCode).toBe(400);
    expect((await register()).statusCode).toBe(429);
  });

  it('locks an email after 10 failed logins even when each comes from a new IP', async () => {
    const a = await withLimits();
    const attempt = (i: number) =>
      send(a, 'POST', '/api/auth/login', {
        payload: { email: 'target@example.test', password: `guess ${i}` },
        ip: `198.51.100.${i}`,
      });
    for (let i = 1; i <= 10; i++) expect((await attempt(i)).statusCode).toBe(401);
    const res = await attempt(11);
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toMatchObject({
      code: 'TOO_MANY_ATTEMPTS',
      details: { retryAfterSeconds: expect.any(Number) },
    });
  });

  it('lets a whole class of 30 log in from one school IP', async () => {
    const a = await withLimits();
    const cls = await createClass({ classCode: 'MATH23' });
    for (let i = 0; i < 30; i++) {
      await enroll(cls.id, (await createStudent()).id, String(1000 + i));
    }

    for (let i = 0; i < 30; i++) {
      const res = await send(a, 'POST', '/api/auth/student-login', {
        payload: { classCode: 'MATH23', studentCode: String(1000 + i) },
        ip: '192.0.2.1',
      });
      expect(res.statusCode).toBe(200);
    }
  });

  it('locks a class code after 10 wrong student codes, across IPs, without affecting other classes', async () => {
    const a = await withLimits();
    const cls = await createClass({ classCode: 'MATH23' });
    await enroll(cls.id, (await createStudent()).id, '1001');
    const other = await createClass({ classCode: 'READ45' });
    await enroll(other.id, (await createStudent()).id, '1001');

    const guess = (classCode: string, studentCode: string, i: number) =>
      send(a, 'POST', '/api/auth/student-login', {
        payload: { classCode, studentCode },
        ip: `192.0.2.${i}`,
      });

    for (let i = 1; i <= 10; i++) {
      expect((await guess('MATH23', String(2000 + i), i)).statusCode).toBe(401);
    }
    // Locked now, even for the right code.
    const locked = await guess('MATH23', '1001', 11);
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error.code).toBe('TOO_MANY_ATTEMPTS');

    expect((await guess('READ45', '1001', 12)).statusCode).toBe(200);
  });

  it('caps student login at 60 per minute per IP', async () => {
    const a = await withLimits();
    const attempt = () =>
      send(a, 'POST', '/api/auth/student-login', {
        payload: { classCode: 'bad', studentCode: 'x' },
        ip: '192.0.2.200',
      });
    for (let i = 1; i <= 60; i++) expect((await attempt()).statusCode).toBe(400);
    expect((await attempt()).statusCode).toBe(429);
  });
});
