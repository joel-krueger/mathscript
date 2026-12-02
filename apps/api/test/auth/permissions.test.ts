import { sign } from '@fastify/cookie';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  canAccessStudent,
  canManageClass,
  requireClassManager,
  requireRole,
  requireStudent,
  requireStudentAccess,
} from '../../src/auth/permissions.js';
import { SESSION_COOKIE, createSession } from '../../src/auth/sessions.js';
import type { Auth } from '../../src/auth/types.js';
import { testDb } from '../helpers/db.js';
import { TEST_SESSION_SECRET, buildTestApp, send } from '../helpers/app.js';
import { createClass, createStudent, createUser, enroll } from '../helpers/factories.js';

const db = testDb();

/**
 * The world for every case:
 *   classA: teacherA + coTeacherA, students sam (enrolled) and lee (enrollment ENDED)
 *   classB: teacherB, student tia
 *   archived class: archTeacher, still has sam actively enrolled
 *   parentSam -> sam, parentTia -> tia
 */
async function buildWorld() {
  const [teacherA, coTeacherA, teacherB, archTeacher, parentSam, parentTia, admin] =
    await Promise.all([
      createUser({ role: 'teacher' }),
      createUser({ role: 'teacher' }),
      createUser({ role: 'teacher' }),
      createUser({ role: 'teacher' }),
      createUser({ role: 'parent' }),
      createUser({ role: 'parent' }),
      createUser({ role: 'admin' }),
    ]);
  const [classA, classB, archived] = await Promise.all([
    createClass(),
    createClass(),
    createClass({ name: 'Last year' }),
  ]);
  await db.class.update({ where: { id: archived.id }, data: { archivedAt: new Date() } });
  await db.classTeacher.createMany({
    data: [
      { classId: classA.id, userId: teacherA.id },
      { classId: classA.id, userId: coTeacherA.id },
      { classId: classB.id, userId: teacherB.id },
      { classId: archived.id, userId: archTeacher.id },
    ],
  });
  const [sam, lee, tia] = await Promise.all([createStudent(), createStudent(), createStudent()]);
  await enroll(classA.id, sam.id, '1001');
  const leeEnrollment = await enroll(classA.id, lee.id, '1002');
  await db.enrollment.update({ where: { id: leeEnrollment.id }, data: { endedAt: new Date() } });
  await enroll(classB.id, tia.id, '1001');
  await enroll(archived.id, sam.id, '1001');
  await db.parentStudent.createMany({
    data: [
      { parentUserId: parentSam.id, studentId: sam.id },
      { parentUserId: parentTia.id, studentId: tia.id },
    ],
  });

  const asUser = (u: {
    id: string;
    email: string;
    role: 'teacher' | 'parent' | 'admin';
    displayName: string;
  }): Auth => ({
    kind: 'user',
    sessionId: 'n/a',
    user: { id: u.id, email: u.email, role: u.role, displayName: u.displayName },
  });
  const asStudent = (s: typeof sam, classId: string): Auth => ({
    kind: 'student',
    sessionId: 'n/a',
    student: {
      id: s.id,
      firstName: s.firstName,
      lastInitial: s.lastInitial,
      gradeLevel: s.gradeLevel,
    },
    classId,
    className: 'x',
  });

  const actors = {
    anonymous: null,
    teacherA: asUser(teacherA),
    coTeacherA: asUser(coTeacherA),
    teacherB: asUser(teacherB),
    archTeacher: asUser(archTeacher),
    parentSam: asUser(parentSam),
    parentTia: asUser(parentTia),
    admin: asUser(admin),
    studentSam: asStudent(sam, classA.id),
    studentTia: asStudent(tia, classB.id),
  } satisfies Record<string, Auth | null>;

  return { actors, students: { sam, lee, tia }, classes: { classA, classB, archived } };
}

type World = Awaited<ReturnType<typeof buildWorld>>;
type Actor = keyof World['actors'];

let world: World;
beforeEach(async () => {
  world = await buildWorld();
});

describe('canAccessStudent (T2.6)', () => {
  const cases: [Actor, 'sam' | 'lee' | 'tia', boolean, string][] = [
    ['anonymous', 'sam', false, 'signed out'],
    ['teacherA', 'sam', true, 'teacher of the student’s class'],
    ['coTeacherA', 'sam', true, 'co-teacher of the student’s class'],
    ['teacherA', 'tia', false, 'teacher of a different class'],
    ['teacherA', 'lee', false, 'former teacher (enrollment ended)'],
    ['teacherB', 'sam', false, 'teacher of a different class (other way)'],
    ['archTeacher', 'sam', true, 'teacher of an archived class, enrollment not ended'],
    ['parentSam', 'sam', true, 'linked parent'],
    ['parentSam', 'tia', false, 'parent of a different child'],
    ['parentTia', 'sam', false, 'parent of a different child (other way)'],
    ['studentSam', 'sam', true, 'the student themself'],
    ['studentSam', 'tia', false, 'another student'],
    ['studentTia', 'sam', false, 'another student (other way)'],
    ['admin', 'sam', true, 'admin'],
    ['admin', 'lee', true, 'admin, student with no active class'],
  ];

  it.each(cases)('%s -> %s: %s (%s)', async (actor, student, expected) => {
    const result = await canAccessStudent(db, world.actors[actor], world.students[student].id);
    expect(result).toBe(expected);
  });

  it('returns false for a malformed id instead of throwing', async () => {
    expect(await canAccessStudent(db, world.actors.admin, 'not-a-uuid')).toBe(false);
  });
});

