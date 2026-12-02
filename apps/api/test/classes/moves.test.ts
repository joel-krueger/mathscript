import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ClassSummary, IssuedCode, ParentChild, RosterStudent } from '@mathscript/shared';
import { testDb } from '../helpers/db.js';
import { buildTestApp, registerAndSignIn, send, sessionCookie } from '../helpers/app.js';
import { createSkill } from '../helpers/factories.js';

// T3.10: in every move the student keeps their skill state, attempts, and parent links, and
// the old teacher loses access.

const db = testDb();
let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp();
});
afterAll(async () => {
  await app.close();
});

let teacher: string;
let parent: string;
let cls: ClassSummary;
let amara: RosterStudent;

async function newClass(cookie: string, body: object = {}): Promise<ClassSummary> {
  const res = await send(app, 'POST', '/api/classes', {
    cookie,
    payload: { name: 'Room 12', gradeLevel: 3, timezone: 'America/Chicago', ...body },
  });
  return res.json<{ class: ClassSummary }>().class;
}

beforeEach(async () => {
  teacher = await registerAndSignIn(app);
  parent = await registerAndSignIn(app, { role: 'parent' });
  cls = await newClass(teacher);
  amara = (
    await send(app, 'POST', `/api/classes/${cls.id}/students`, {
      cookie: teacher,
      payload: { firstName: 'Amara', lastInitial: 'O', studentCode: '1234' },
    })
  ).json<{ student: RosterStudent }>().student;

  // History: a skill state row and a parent link.
  const skill = await createSkill();
  await db.studentSkillState.create({
    data: { studentId: amara.id, skillId: skill.id, masteryScore: 0.8, attempts: 10, correct: 8 },
  });
  const invite = await send(
    app,
    'POST',
    `/api/classes/${cls.id}/students/${amara.id}/parent-invites`,
    { cookie: teacher },
  );
  await send(app, 'POST', '/api/parent/invites/redeem', {
    cookie: parent,
    payload: { code: invite.json<IssuedCode>().code },
  });
});

async function expectHistoryKept() {
  expect(await db.studentSkillState.count({ where: { studentId: amara.id } })).toBe(1);
  const kids = (await send(app, 'GET', '/api/parent/children', { cookie: parent })).json<{
    children: ParentChild[];
  }>().children;
  expect(kids.map((k) => k.id)).toEqual([amara.id]);
}

const roster = async (classId: string, cookie: string) =>
  (await send(app, 'GET', `/api/classes/${classId}/students`, { cookie })).json<{
    students: RosterStudent[];
  }>().students;

const studentLogin = (classCode: string, studentCode: string) =>
  send(app, 'POST', '/api/auth/student-login', { payload: { classCode, studentCode } });

