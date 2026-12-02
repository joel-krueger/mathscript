import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEACHER_TERMS } from '@mathscript/shared';
import { testDb } from '../helpers/db.js';
import { buildTestApp, registerAndSignIn, send, sessionCookie } from '../helpers/app.js';
import { createClass, createStudent, enroll } from '../helpers/factories.js';

const db = testDb();

let app: FastifyInstance;
beforeAll(async () => {
  app = await buildTestApp();
});
afterAll(async () => {
  await app.close();
});

const register = (payload: Record<string, unknown>) =>
  send(app, 'POST', '/api/auth/register', { payload });
const login = (payload: Record<string, unknown>) =>
  send(app, 'POST', '/api/auth/login', { payload });
const me = (cookie?: string) => send(app, 'GET', '/api/auth/me', { cookie });

const teacher = {
  email: 'Ada@Example.test',
  password: 'correct horse battery',
  displayName: 'Ms. Lovelace',
  role: 'teacher',
  acceptedTerms: true,
};

describe('POST /api/auth/register (T2.3)', () => {
  it('creates a teacher, records the accepted terms, and signs them in', async () => {
    const res = await register(teacher);

    expect(res.statusCode).toBe(201);
    expect(res.json().auth).toEqual({
      kind: 'user',
      user: {
        id: expect.any(String),
        email: 'ada@example.test',
        role: 'teacher',
        displayName: 'Ms. Lovelace',
      },
    });

    const user = await db.user.findUniqueOrThrow({ where: { email: 'ada@example.test' } });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.termsVersion).toBe(TEACHER_TERMS.version);
    expect(user.termsAcceptedAt).toBeInstanceOf(Date);

    const cookie = sessionCookie(res);
    expect((await me(cookie)).json().auth.user.email).toBe('ada@example.test');
  });

  it('sets an httpOnly, SameSite=Lax session cookie for a week', async () => {
    const res = await register(teacher);
    const cookie = res.cookies.find((c) => c.name === 'ms_session');
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    expect(cookie?.secure).toBeFalsy();
    expect(cookie?.maxAge).toBeGreaterThan(7 * 24 * 3600 - 60);
  });

  it('marks the cookie Secure when configured (production)', async () => {
    const prod = await buildTestApp({ auth: { secureCookies: true } });
    try {
      const res = await send(prod, 'POST', '/api/auth/register', { payload: teacher });
      expect(res.cookies.find((c) => c.name === 'ms_session')?.secure).toBe(true);
    } finally {
      await prod.close();
    }
  });

  it('registers a parent without terms', async () => {
    const res = await register({ ...teacher, role: 'parent', acceptedTerms: undefined });
    expect(res.statusCode).toBe(201);
    const user = await db.user.findUniqueOrThrow({ where: { email: 'ada@example.test' } });
    expect(user).toMatchObject({ role: 'parent', termsVersion: null });
  });

  it('rejects a duplicate email (case-insensitively) with 409', async () => {
    await register(teacher);
    const res = await register({ ...teacher, email: 'ADA@example.TEST' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatchObject({ code: 'EMAIL_TAKEN', details: { field: 'email' } });
    expect(sessionCookie(res)).toBeUndefined();
  });

  it('rejects a weak password with a field-level message', async () => {
    const res = await register({ ...teacher, password: 'short' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.details).toEqual([
      { path: ['password'], message: 'Use at least 10 characters' },
    ]);
    expect(await db.user.count()).toBe(0);
  });

  it('rejects a teacher who did not accept the terms', async () => {
    const res = await register({ ...teacher, acceptedTerms: false });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.details[0].path).toEqual(['acceptedTerms']);
  });

  it('does not allow registering as an admin', async () => {
    expect((await register({ ...teacher, role: 'admin' })).statusCode).toBe(400);
  });
});

describe('login, logout, and me (T2.4)', () => {
  it('logs in with the right password, case-insensitive email', async () => {
    await register(teacher);
    const res = await login({ email: 'ADA@example.test', password: teacher.password });

    expect(res.statusCode).toBe(200);
    expect(res.json().auth.user.email).toBe('ada@example.test');
    expect(sessionCookie(res)).toBeDefined();
  });

  it('returns the same 401 for an unknown email and a wrong password', async () => {
    await register(teacher);
    const wrongPassword = await login({ email: teacher.email, password: 'not the password' });
    const unknownEmail = await login({ email: 'nobody@example.test', password: teacher.password });

    for (const res of [wrongPassword, unknownEmail]) {
      expect(res.statusCode).toBe(401);
      expect(sessionCookie(res)).toBeUndefined();
    }
    const strip = (body: { error: Record<string, unknown> }) => ({ ...body.error, requestId: 'x' });
    expect(strip(wrongPassword.json())).toEqual(strip(unknownEmail.json()));
    expect(wrongPassword.json().error.code).toBe('INVALID_CREDENTIALS');
  });

  it('replaces the previous session on a new login', async () => {
    const first = await registerAndSignIn(app, {
      email: 'ada@example.test',
      password: teacher.password,
    });
    const res = await send(app, 'POST', '/api/auth/login', {
      cookie: first,
      payload: { email: 'ada@example.test', password: teacher.password },
    });

    expect(await db.session.count()).toBe(1);
    expect((await me(first)).json().auth).toBeNull();
    expect((await me(sessionCookie(res))).json().auth).not.toBeNull();
  });

  it('logout deletes the session and clears the cookie', async () => {
    const cookie = await registerAndSignIn(app);
    const res = await send(app, 'POST', '/api/auth/logout', { cookie });

    expect(res.statusCode).toBe(204);
    expect(res.cookies.find((c) => c.name === 'ms_session')?.value).toBe('');
    expect(await db.session.count()).toBe(0);
    expect((await me(cookie)).json().auth).toBeNull();
  });

  it('logout when signed out is harmless', async () => {
    expect((await send(app, 'POST', '/api/auth/logout')).statusCode).toBe(204);
  });

  it('me returns null when signed out', async () => {
    const res = await me();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ auth: null });
  });

  it('rejects a malformed login body with 400', async () => {
    expect((await login({ email: 'not-an-email', password: 'x' })).statusCode).toBe(400);
  });
});

