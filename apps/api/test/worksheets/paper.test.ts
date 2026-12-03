import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadCatalog } from '@mathscript/curriculum';
import type {
  ChildWorksheetsResponse,
  ClassAssignmentsResponse,
  ClassSummary,
  CreateWorksheetsResponse,
  RosterStudent,
  StudentWorksheetsResponse,
  WorksheetBatchResponse,
  WorksheetLookupResponse,
  WorksheetReviewResponse,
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
let parent: string;
let cls: ClassSummary;
let amara: RosterStudent;
let ben: RosterStudent;
let skillIds: Record<string, string>;

beforeEach(async () => {
  await syncCatalog(db, loadCatalog());
  skillIds = Object.fromEntries((await db.skill.findMany()).map((s) => [s.slug, s.id]));
  teacher = await registerAndSignIn(app);
  cls = (
    await send(app, 'POST', '/api/classes', {
      cookie: teacher,
      payload: { name: 'Room K', gradeLevel: 0, timezone: 'America/Chicago' },
    })
  ).json<{ class: ClassSummary }>().class;
  const bulk = await send(app, 'POST', `/api/classes/${cls.id}/students/bulk`, {
    cookie: teacher,
    payload: { names: 'Amara Okafor\nBen Kim' },
  });
  [amara, ben] = bulk.json<{ students: RosterStudent[] }>().students as [
    RosterStudent,
    RosterStudent,
  ];
  // Amara's parent.
  parent = await registerAndSignIn(app, { role: 'parent' });
  const invite = await send(
    app,
    'POST',
    `/api/classes/${cls.id}/students/${amara.id}/parent-invites`,
    {
      cookie: teacher,
    },
  );
  const redeemed = await send(app, 'POST', '/api/parent/invites/redeem', {
    cookie: parent,
    payload: { code: invite.json<{ code: string }>().code },
  });
  expect(redeemed.statusCode, redeemed.body).toBe(201);
});

async function studentCookie(s: RosterStudent) {
  const res = await send(app, 'POST', '/api/auth/student-login', {
    payload: { classCode: cls.classCode, studentCode: s.studentCode },
  });
  return sessionCookie(res)!;
}

async function paperAssignment(count = 4) {
  const res = await send(app, 'POST', '/api/worksheets', {
    cookie: teacher,
    payload: {
      classId: cls.id,
      mode: 'paper',
      source: 'skill',
      skillIds: [skillIds['add-within-5']],
      count,
    },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<CreateWorksheetsResponse>();
}

async function parentWorksheet(count = 4, cookie = parent, studentId = amara.id) {
  return send(app, 'POST', `/api/students/${studentId}/worksheets`, {
    cookie,
    payload: { source: 'skill', skillIds: [skillIds['add-within-5']], count },
  });
}

const review = async (cookie: string, id: string) =>
  (await send(app, 'GET', `/api/worksheets/${id}`, { cookie })).json<WorksheetReviewResponse>()
    .worksheet;

const results = (cookie: string, id: string, marks: { itemId: string; isCorrect: boolean }[]) =>
  send(app, 'POST', `/api/worksheets/${id}/results`, { cookie, payload: { marks } });

describe('printing (T9.1, T9.2)', () => {
  it('a batch returns every student’s worksheet, with answers, sorted by name', async () => {
    const created = await paperAssignment();
    const res = await send(app, 'GET', `/api/worksheets/batches/${created.batchId}`, {
      cookie: teacher,
    });
    expect(res.statusCode, res.body).toBe(200);
    const { worksheets } = res.json<WorksheetBatchResponse>();
    expect(worksheets.map((w) => w.student.firstName)).toEqual(['Amara', 'Ben']);
    expect(worksheets.every((w) => w.mode === 'paper' && w.items.length === 4)).toBe(true);
    expect(worksheets[0]!.items[0]!.correctAnswer).toMatch(/^\d+$/);
    expect(worksheets[0]!.shortCode).toMatch(/^[A-Z0-9]{8}$/);
  });

  it('only the class’s teachers get the batch; students never get answers', async () => {
    const created = await paperAssignment();
    const other = await registerAndSignIn(app);
    const batch = `/api/worksheets/batches/${created.batchId}`;
    expect((await send(app, 'GET', batch, { cookie: other })).statusCode).toBe(403);
    expect((await send(app, 'GET', batch, { cookie: parent })).statusCode).toBe(403);
    const student = await studentCookie(amara);
    expect((await send(app, 'GET', batch, { cookie: student })).statusCode).toBe(403);
    const key = `/api/worksheets/${created.worksheets[0]!.id}`;
    expect((await send(app, 'GET', key, { cookie: student })).statusCode).toBe(403);
    expect(
      (
        await send(app, 'GET', '/api/worksheets/batches/00000000-0000-4000-8000-000000000000', {
          cookie: teacher,
        })
      ).statusCode,
    ).toBe(404);
  });
});

describe('parent paper practice (T9.3)', () => {
  it('a parent makes a paper worksheet for their child; it stays out of class lists', async () => {
    const res = await parentWorksheet();
    expect(res.statusCode, res.body).toBe(201);
    const created = res.json<CreateWorksheetsResponse>();
    expect(created.batchId).toBeNull();
    const row = await db.worksheet.findUniqueOrThrow({ where: { id: created.worksheets[0]!.id } });
    expect(row).toMatchObject({
      mode: 'paper',
      createdByRole: 'parent',
      classId: null,
      studentId: amara.id,
    });

    const mine = await send(app, 'GET', `/api/students/${amara.id}/worksheets`, { cookie: parent });
    expect(mine.json<ChildWorksheetsResponse>().worksheets.map((w) => w.id)).toEqual([row.id]);
    // Not on the child's screen, not in the teacher's assignments.
    const student = await studentCookie(amara);
    const list = await send(app, 'GET', '/api/me/worksheets', { cookie: student });
    expect(list.json<StudentWorksheetsResponse>().worksheets).toHaveLength(0);
    const assignments = await send(app, 'GET', `/api/classes/${cls.id}/worksheets`, {
      cookie: teacher,
    });
    expect(assignments.json<ClassAssignmentsResponse>().assignments).toHaveLength(0);
    // The parent can print it with its key.
    expect((await review(parent, row.id)).items[0]!.correctAnswer).toBeTruthy();
  });

  it('only for a linked child, and only parents', async () => {
    expect((await parentWorksheet(4, parent, ben.id)).statusCode).toBe(403);
    expect((await parentWorksheet(4, teacher)).statusCode).toBe(403);
    const bad = await send(app, 'POST', `/api/students/${amara.id}/worksheets`, {
      cookie: parent,
      payload: { source: 'skill', count: 4 },
    });
    expect(bad.statusCode).toBe(400);
  });
});

describe('paper results (T9.4)', () => {
  it('finds a worksheet by its printed code, for adults who can see the student', async () => {
    const created = await paperAssignment();
    const { id, shortCode } = created.worksheets.find((w) => w.studentId === amara.id)!;
    const found = await send(app, 'GET', `/api/worksheets/by-code/${shortCode.toLowerCase()}`, {
      cookie: teacher,
    });
    expect(found.json<WorksheetLookupResponse>()).toEqual({ worksheetId: id });
    expect(
      (await send(app, 'GET', `/api/worksheets/by-code/${shortCode}`, { cookie: parent }))
        .statusCode,
    ).toBe(200);
    const stranger = await registerAndSignIn(app, { role: 'parent' });
    const hidden = await send(app, 'GET', `/api/worksheets/by-code/${shortCode}`, {
      cookie: stranger,
    });
    expect(hidden.statusCode).toBe(404);
    expect(
      (await send(app, 'GET', '/api/worksheets/by-code/nope', { cookie: teacher })).statusCode,
    ).toBe(404);
  });

  it('a teacher marks problems; mastery moves; the worksheet completes when all are marked', async () => {
    const created = await paperAssignment();
    const id = created.worksheets.find((w) => w.studentId === amara.id)!.id;
    const items = (await review(teacher, id)).items;

    const first = await results(teacher, id, [
      { itemId: items[0]!.id, isCorrect: true },
      { itemId: items[1]!.id, isCorrect: false },
    ]);
    expect(first.statusCode, first.body).toBe(200);
    const partial = first.json<WorksheetReviewResponse>().worksheet;
    expect(partial).toMatchObject({ status: 'in_progress', answered: 2, correct: 1 });

    const again = await results(teacher, id, [{ itemId: items[0]!.id, isCorrect: false }]);
    expect(again.statusCode).toBe(409);

    const rest = await results(
      teacher,
      id,
      items.slice(2).map((i) => ({ itemId: i.id, isCorrect: true })),
    );
    const done = rest.json<WorksheetReviewResponse>().worksheet;
    expect(done).toMatchObject({ status: 'completed', answered: 4, correct: 3 });

    const attempts = await db.attempt.findMany({ where: { studentId: amara.id } });
    expect(attempts).toHaveLength(4);
    expect(
      attempts.every((a) => a.source === 'paper' && a.recordedByUserId && a.countsForFlags),
    ).toBe(true);
    const state = await db.studentSkillState.findFirstOrThrow({
      where: { studentId: amara.id, skillId: skillIds['add-within-5'] },
    });
    expect(state).toMatchObject({ attempts: 4, correct: 3, status: 'learning' });
  });

  it('rejects interactive worksheets, unknown problems, and a parent grading teacher work', async () => {
    const created = await paperAssignment();
    const id = created.worksheets.find((w) => w.studentId === amara.id)!.id;
    const items = (await review(teacher, id)).items;
    const parentTry = await results(parent, id, [{ itemId: items[0]!.id, isCorrect: true }]);
    expect(parentTry.statusCode).toBe(403);
    const unknown = await results(teacher, id, [
      { itemId: '00000000-0000-4000-8000-000000000000', isCorrect: true },
    ]);
    expect(unknown.statusCode).toBe(400);

    const interactive = await send(app, 'POST', '/api/worksheets', {
      cookie: teacher,
      payload: {
        classId: cls.id,
        mode: 'interactive',
        source: 'skill',
        skillIds: [skillIds['add-within-5']],
        count: 2,
      },
    });
    const iws = interactive.json<CreateWorksheetsResponse>().worksheets[0]!.id;
    const iitem = (await review(teacher, iws)).items[0]!.id;
    const res = await results(teacher, iws, [{ itemId: iitem, isCorrect: true }]);
    expect(res.statusCode).toBe(409);
    expect(res.json<{ error: { code: string } }>().error.code).toBe('NOT_PAPER');
  });

  it('parent-graded results update mastery but never open a flag', async () => {
    const created = (await parentWorksheet(20)).json<CreateWorksheetsResponse>();
    const id = created.worksheets[0]!.id;
    const items = (await review(parent, id)).items;
    const res = await results(
      parent,
      id,
      items.map((i) => ({ itemId: i.id, isCorrect: false })),
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<WorksheetReviewResponse>().worksheet.status).toBe('completed');
    const attempts = await db.attempt.findMany({ where: { studentId: amara.id } });
    expect(attempts).toHaveLength(20);
    expect(attempts.every((a) => !a.countsForFlags)).toBe(true);
    expect(await db.flag.count({ where: { studentId: amara.id } })).toBe(0);
    const state = await db.studentSkillState.findFirstOrThrow({ where: { studentId: amara.id } });
    expect(state.attempts).toBe(20);
  });
});