describe('move within one teacher', () => {
  it('ends the old enrollment, enrolls in the new class with the same code, keeps history', async () => {
    const other = await newClass(teacher, { name: 'Room 14' });
    const studentCookie = sessionCookie(await studentLogin(cls.classCode, '1234'));
    const res = await send(app, 'POST', `/api/classes/${cls.id}/students/${amara.id}/move`, {
      cookie: teacher,
      payload: { toClassId: other.id },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<{ student: RosterStudent }>().student.studentCode).toBe('1234');
    expect(await roster(cls.id, teacher)).toEqual([]);
    expect((await roster(other.id, teacher)).map((s) => s.id)).toEqual([amara.id]);
    expect((await send(app, 'GET', '/api/auth/me', { cookie: studentCookie })).json()).toEqual({
      auth: null,
    });
    expect((await studentLogin(other.classCode, '1234')).statusCode).toBe(200);
    await expectHistoryKept();
  });

  it('gets a new code when the old one is taken in the target class', async () => {
    const other = await newClass(teacher, { name: 'Room 14' });
    await send(app, 'POST', `/api/classes/${other.id}/students`, {
      cookie: teacher,
      payload: { firstName: 'Ben', lastInitial: 'K', studentCode: '1234' },
    });
    const res = await send(app, 'POST', `/api/classes/${cls.id}/students/${amara.id}/move`, {
      cookie: teacher,
      payload: { toClassId: other.id },
    });
    expect(res.json<{ student: RosterStudent }>().student.studentCode).not.toBe('1234');
  });

  it('can’t move into another teacher’s class', async () => {
    const otherTeacher = await registerAndSignIn(app);
    const theirs = await newClass(otherTeacher);
    const res = await send(app, 'POST', `/api/classes/${cls.id}/students/${amara.id}/move`, {
      cookie: teacher,
      payload: { toClassId: theirs.id },
    });
    expect(res.statusCode).toBe(403);
    expect((await roster(cls.id, teacher)).map((s) => s.id)).toEqual([amara.id]);
  });
});

describe('transfer to another teacher', () => {
  it('the new teacher redeems the code; the old teacher gets 403 afterwards', async () => {
    const newTeacher = await registerAndSignIn(app);
    const theirs = await newClass(newTeacher, { name: 'Room 20' });
    const issued = await send(
      app,
      'POST',
      `/api/classes/${cls.id}/students/${amara.id}/transfer-codes`,
      { cookie: teacher },
    );
    expect(issued.statusCode, issued.body).toBe(201);
    const { code } = issued.json<IssuedCode>();

    const res = await send(app, 'POST', `/api/classes/${theirs.id}/transfers/redeem`, {
      cookie: newTeacher,
      payload: { code },
    });
    expect(res.statusCode, res.body).toBe(201);
    expect((await roster(theirs.id, newTeacher)).map((s) => s.id)).toEqual([amara.id]);
    expect(await roster(cls.id, teacher)).toEqual([]);
    await expectHistoryKept();

    // The old teacher can no longer act on the student, in any class.
    const edit = await send(app, 'PATCH', `/api/classes/${theirs.id}/students/${amara.id}`, {
      cookie: teacher,
      payload: { firstName: 'X' },
    });
    expect(edit.statusCode).toBe(403);
    const { canAccessStudent } = await import('../../src/auth/permissions.js');
    const me = (await send(app, 'GET', '/api/auth/me', { cookie: teacher })).json().auth;
    expect(
      await canAccessStudent(db, { kind: 'user', sessionId: 'x', user: me.user }, amara.id),
    ).toBe(false);

    // Single use.
    const again = await send(app, 'POST', `/api/classes/${theirs.id}/transfers/redeem`, {
      cookie: newTeacher,
      payload: { code },
    });
    expect(again.json().error.code).toBe('TRANSFER_CODE_USED');
  });

  it('expired codes fail', async () => {
    const newTeacher = await registerAndSignIn(app);
    const theirs = await newClass(newTeacher);
    const { code } = (
      await send(app, 'POST', `/api/classes/${cls.id}/students/${amara.id}/transfer-codes`, {
        cookie: teacher,
      })
    ).json<IssuedCode>();
    await db.transferCode.update({
      where: { code },
      data: {
        createdAt: new Date(Date.now() - 20 * 86_400_000),
        expiresAt: new Date(Date.now() - 1),
      },
    });
    const res = await send(app, 'POST', `/api/classes/${theirs.id}/transfers/redeem`, {
      cookie: newTeacher,
      payload: { code },
    });
    expect(res.json().error.code).toBe('TRANSFER_CODE_EXPIRED');
    expect((await roster(cls.id, teacher)).map((s) => s.id)).toEqual([amara.id]);
  });
});

describe('new school year', () => {
  it('creates a grade+1 class with the same students and codes, archives the old one', async () => {
    const coTeacher = await registerAndSignIn(app);
    const coId = (await send(app, 'GET', '/api/auth/me', { cookie: coTeacher })).json().auth.user
      .id;
    await db.classTeacher.create({ data: { classId: cls.id, userId: coId } });

    const res = await send(app, 'POST', `/api/classes/${cls.id}/new-year`, {
      cookie: teacher,
      payload: { name: 'Room 12 (2027–28)' },
    });
    expect(res.statusCode, res.body).toBe(201);
    const next = res.json<{ class: ClassSummary }>().class;
    expect(next).toMatchObject({ name: 'Room 12 (2027–28)', gradeLevel: 4, studentCount: 1 });
    expect(next.classCode).not.toBe(cls.classCode);

    const nextRoster = await roster(next.id, teacher);
    expect(nextRoster).toEqual([
      expect.objectContaining({ id: amara.id, studentCode: '1234', gradeLevel: 4 }),
    ]);
    // Co-teachers come along.
    expect((await roster(next.id, coTeacher)).map((s) => s.id)).toEqual([amara.id]);

    const old = (await send(app, 'GET', `/api/classes/${cls.id}`, { cookie: teacher })).json<{
      class: ClassSummary;
    }>().class;
    expect(old.archivedAt).not.toBeNull();
    expect(old.studentCount).toBe(0);
    expect((await studentLogin(cls.classCode, '1234')).statusCode).toBe(401);
    expect((await studentLogin(next.classCode, '1234')).statusCode).toBe(200);
    await expectHistoryKept();
  });

  it('a teacher not on the new class loses access when the old enrollments end', async () => {
    // Simulate a former teacher: on the old class only, removed from the new one afterwards.
    const formerTeacher = await registerAndSignIn(app);
    const formerId = (await send(app, 'GET', '/api/auth/me', { cookie: formerTeacher })).json().auth
      .user.id;
    await db.classTeacher.create({ data: { classId: cls.id, userId: formerId } });
    const next = (
      await send(app, 'POST', `/api/classes/${cls.id}/new-year`, { cookie: teacher, payload: {} })
    ).json<{ class: ClassSummary }>().class;
    await db.classTeacher.delete({
      where: { classId_userId: { classId: next.id, userId: formerId } },
    });
    const { canAccessStudent } = await import('../../src/auth/permissions.js');
    const me = (await send(app, 'GET', '/api/auth/me', { cookie: formerTeacher })).json().auth;
    expect(
      await canAccessStudent(db, { kind: 'user', sessionId: 'x', user: me.user }, amara.id),
    ).toBe(false);
    expect(
      (await send(app, 'GET', `/api/classes/${next.id}/students`, { cookie: formerTeacher }))
        .statusCode,
    ).toBe(403);
  });

  it('grade 8 is the last grade', async () => {
    const eighth = await newClass(teacher, { gradeLevel: 8 });
    const res = await send(app, 'POST', `/api/classes/${eighth.id}/new-year`, {
      cookie: teacher,
      payload: {},
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('LAST_GRADE');
  });
});