describe('canManageClass (T2.6)', () => {
  const cases: [Actor, 'classA' | 'classB' | 'archived', boolean, string][] = [
    ['anonymous', 'classA', false, 'signed out'],
    ['teacherA', 'classA', true, 'teacher of the class'],
    ['coTeacherA', 'classA', true, 'co-teacher'],
    ['teacherB', 'classA', false, 'teacher of a different class'],
    ['teacherA', 'classB', false, 'teacher of a different class (other way)'],
    ['archTeacher', 'archived', true, 'teacher of an archived class'],
    ['parentSam', 'classA', false, 'parent of a student in the class'],
    ['studentSam', 'classA', false, 'student in the class'],
    ['admin', 'classB', true, 'admin'],
  ];

  it.each(cases)('%s -> %s: %s (%s)', async (actor, cls, expected) => {
    expect(await canManageClass(db, world.actors[actor], world.classes[cls].id)).toBe(expected);
  });
});

describe('preHandler wrappers (T2.6)', () => {
  let app: FastifyInstance;
  const logs: Record<string, unknown>[] = [];

  beforeAll(async () => {
    app = await buildTestApp({
      logger: {
        level: 'info',
        stream: { write: (line: string) => void logs.push(JSON.parse(line)) },
      },
      apiPlugins: [
        async (api) => {
          api.get('/t/teacher-only', { preHandler: requireRole('teacher') }, async () => ({
            ok: 1,
          }));
          api.get('/t/student-only', { preHandler: requireStudent }, async () => ({ ok: 1 }));
          api.get('/t/students/:studentId', { preHandler: requireStudentAccess() }, async () => ({
            ok: 1,
          }));
          api.get('/t/classes/:classId', { preHandler: requireClassManager() }, async () => ({
            ok: 1,
          }));
        },
      ],
    });
  });
  afterAll(async () => {
    await app.close();
  });

  async function cookieFor(actor: Actor): Promise<string | undefined> {
    const auth = world.actors[actor];
    if (!auth) return undefined;
    const owner =
      auth.kind === 'user'
        ? { userId: auth.user.id }
        : { studentId: auth.student.id, classId: auth.classId };
    const { token } = await createSession(db, owner);
    return `${SESSION_COOKIE}=${sign(token, TEST_SESSION_SECRET)}`;
  }
  const get = async (actor: Actor, url: string) =>
    (await send(app, 'GET', url, { cookie: await cookieFor(actor) })).statusCode;

  it('requireRole: 401 signed out, 403 wrong role or student, 200 right role', async () => {
    expect(await get('anonymous', '/api/t/teacher-only')).toBe(401);
    expect(await get('parentSam', '/api/t/teacher-only')).toBe(403);
    expect(await get('studentSam', '/api/t/teacher-only')).toBe(403);
    expect(await get('teacherA', '/api/t/teacher-only')).toBe(200);
  });

  it('requireStudent: only students', async () => {
    expect(await get('anonymous', '/api/t/student-only')).toBe(401);
    expect(await get('teacherA', '/api/t/student-only')).toBe(403);
    expect(await get('studentSam', '/api/t/student-only')).toBe(200);
  });

  it('requireStudentAccess applies canAccessStudent to the route param', async () => {
    const url = `/api/t/students/${world.students.sam.id}`;
    expect(await get('anonymous', url)).toBe(401);
    expect(await get('teacherB', url)).toBe(403);
    expect(await get('parentTia', url)).toBe(403);
    expect(await get('teacherA', url)).toBe(200);
    expect(await get('parentSam', url)).toBe(200);
    expect(await get('studentSam', url)).toBe(200);
    expect(await get('teacherA', '/api/t/students/not-a-uuid')).toBe(403);
  });

  it('requireClassManager applies canManageClass to the route param', async () => {
    const url = `/api/t/classes/${world.classes.classA.id}`;
    expect(await get('teacherB', url)).toBe(403);
    expect(await get('studentSam', url)).toBe(403);
    expect(await get('coTeacherA', url)).toBe(200);
  });

  it('logs every admin access, and only admin access', async () => {
    logs.length = 0;
    expect(await get('admin', `/api/t/students/${world.students.tia.id}`)).toBe(200);
    expect(await get('teacherA', `/api/t/students/${world.students.sam.id}`)).toBe(200);

    const adminLogs = logs.filter((l) => l.msg === 'admin access');
    expect(adminLogs).toHaveLength(1);
    expect(adminLogs[0]).toMatchObject({ studentId: world.students.tia.id });
  });
});
