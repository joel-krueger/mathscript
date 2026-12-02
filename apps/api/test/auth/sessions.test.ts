import { sign } from '@fastify/cookie';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  createSession,
  hashSessionToken,
  resolveSession,
} from '../../src/auth/sessions.js';
import { testDb } from '../helpers/db.js';
import { TEST_SESSION_SECRET, buildTestApp, send } from '../helpers/app.js';
import { createClass, createStudent, createUser, enroll } from '../helpers/factories.js';

const db = testDb();

describe('sessions (T2.2)', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await buildTestApp();
  });
  afterAll(async () => {
    await app.close();
  });

  const me = (cookie?: string) => send(app, 'GET', '/api/auth/me', { cookie });
  const signedCookie = (token: string) => `${SESSION_COOKIE}=${sign(token, TEST_SESSION_SECRET)}`;

  it('stores only a hash of the token', async () => {
    const user = await createUser();
    const { token } = await createSession(db, { userId: user.id });

    const row = await db.session.findFirstOrThrow();
    expect(row.tokenHash).toBe(hashSessionToken(token));
    expect(row.tokenHash).not.toContain(token);
  });

  it('gives adults 7-day sessions and students 1-day sessions', async () => {
    const now = new Date('2026-12-01T12:00:00Z');
    const user = await createUser();
    const cls = await createClass();
    const student = await createStudent();
    await enroll(cls.id, student.id);

    const adult = await createSession(db, { userId: user.id }, now);
    const kid = await createSession(db, { studentId: student.id, classId: cls.id }, now);

    expect(adult.expiresAt.getTime() - now.getTime()).toBe(SESSION_TTL_MS.user);
    expect(SESSION_TTL_MS.user).toBe(7 * 24 * 3600 * 1000);
    expect(kid.expiresAt.getTime() - now.getTime()).toBe(SESSION_TTL_MS.student);
    expect(SESSION_TTL_MS.student).toBe(24 * 3600 * 1000);
  });

  it('a valid signed cookie signs the request in', async () => {
    const user = await createUser({ email: 'valid@example.test' });
    const { token } = await createSession(db, { userId: user.id });

    const res = await me(signedCookie(token));

    expect(res.statusCode).toBe(200);
    expect(res.json().auth).toMatchObject({ kind: 'user', user: { email: 'valid@example.test' } });
    expect(res.json().auth.user).not.toHaveProperty('passwordHash');
  });

  it('an expired session is ignored and deleted', async () => {
    const user = await createUser();
    const past = new Date(Date.now() - SESSION_TTL_MS.user - 1000);
    const { token } = await createSession(db, { userId: user.id }, past);

    const res = await me(signedCookie(token));

    expect(res.json()).toEqual({ auth: null });
    expect(await db.session.count()).toBe(0);
  });

  it('a tampered cookie is rejected before any lookup', async () => {
    const user = await createUser();
    const { token } = await createSession(db, { userId: user.id });
    const valid = sign(token, TEST_SESSION_SECRET);

    const tamperedSignature = `${SESSION_COOKIE}=${valid.slice(0, -2)}xx`;
    const unsigned = `${SESSION_COOKIE}=${token}`;
    const wrongSecret = `${SESSION_COOKIE}=${sign(token, 'some-other-secret-of-sufficient-length!')}`;

    for (const cookie of [tamperedSignature, unsigned, wrongSecret]) {
      expect((await me(cookie)).json()).toEqual({ auth: null });
    }
  });

  it('an unknown token (validly signed) is ignored', async () => {
    expect((await me(signedCookie('not-a-session-token'))).json()).toEqual({ auth: null });
  });

  describe('student sessions', () => {
    async function studentSession() {
      const cls = await createClass({ name: 'Room 12 Math' });
      const student = await createStudent({ firstName: 'Amara' });
      const enrollment = await enroll(cls.id, student.id);
      const { token } = await createSession(db, { studentId: student.id, classId: cls.id });
      return { cls, student, enrollment, token };
    }

    it('resolves the student and their class', async () => {
      const { cls, token } = await studentSession();
      const auth = await resolveSession(db, token);
      expect(auth).toMatchObject({
        kind: 'student',
        student: { firstName: 'Amara' },
        classId: cls.id,
        className: 'Room 12 Math',
      });
    });

    it('ends when the class is archived', async () => {
      const { cls, token } = await studentSession();
      await db.class.update({ where: { id: cls.id }, data: { archivedAt: new Date() } });
      expect(await resolveSession(db, token)).toBeNull();
    });

    it('ends when the enrollment ends', async () => {
      const { enrollment, token } = await studentSession();
      await db.enrollment.update({ where: { id: enrollment.id }, data: { endedAt: new Date() } });
      expect(await resolveSession(db, token)).toBeNull();
    });
  });

  describe('the sessions table', () => {
    it('rejects a session with both or neither owner', async () => {
      const user = await createUser();
      const student = await createStudent();
      const cls = await createClass();
      const base = { tokenHash: 'h', expiresAt: new Date(Date.now() + 60_000) };

      await expect(
        db.session.create({
          data: { ...base, userId: user.id, studentId: student.id, classId: cls.id },
        }),
      ).rejects.toThrow('sessions_one_owner');
      await expect(db.session.create({ data: base })).rejects.toThrow('sessions_one_owner');
      await expect(db.session.create({ data: { ...base, studentId: student.id } })).rejects.toThrow(
        'sessions_class_for_students',
      );
    });
  });
});

describe('CSRF Origin check (T2.2)', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await buildTestApp();
  });
  afterAll(async () => {
    await app.close();
  });

  const logout = (headers: Record<string, string>) =>
    app.inject({ method: 'POST', url: '/api/auth/logout', headers });

  it('allows a state-changing request from the app origin', async () => {
    expect((await logout({ origin: 'http://localhost:5173' })).statusCode).toBe(204);
  });

  it('rejects a cross-origin POST with the standard error shape', async () => {
    const res = await logout({ origin: 'https://evil.example' });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toMatchObject({ code: 'CSRF_ORIGIN_MISMATCH' });
  });

  it('falls back to Referer when Origin is missing', async () => {
    expect((await logout({ referer: 'http://localhost:5173/teacher' })).statusCode).toBe(204);
    expect((await logout({ referer: 'https://evil.example/page' })).statusCode).toBe(403);
  });

  it('rejects a POST with neither Origin nor Referer', async () => {
    expect((await logout({})).statusCode).toBe(403);
  });

  it('does not check safe methods', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { origin: 'https://evil.example' },
    });
    expect(res.statusCode).toBe(200);
  });

  it('uses the configured origins', async () => {
    const prod = await buildTestApp({ auth: { allowedOrigins: ['https://app.example'] } });
    try {
      const post = (origin: string) =>
        prod.inject({ method: 'POST', url: '/api/auth/logout', headers: { origin } });
      expect((await post('https://app.example')).statusCode).toBe(204);
      expect((await post('http://localhost:5173')).statusCode).toBe(403);
    } finally {
      await prod.close();
    }
  });
});