describe('POST /api/auth/student-login (T2.5)', () => {
  async function setup() {
    const cls = await createClass({ classCode: 'MATH23', name: 'Room 12 Math' });
    const student = await createStudent({ firstName: 'Amara', lastInitial: 'O' });
    const enrollment = await enroll(cls.id, student.id, '1001');
    return { cls, student, enrollment };
  }
  const studentLogin = (classCode: string, studentCode: string) =>
    send(app, 'POST', '/api/auth/student-login', { payload: { classCode, studentCode } });

  it('signs a student in with case-insensitive codes for one day', async () => {
    const { cls, student } = await setup();
    const res = await studentLogin(' math23 ', '1001');

    expect(res.statusCode).toBe(200);
    expect(res.json().auth).toEqual({
      kind: 'student',
      student: { id: student.id, firstName: 'Amara', lastInitial: 'O', gradeLevel: 3 },
      classId: cls.id,
      className: 'Room 12 Math',
    });
    const cookie = res.cookies.find((c) => c.name === 'ms_session');
    expect(cookie?.maxAge).toBeLessThanOrEqual(24 * 3600);
    expect((await me(sessionCookie(res))).json().auth.kind).toBe('student');
  });

  it('rejects a wrong student code', async () => {
    await setup();
    const res = await studentLogin('MATH23', '9999');
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('INVALID_STUDENT_CODES');
    expect(sessionCookie(res)).toBeUndefined();
  });

  it('rejects an archived class with the same error as a wrong code', async () => {
    const { cls } = await setup();
    await db.class.update({ where: { id: cls.id }, data: { archivedAt: new Date() } });

    const archived = await studentLogin('MATH23', '1001');
    const unknown = await studentLogin('ZZZZ22', '1001');
    expect(archived.statusCode).toBe(401);
    expect(archived.json().error.message).toBe(unknown.json().error.message);
  });

  it('rejects a student whose enrollment has ended', async () => {
    const { enrollment } = await setup();
    await db.enrollment.update({ where: { id: enrollment.id }, data: { endedAt: new Date() } });
    expect((await studentLogin('MATH23', '1001')).statusCode).toBe(401);
  });

  it('rejects malformed codes with a validation error', async () => {
    const res = await studentLogin('MATH2', '12');
    expect(res.statusCode).toBe(400);
    expect(
      res
        .json()
        .error.details.map((d: { path: string[] }) => d.path[0])
        .sort(),
    ).toEqual(['classCode', 'studentCode']);
  });
});
