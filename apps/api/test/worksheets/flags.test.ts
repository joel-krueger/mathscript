import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadCatalog } from '@mathscript/curriculum';
import type {
  ClassSummary,
  CreateWorksheetsResponse,
  FlagResponse,
  FlagsResponse,
  RosterStudent,
  StudentWorksheetResponse,
} from '@mathscript/shared';
import { syncCatalog } from '../../src/catalog/sync.js';
import { testDb } from '../helpers/db.js';
import { buildTestApp, registerAndSignIn, send, sessionCookie } from '../helpers/app.js';

const db = testDb();
let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp();
});
afterAll(async () => {
  await app.close();
});

let teacher: string;
let cls: ClassSummary;
let amara: RosterStudent;
let ben: RosterStudent;
let skillId: string;

async function makeClass(cookie: string, name: string, names: string) {
  const created = (
    await send(app, 'POST', '/api/classes', {
      cookie,
      payload: { name, gradeLevel: 0, timezone: 'America/Chicago' },
    })
  ).json<{ class: ClassSummary }>().class;
  const bulk = await send(app, 'POST', `/api/classes/${created.id}/students/bulk`, {
    cookie,
    payload: { names },
  });
  return { cls: created, students: bulk.json<{ students: RosterStudent[] }>().students };
}

beforeEach(async () => {
  await syncCatalog(db, loadCatalog());
  skillId = (await db.skill.findUniqueOrThrow({ where: { slug: 'add-within-5' } })).id;
  teacher = await registerAndSignIn(app);
  const made = await makeClass(teacher, 'Room K', 'Amara Okafor\nBen Kim');
  cls = made.cls;
  [amara, ben] = made.students as [RosterStudent, RosterStudent];
});

/** Amara answers `wrong` problems wrong (with "9", never right within 5) on screen. */
async function wrongAnswers(wrong: number) {
  const created = await send(app, 'POST', '/api/worksheets', {
    cookie: teacher,
    payload: {
      classId: cls.id,
      studentIds: [amara.id],
      mode: 'interactive',
      source: 'skill',
      skillIds: [skillId],
      count: wrong,
    },
  });
  expect(created.statusCode, created.body).toBe(201);
  const login = await send(app, 'POST', '/api/auth/student-login', {
    payload: { classCode: cls.classCode, studentCode: amara.studentCode },
  });
  const student = sessionCookie(login)!;
  const [ws] = created.json<CreateWorksheetsResponse>().worksheets;
  const { worksheet } = (
    await send(app, 'GET', `/api/me/worksheets/${ws!.id}`, { cookie: student })
  ).json<StudentWorksheetResponse>();
  for (const item of worksheet.items) {
    const res = await send(app, 'POST', `/api/me/worksheets/${ws!.id}/items/${item.id}/answer`, {
      cookie: student,
      payload: { response: '9', timeMs: 1000 },
    });
    expect(res.statusCode, res.body).toBe(200);
  }
}

/** A flag as recordAttempt raises it (tests don't need to drive a whole struggle). */
const raise = (studentId = amara.id, at = new Date()) =>
  db.flag.create({ data: { studentId, skillId, reason: 'Struggling', createdAt: at } });

const list = (cookie: string, path = '/api/flags') => send(app, 'GET', path, { cookie });

