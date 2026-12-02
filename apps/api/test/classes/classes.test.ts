import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CLASS_CODE_PATTERN, type ClassSummary, type RosterStudent } from '@mathscript/shared';
import { testDb } from '../helpers/db.js';
import { buildTestApp, cookieFor, registerAndSignIn, send, sessionCookie } from '../helpers/app.js';
import { createUser } from '../helpers/factories.js';

const db = testDb();
let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp();
});
afterAll(async () => {
  await app.close();
});

let teacher: string;
let otherTeacher: string;
beforeEach(async () => {
  teacher = await registerAndSignIn(app);
  otherTeacher = await registerAndSignIn(app);
});

async function createClass(cookie = teacher, body: object = {}): Promise<ClassSummary> {
  const res = await send(app, 'POST', '/api/classes', {
    cookie,
    payload: { name: 'Room 12 Math', gradeLevel: 3, timezone: 'America/Chicago', ...body },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ class: ClassSummary }>().class;
}

async function addStudent(classId: string, body: object = {}, cookie = teacher) {
  return send(app, 'POST', `/api/classes/${classId}/students`, {
    cookie,
    payload: { firstName: 'Amara', lastInitial: 'o.', ...body },
  });
}

async function roster(classId: string, cookie = teacher): Promise<RosterStudent[]> {
  const res = await send(app, 'GET', `/api/classes/${classId}/students`, { cookie });
  expect(res.statusCode, res.body).toBe(200);
  return res.json<{ students: RosterStudent[] }>().students;
}

async function studentLogin(classCode: string, studentCode: string) {
  return send(app, 'POST', '/api/auth/student-login', { payload: { classCode, studentCode } });
}

describe('classes (T3.1)', () => {
  it('creates a class with a generated code and lists only the teacher’s own classes', async () => {
    const mine = await createClass();
    expect(mine.classCode).toMatch(CLASS_CODE_PATTERN);
    expect(mine).toMatchObject({ name: 'Room 12 Math', gradeLevel: 3, studentCount: 0 });
    await createClass(otherTeacher, { name: 'Other class' });

    const res = await send(app, 'GET', '/api/classes', { cookie: teacher });
    expect(res.json<{ classes: ClassSummary[] }>().classes.map((c) => c.id)).toEqual([mine.id]);
  });

  it('validates input', async () => {
    const res = await send(app, 'POST', '/api/classes', {
      cookie: teacher,
      payload: { name: ' ', gradeLevel: 9, timezone: 'Mars/Olympus' },
    });
    expect(res.statusCode).toBe(400);
    const paths = res.json<{ error: { details: { path: string[] }[] } }>().error.details;
    expect(paths.map((d) => d.path[0]).sort()).toEqual(['gradeLevel', 'name', 'timezone']);
  });

  it('only teachers create classes; other teachers get 403 on someone else’s class', async () => {
    const parent = await registerAndSignIn(app, { role: 'parent' });
    expect(
      (await send(app, 'POST', '/api/classes', { cookie: parent, payload: {} })).statusCode,
    ).toBe(403);
    expect((await send(app, 'GET', '/api/classes')).statusCode).toBe(401);

    const cls = await createClass();
    for (const [method, url] of [
      ['GET', `/api/classes/${cls.id}`],
      ['PATCH', `/api/classes/${cls.id}`],
      ['GET', `/api/classes/${cls.id}/students`],
      ['POST', `/api/classes/${cls.id}/students`],
      ['POST', `/api/classes/${cls.id}/archive`],
      ['POST', `/api/classes/${cls.id}/regenerate-code`],
    ] as const) {
      const res = await send(app, method, url, { cookie: otherTeacher, payload: {} });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
  });

  it('updates and archives a class; an archived class locks its roster and signs students out', async () => {
    const cls = await createClass();
    const patched = await send(app, 'PATCH', `/api/classes/${cls.id}`, {
      cookie: teacher,
      payload: { name: 'Room 14 Math' },
    });
    expect(patched.json<{ class: ClassSummary }>().class.name).toBe('Room 14 Math');

    const student = (await addStudent(cls.id)).json<{ student: RosterStudent }>().student;
    const login = await studentLogin(cls.classCode, student.studentCode);
    const studentCookie = sessionCookie(login);

    const archived = await send(app, 'POST', `/api/classes/${cls.id}/archive`, { cookie: teacher });
    expect(archived.json<{ class: ClassSummary }>().class.archivedAt).not.toBeNull();

    const me = await send(app, 'GET', '/api/auth/me', { cookie: studentCookie });
    expect(me.json()).toEqual({ auth: null });
    const add = await addStudent(cls.id, { firstName: 'Ben' });
    expect(add.statusCode).toBe(409);
    expect(add.json().error.code).toBe('CLASS_ARCHIVED');
    // History stays readable.
    expect(await roster(cls.id)).toHaveLength(1);
  });

  it('admins can manage any class', async () => {
    const cls = await createClass();
    const admin = await createUser({ role: 'admin' });
    const cookie = await cookieFor({ userId: admin.id });
    expect((await send(app, 'GET', `/api/classes/${cls.id}`, { cookie })).statusCode).toBe(200);
  });
});

describe('students (T3.2)', () => {
  it('adds a student with a generated 4-digit code and only stores the last initial', async () => {
    const cls = await createClass();
    const res = await addStudent(cls.id);
    expect(res.statusCode, res.body).toBe(201);
    const { student } = res.json<{ student: RosterStudent }>();
    expect(student).toMatchObject({ firstName: 'Amara', lastInitial: 'O', gradeLevel: 3 });
    expect(student.studentCode).toMatch(/^[1-9][0-9]{3}$/);
    expect(await roster(cls.id)).toEqual([student]);
  });

  it('accepts a teacher-chosen code and rejects a duplicate with a field error', async () => {
    const cls = await createClass();
    expect((await addStudent(cls.id, { studentCode: '4242' })).statusCode).toBe(201);
    const dup = await addStudent(cls.id, { firstName: 'Ben', studentCode: '4242' });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error).toMatchObject({
      code: 'STUDENT_CODE_TAKEN',
      details: { field: 'studentCode' },
    });
  });

  it('the same code can be used in different classes', async () => {
    const a = await createClass();
    const b = await createClass();
    expect((await addStudent(a.id, { studentCode: '4242' })).statusCode).toBe(201);
    expect((await addStudent(b.id, { studentCode: '4242' })).statusCode).toBe(201);
  });

  it('edits a student; changing the code ends that student’s sessions', async () => {
    const cls = await createClass();
    const student = (await addStudent(cls.id, { studentCode: '1111' })).json<{
      student: RosterStudent;
    }>().student;
    const studentCookie = sessionCookie(await studentLogin(cls.classCode, '1111'));

    const res = await send(app, 'PATCH', `/api/classes/${cls.id}/students/${student.id}`, {
      cookie: teacher,
      payload: { firstName: 'Amy', studentCode: '2222' },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<{ student: RosterStudent }>().student).toMatchObject({
      firstName: 'Amy',
      studentCode: '2222',
    });
    expect((await send(app, 'GET', '/api/auth/me', { cookie: studentCookie })).json()).toEqual({
      auth: null,
    });
    expect((await studentLogin(cls.classCode, '1111')).statusCode).toBe(401);
    expect((await studentLogin(cls.classCode, '2222')).statusCode).toBe(200);
  });

  it('removing ends the enrollment but keeps the student and their history', async () => {
    const cls = await createClass();
    const student = (await addStudent(cls.id)).json<{ student: RosterStudent }>().student;
    const res = await send(app, 'DELETE', `/api/classes/${cls.id}/students/${student.id}`, {
      cookie: teacher,
    });
    expect(res.statusCode).toBe(204);
    expect(await roster(cls.id)).toEqual([]);
    expect(await db.student.count({ where: { id: student.id } })).toBe(1);
    const enrollment = await db.enrollment.findFirstOrThrow({ where: { studentId: student.id } });
    expect(enrollment.endedAt).not.toBeNull();
    expect((await studentLogin(cls.classCode, student.studentCode)).statusCode).toBe(401);
  });

  it('a student from another class is not found here', async () => {
    const mine = await createClass();
    const theirs = await createClass(otherTeacher);
    const theirStudent = (await addStudent(theirs.id, {}, otherTeacher)).json<{
      student: RosterStudent;
    }>().student;
    const res = await send(app, 'PATCH', `/api/classes/${mine.id}/students/${theirStudent.id}`, {
      cookie: teacher,
      payload: { firstName: 'Hacked' },
    });
    expect(res.statusCode).toBe(404);
    // And the other teacher's class itself is off limits.
    const direct = await send(
      app,
      'PATCH',
      `/api/classes/${theirs.id}/students/${theirStudent.id}`,
      { cookie: teacher, payload: { firstName: 'Hacked' } },
    );
    expect(direct.statusCode).toBe(403);
  });
});

describe('bulk add (T3.3)', () => {
  it('a 30-name paste creates 30 students with unique codes', async () => {
    const cls = await createClass();
    const names = Array.from({ length: 30 }, (_, i) => `Student${i} Last${i}`).join('\n');
    const res = await send(app, 'POST', `/api/classes/${cls.id}/students/bulk`, {
      cookie: teacher,
      payload: { names: `${names}\n\n` },
    });
    expect(res.statusCode, res.body).toBe(201);
    const created = res.json<{ students: RosterStudent[] }>().students;
    expect(created).toHaveLength(30);
    expect(new Set(created.map((s) => s.studentCode)).size).toBe(30);
    expect(await roster(cls.id)).toHaveLength(30);
  });

  it('rejects the whole paste when a line is invalid, and creates nothing', async () => {
    const cls = await createClass();
    const res = await send(app, 'POST', `/api/classes/${cls.id}/students/bulk`, {
      cookie: teacher,
      payload: { names: 'Amara Okafor\nBen\nChen W.' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatchObject({
      code: 'INVALID_ROSTER',
      details: { lines: [{ line: 2, text: 'Ben', message: 'Add a last name or initial' }] },
    });
    expect(await roster(cls.id)).toEqual([]);
  });
});

describe('regenerate codes (T3.11)', () => {
  it('a new class code: the old one fails, the new one works, and sessions end', async () => {
    const cls = await createClass();
    await addStudent(cls.id, { studentCode: '1234' });
    const studentCookie = sessionCookie(await studentLogin(cls.classCode, '1234'));

    const res = await send(app, 'POST', `/api/classes/${cls.id}/regenerate-code`, {
      cookie: teacher,
    });
    const updated = res.json<{ class: ClassSummary }>().class;
    expect(updated.classCode).not.toBe(cls.classCode);
    expect(updated.classCode).toMatch(CLASS_CODE_PATTERN);

    expect((await send(app, 'GET', '/api/auth/me', { cookie: studentCookie })).json()).toEqual({
      auth: null,
    });
    expect((await studentLogin(cls.classCode, '1234')).statusCode).toBe(401);
    expect((await studentLogin(updated.classCode, '1234')).statusCode).toBe(200);
  });

  it('a new student code ends only that student’s sessions', async () => {
    const cls = await createClass();
    const amara = (await addStudent(cls.id, { studentCode: '1111' })).json<{
      student: RosterStudent;
    }>().student;
    await addStudent(cls.id, { firstName: 'Ben', studentCode: '2222' });
    const amaraCookie = sessionCookie(await studentLogin(cls.classCode, '1111'));
    const benCookie = sessionCookie(await studentLogin(cls.classCode, '2222'));

    const res = await send(
      app,
      'POST',
      `/api/classes/${cls.id}/students/${amara.id}/regenerate-code`,
      { cookie: teacher },
    );
    const newCode = res.json<{ student: RosterStudent }>().student.studentCode;
    expect(newCode).not.toBe('1111');

    expect((await send(app, 'GET', '/api/auth/me', { cookie: amaraCookie })).json()).toEqual({
      auth: null,
    });
    const ben = await send(app, 'GET', '/api/auth/me', { cookie: benCookie });
    expect(ben.json().auth.student.firstName).toBe('Ben');
    expect((await studentLogin(cls.classCode, '1111')).statusCode).toBe(401);
    expect((await studentLogin(cls.classCode, newCode)).statusCode).toBe(200);
  });
});