describe('flags (T10.4)', () => {
  it('a struggling student’s flag is listed with their recent wrong answers', async () => {
    await wrongAnswers(6); // enough wrong answers for recordAttempt to raise a flag
    const flag = await db.flag.findFirstOrThrow({ where: { studentId: amara.id } });
    const res = await list(teacher, `/api/classes/${cls.id}/flags?status=open`);
    expect(res.statusCode, res.body).toBe(200);
    const { flags } = res.json<FlagsResponse>();
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({
      id: flag.id,
      status: 'open',
      reason: flag.reason,
      note: null,
      resolvedBy: null,
      student: { id: amara.id, firstName: 'Amara', lastInitial: 'O' },
      skill: { id: skillId, name: expect.any(String) },
      class: { id: cls.id, name: 'Room K' },
    });
    const wrong = flags[0]!.recentWrong;
    expect(wrong).toHaveLength(5);
    for (const w of wrong) {
      expect(w).toMatchObject({ response: '9', source: 'interactive' });
      expect(w.correctAnswer).not.toBe('9');
      expect(w.prompt.length).toBeGreaterThan(0);
    }
    expect(wrong.map((w) => w.createdAt)).toEqual(
      [...wrong.map((w) => w.createdAt)].sort().reverse(),
    );
  });

  it('acknowledge, then resolve with a note; the status filter follows', async () => {
    const flag = await raise();
    const ack = await send(app, 'POST', `/api/flags/${flag.id}/acknowledge`, { cookie: teacher });
    expect(ack.statusCode, ack.body).toBe(200);
    expect(ack.json<FlagResponse>().flag.status).toBe('acknowledged');
    // Again is fine.
    expect(
      (await send(app, 'POST', `/api/flags/${flag.id}/acknowledge`, { cookie: teacher }))
        .statusCode,
    ).toBe(200);

    const count = async (status: string) =>
      (await list(teacher, `/api/flags?status=${status}`)).json<FlagsResponse>().flags.length;
    expect([await count('open'), await count('acknowledged'), await count('unresolved')]).toEqual([
      0, 1, 1,
    ]);

    const resolved = await send(app, 'POST', `/api/flags/${flag.id}/resolve`, {
      cookie: teacher,
      payload: { note: '  Worked with her one-on-one.  ' },
    });
    expect(resolved.statusCode, resolved.body).toBe(200);
    expect(resolved.json<FlagResponse>().flag).toMatchObject({
      status: 'resolved',
      note: 'Worked with her one-on-one.',
      resolvedBy: { displayName: expect.any(String) },
      resolvedAt: expect.any(String),
    });
    expect(await count('unresolved')).toBe(0);
    expect(await count('resolved')).toBe(1);

    for (const action of ['acknowledge', 'resolve']) {
      const again = await send(app, 'POST', `/api/flags/${flag.id}/${action}`, {
        cookie: teacher,
      });
      expect(again.statusCode).toBe(409);
      expect(again.json().error.code).toBe('FLAG_RESOLVED');
    }
    // Resolving frees the slot: the student can be flagged again for the skill.
    await expect(raise()).resolves.toBeTruthy();
  });

  it('resolve without a note; a long note is rejected', async () => {
    const flag = await raise();
    const tooLong = await send(app, 'POST', `/api/flags/${flag.id}/resolve`, {
      cookie: teacher,
      payload: { note: 'x'.repeat(1001) },
    });
    expect(tooLong.statusCode).toBe(400);
    const res = await send(app, 'POST', `/api/flags/${flag.id}/resolve`, { cookie: teacher });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<FlagResponse>().flag.note).toBeNull();
  });

  it('the teacher-wide list covers all of the teacher’s classes, newest first', async () => {
    const other = await makeClass(teacher, 'Room 2', 'Chen Li');
    await raise(amara.id, new Date(Date.now() - 60_000));
    await raise(other.students[0]!.id);
    const { flags } = (await list(teacher)).json<FlagsResponse>();
    expect(flags.map((f) => [f.student.firstName, f.class.name])).toEqual([
      ['Chen', 'Room 2'],
      ['Amara', 'Room K'],
    ]);
  });

  it('other teachers, parents and students see nothing and can’t act', async () => {
    const flag = await raise();
    const stranger = await registerAndSignIn(app);
    await makeClass(stranger, 'Elsewhere', 'Dana Ruiz');
    expect((await list(stranger)).json<FlagsResponse>().flags).toEqual([]);
    expect((await list(stranger, `/api/classes/${cls.id}/flags`)).statusCode).toBe(403);
    expect(
      (await send(app, 'POST', `/api/flags/${flag.id}/resolve`, { cookie: stranger })).statusCode,
    ).toBe(403);

    // Amara's parent can see Amara, but not flags.
    const parent = await registerAndSignIn(app, { role: 'parent' });
    const invite = await send(
      app,
      'POST',
      `/api/classes/${cls.id}/students/${amara.id}/parent-invites`,
      { cookie: teacher },
    );
    await send(app, 'POST', '/api/parent/invites/redeem', {
      cookie: parent,
      payload: { code: invite.json<{ code: string }>().code },
    });
    expect((await list(parent)).statusCode).toBe(403);
    expect(
      (await send(app, 'POST', `/api/flags/${flag.id}/acknowledge`, { cookie: parent })).statusCode,
    ).toBe(403);

    expect((await send(app, 'GET', '/api/flags')).statusCode).toBe(401);
    expect(
      (await send(app, 'POST', '/api/flags/not-a-uuid/acknowledge', { cookie: teacher }))
        .statusCode,
    ).toBe(404);
  });

  it('a student who leaves the class drops out of the teacher’s flags', async () => {
    await raise(ben.id);
    expect((await list(teacher)).json<FlagsResponse>().flags).toHaveLength(1);
    await db.enrollment.updateMany({ where: { studentId: ben.id }, data: { endedAt: new Date() } });
    expect((await list(teacher)).json<FlagsResponse>().flags).toEqual([]);
  });
});
