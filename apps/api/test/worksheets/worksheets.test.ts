import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadCatalog } from '@mathscript/curriculum';
import { formatAnswer, type AnswerSpec } from '@mathscript/generators';
import type {
  ClassAssignmentsResponse,
  ClassSummary,
  CreateWorksheetsResponse,
  PracticeResponse,
  RosterStudent,
  StudentWorksheetResponse,
  StudentWorksheetsResponse,
  SubmitAnswerResponse,
  WorksheetCompletionSummary,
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
});

async function studentCookie(s: RosterStudent) {
  const res = await send(app, 'POST', '/api/auth/student-login', {
    payload: { classCode: cls.classCode, studentCode: s.studentCode },
  });
  return sessionCookie(res)!;
}

const assign = (payload: object, cookie = teacher) =>
  send(app, 'POST', '/api/worksheets', { cookie, payload: { classId: cls.id, ...payload } });

const skillWorksheet = async (extra: object = {}) => {
  const res = await assign({
    mode: 'interactive',
    source: 'skill',
    skillIds: [skillIds['add-within-5']],
    count: 4,
    ...extra,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<CreateWorksheetsResponse>();
};

/** The right answer to an item, read from the stored snapshot. */
async function rightAnswer(itemId: string) {
  const item = await db.worksheetItem.findUniqueOrThrow({ where: { id: itemId } });
  return formatAnswer((item.problemJson as { answer: AnswerSpec }).answer);
}

const view = async (cookie: string, id: string) =>
  (await send(app, 'GET', `/api/me/worksheets/${id}`, { cookie })).json<StudentWorksheetResponse>()
    .worksheet;

const submit = (cookie: string, wsId: string, itemId: string, response: string) =>
  send(app, 'POST', `/api/me/worksheets/${wsId}/items/${itemId}/answer`, {
    cookie,
    payload: { response, timeMs: 3500 },
  });

/** Answers every item: right unless `wrong(position)` says otherwise. */
async function answerAll(
  cookie: string,
  wsId: string,
  wrong: (position: number) => boolean = () => false,
) {
  for (const item of (await view(cookie, wsId)).items) {
    if (item.result) continue;
    const answer = wrong(item.position) ? '99' : await rightAnswer(item.id);
    expect((await submit(cookie, wsId, item.id, answer)).statusCode).toBe(200);
  }
}

describe('creating skill worksheets (T7.3a)', () => {
  it('one worksheet per student, one batch, different problems, unique short codes', async () => {
    const res = await skillWorksheet();
    expect(res.worksheets).toHaveLength(2);
    expect(new Set(res.worksheets.map((w) => w.studentId))).toEqual(new Set([amara.id, ben.id]));
    expect(
      res.worksheets.every((w) => w.itemCount === 4 && /^[2-9A-HJKMNP-Z]{8}$/.test(w.shortCode)),
    ).toBe(true);
    const rows = await db.worksheet.findMany({
      include: { items: { orderBy: { position: 'asc' } } },
    });
    expect(new Set(rows.map((r) => r.batchId))).toEqual(new Set([res.batchId]));
    expect(rows[0]!.seed).not.toBe(rows[1]!.seed);
    expect(JSON.stringify(rows[0]!.items.map((i) => i.problemJson))).not.toBe(
      JSON.stringify(rows[1]!.items.map((i) => i.problemJson)),
    );
    // Auto difficulty for a new student is 1.
    expect(
      rows
        .flatMap((r) => r.items)
        .every((i) => i.difficulty === 1 && i.generatorKey === 'add-within-5'),
    ).toBe(true);
  });

  it('can target some students, with a fixed difficulty and a due date', async () => {
    const dueAt = '2026-12-10T22:00:00.000Z';
    const res = await skillWorksheet({ studentIds: [ben.id], difficulty: 3, dueAt });
    expect(res.worksheets.map((w) => w.studentId)).toEqual([ben.id]);
    const ws = await db.worksheet.findUniqueOrThrow({
      where: { id: res.worksheets[0]!.id },
      include: { items: true },
    });
    expect(ws.dueAt?.toISOString()).toBe(dueAt);
    expect(ws.items.every((i) => i.difficulty === 3)).toBe(true);
  });

  it('validates the request', async () => {
    const pending = await db.skill.findFirstOrThrow({ where: { status: 'pending' } });
    const res0 = await assign({ mode: 'interactive', source: 'skill', skillIds: [pending.id] });
    expect(res0.json().error.code).toBe('SKILL_NOT_PRACTICABLE');
    expect((await assign({ mode: 'interactive', source: 'skill' })).statusCode).toBe(400);
    const stranger = (
      await db.student.create({ data: { firstName: 'Zed', lastInitial: 'Q', gradeLevel: 0 } })
    ).id;
    const res = await assign({
      mode: 'interactive',
      source: 'skill',
      skillIds: [skillIds['add-within-5']],
      studentIds: [stranger],
    });
    expect(res.json().error.code).toBe('STUDENT_NOT_IN_CLASS');
  });

  it('only the class’s teachers can assign', async () => {
    const other = await registerAndSignIn(app);
    const res = await assign(
      { mode: 'interactive', source: 'skill', skillIds: [skillIds['add-within-5']] },
      other,
    );
    expect(res.statusCode).toBe(403);
    const parent = await registerAndSignIn(app, { role: 'parent' });
    expect(
      (
        await assign(
          { mode: 'interactive', source: 'skill', skillIds: [skillIds['add-within-5']] },
          parent,
        )
      ).statusCode,
    ).toBe(403);
  });

  it('students who join later don’t get existing assignments', async () => {
    await skillWorksheet();
    const late = (
      await send(app, 'POST', `/api/classes/${cls.id}/students`, {
        cookie: teacher,
        payload: { firstName: 'Cleo', lastInitial: 'D' },
      })
    ).json<{ student: RosterStudent }>().student;
    const list = await send(app, 'GET', '/api/me/worksheets', {
      cookie: await studentCookie(late),
    });
    expect(list.json<StudentWorksheetsResponse>().worksheets).toEqual([]);
  });

  it('adaptive worksheets are built from each student’s state', async () => {
    const res = await assign({ mode: 'paper', source: 'adaptive', count: 10 });
    expect(res.statusCode, res.body).toBe(201);
    const items = await db.worksheetItem.findMany({ include: { skill: true } });
    expect(items).toHaveLength(20);
    // A new Kindergartner starts with the skills that have no prerequisites.
    expect(items.every((i) => i.skill.status === 'active' && !i.isReview)).toBe(true);
  });
});

describe('the student side (T7.4–T7.7)', () => {
  it('lists assigned worksheets and shows one without answers anywhere', async () => {
    const { worksheets } = await skillWorksheet();
    const cookie = await studentCookie(amara);
    const list = (
      await send(app, 'GET', '/api/me/worksheets', { cookie })
    ).json<StudentWorksheetsResponse>();
    expect(list.worksheets).toEqual([
      expect.objectContaining({
        status: 'assigned',
        total: 4,
        answered: 0,
        skills: ['Add within 5'],
      }),
    ]);
    const id = worksheets.find((w) => w.studentId === amara.id)!.id;
    const res = await send(app, 'GET', `/api/me/worksheets/${id}`, { cookie });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toMatch(/"answer"/);
    expect(res.body).not.toMatch(/"explanation"/);
    expect(res.body).not.toMatch(/"correctAnswer"/);
    expect(res.json<StudentWorksheetResponse>().worksheet.items[0]).toMatchObject({
      position: 1,
      input: { type: 'integer' },
      result: null,
    });
    // Not someone else's.
    const benId = worksheets.find((w) => w.studentId === ben.id)!.id;
    expect((await send(app, 'GET', `/api/me/worksheets/${benId}`, { cookie })).statusCode).toBe(
      404,
    );
  });

  it('answers: right, wrong, unreadable, and a resubmit is 409', async () => {
    const { worksheets } = await skillWorksheet();
    const cookie = await studentCookie(amara);
    const id = worksheets.find((w) => w.studentId === amara.id)!.id;
    const [first, second] = (await view(cookie, id)).items;

    const unreadable = await submit(cookie, id, first!.id, 'banana');
    expect(unreadable.json<SubmitAnswerResponse>()).toEqual({
      result: 'invalid',
      message: 'Type a whole number.',
    });

    const right = await submit(cookie, id, first!.id, await rightAnswer(first!.id));
    expect(right.json<SubmitAnswerResponse>()).toMatchObject({
      result: 'recorded',
      isCorrect: true,
      remaining: 3,
    });
    expect((await db.worksheet.findUniqueOrThrow({ where: { id } })).status).toBe('in_progress');

    const wrong = await submit(cookie, id, second!.id, '99');
    expect(wrong.json<SubmitAnswerResponse>()).toMatchObject({
      isCorrect: false,
      correctAnswer: await rightAnswer(second!.id),
      remaining: 2,
    });

    const again = await submit(cookie, id, first!.id, '1');
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('ALREADY_ANSWERED');

    expect((await view(cookie, id)).items.slice(0, 2).map((i) => i.result)).toEqual([
      { response: await rightAnswer(first!.id), isCorrect: true },
      { response: '99', isCorrect: false },
    ]);
  });

  it('completing: needs every answer; returns the summary; idempotent', async () => {
    const { worksheets } = await skillWorksheet({ count: 8 });
    const cookie = await studentCookie(amara);
    const id = worksheets.find((w) => w.studentId === amara.id)!.id;
    const early = await send(app, 'POST', `/api/me/worksheets/${id}/complete`, { cookie });
    expect(early.json().error.code).toBe('WORKSHEET_INCOMPLETE');

    await answerAll(cookie, id, (p) => p === 3 || p === 5);
    const done = await send(app, 'POST', `/api/me/worksheets/${id}/complete`, { cookie });
    expect(done.statusCode, done.body).toBe(200);
    expect(done.json<WorksheetCompletionSummary>()).toEqual({
      worksheetId: id,
      correct: 6,
      total: 8,
      skills: [{ skillId: skillIds['add-within-5'], name: 'Add within 5', correct: 6, total: 8 }],
      newlyMastered: [],
    });
    expect(
      (await send(app, 'POST', `/api/me/worksheets/${id}/complete`, { cookie })).json(),
    ).toMatchObject({ correct: 6 });
    expect((await db.worksheet.findUniqueOrThrow({ where: { id } })).completedAt).not.toBeNull();
    // Finished worksheets leave the list.
    expect(
      (await send(app, 'GET', '/api/me/worksheets', { cookie })).json<StudentWorksheetsResponse>()
        .worksheets,
    ).toEqual([]);
  });

  it('reports skills mastered during the worksheet', async () => {
    const { worksheets } = await skillWorksheet({ count: 8, studentIds: [amara.id] });
    const cookie = await studentCookie(amara);
    await answerAll(cookie, worksheets[0]!.id);
    const done = await send(app, 'POST', `/api/me/worksheets/${worksheets[0]!.id}/complete`, {
      cookie,
    });
    expect(done.json<WorksheetCompletionSummary>().newlyMastered).toEqual([
      { skillId: skillIds['add-within-5'], name: 'Add within 5' },
    ]);
  });
});

describe('teacher views and cancelling (T7.7, T7.10, T7.11)', () => {
  it('the class list shows each student’s progress', async () => {
    const { worksheets, batchId } = await skillWorksheet();
    const cookie = await studentCookie(amara);
    const id = worksheets.find((w) => w.studentId === amara.id)!.id;
    const item = (await view(cookie, id)).items[0]!;
    await submit(cookie, id, item.id, await rightAnswer(item.id));

    const res = await send(app, 'GET', `/api/classes/${cls.id}/worksheets`, { cookie: teacher });
    const { assignments } = res.json<ClassAssignmentsResponse>();
    expect(assignments).toHaveLength(1);
    expect(assignments[0]).toMatchObject({
      batchId,
      mode: 'interactive',
      source: 'skill',
      itemCount: 4,
      skills: ['Add within 5'],
    });
    expect(
      assignments[0]!.worksheets.map((w) => [w.student.firstName, w.status, w.answered, w.correct]),
    ).toEqual([
      ['Amara', 'in_progress', 1, 1],
      ['Ben', 'assigned', 0, 0],
    ]);
    const other = await registerAndSignIn(app);
    expect(
      (await send(app, 'GET', `/api/classes/${cls.id}/worksheets`, { cookie: other })).statusCode,
    ).toBe(403);
  });

  it('review shows problems, answers, responses and times; other teachers get 403', async () => {
    const { worksheets } = await skillWorksheet();
    const cookie = await studentCookie(amara);
    const id = worksheets.find((w) => w.studentId === amara.id)!.id;
    await answerAll(cookie, id, (p) => p === 2);
    await send(app, 'POST', `/api/me/worksheets/${id}/complete`, { cookie });

    const res = await send(app, 'GET', `/api/worksheets/${id}`, { cookie: teacher });
    expect(res.statusCode, res.body).toBe(200);
    const ws = res.json<WorksheetReviewResponse>().worksheet;
    expect(ws).toMatchObject({
      status: 'completed',
      correct: 3,
      total: 4,
      student: { firstName: 'Amara' },
    });
    expect(ws.items[1]).toMatchObject({
      attempt: { response: '99', isCorrect: false, timeMs: 3500, source: 'interactive' },
    });
    expect(ws.items[1]!.correctAnswer).toBe(await rightAnswer(ws.items[1]!.id));

    const other = await registerAndSignIn(app);
    expect((await send(app, 'GET', `/api/worksheets/${id}`, { cookie: other })).statusCode).toBe(
      403,
    );
  });

  it('cancelling one worksheet or a whole assignment; answers are kept', async () => {
    const { worksheets, batchId } = await skillWorksheet();
    const amaraCookie = await studentCookie(amara);
    const id = worksheets.find((w) => w.studentId === amara.id)!.id;
    const item = (await view(amaraCookie, id)).items[0]!;
    await submit(amaraCookie, id, item.id, await rightAnswer(item.id));

    expect(
      (await send(app, 'POST', `/api/worksheets/${id}/cancel`, { cookie: teacher })).statusCode,
    ).toBe(200);
    expect(
      (
        await send(app, 'GET', '/api/me/worksheets', { cookie: amaraCookie })
      ).json<StudentWorksheetsResponse>().worksheets,
    ).toEqual([]);
    expect(
      (await send(app, 'GET', `/api/me/worksheets/${id}`, { cookie: amaraCookie })).statusCode,
    ).toBe(404);
    expect(await db.attempt.count()).toBe(1);
    expect(
      (await db.studentSkillState.findFirstOrThrow({ where: { studentId: amara.id } })).attempts,
    ).toBe(1);

    const res = await send(app, 'POST', `/api/classes/${cls.id}/assignments/${batchId}/cancel`, {
      cookie: teacher,
    });
    expect(res.json()).toEqual({ cancelled: 1 }); // Ben's
    expect(
      (
        await send(app, 'GET', `/api/classes/${cls.id}/worksheets`, { cookie: teacher })
      ).json<ClassAssignmentsResponse>().assignments,
    ).toEqual([]);
  });
});

describe('practice and placement (T7.3b, T6.8)', () => {
  const practice = (cookie: string) => send(app, 'POST', '/api/me/practice', { cookie });

  it('placement first, then resume, then adaptive practice', async () => {
    const cookie = await studentCookie(amara);
    const first = await practice(cookie);
    expect(first.statusCode, first.body).toBe(201);
    const placement = first.json<PracticeResponse>();
    expect(placement).toMatchObject({ kind: 'placement', created: true });
    expect(placement.worksheet.items).toHaveLength(15); // 5 Kindergarten skills × 3
    expect(JSON.stringify(placement)).not.toMatch(/"answer"/);

    const resumed = await practice(cookie);
    expect(resumed.statusCode).toBe(200);
    expect(resumed.json<PracticeResponse>()).toMatchObject({
      kind: 'placement',
      created: false,
      worksheet: { id: placement.worksheet.id },
    });

    // Right on everything: placement marks the skills it tested as mastered.
    await answerAll(cookie, placement.worksheet.id);
    const summary = (
      await send(app, 'POST', `/api/me/worksheets/${placement.worksheet.id}/complete`, { cookie })
    ).json<WorksheetCompletionSummary>();
    expect(summary.newlyMastered.map((m) => m.name)).toHaveLength(5);
    expect(
      await db.studentSkillState.count({ where: { studentId: amara.id, status: 'mastered' } }),
    ).toBe(5);
    // No lessons or flags during placement.
    expect(await db.flag.count()).toBe(0);

    const next = await practice(cookie);
    expect(next.json<PracticeResponse>()).toMatchObject({ kind: 'practice', created: true });
    const again = await practice(cookie);
    expect(again.json<PracticeResponse>()).toMatchObject({
      kind: 'practice',
      created: false,
      worksheet: { id: next.json<PracticeResponse>().worksheet.id },
    });
  });

  it('a wrong answer on a skill leaves it and the skills after it unmastered', async () => {
    const cookie = await studentCookie(amara);
    const placement = (await practice(cookie)).json<PracticeResponse>();
    const items = await db.worksheetItem.findMany({
      where: { worksheetId: placement.worksheet.id },
      include: { skill: true },
    });
    const add5 = new Set(
      items.filter((i) => i.skill.slug === 'add-within-5').map((i) => i.position),
    );
    await answerAll(cookie, placement.worksheet.id, (p) => add5.has(p));
    await send(app, 'POST', `/api/me/worksheets/${placement.worksheet.id}/complete`, { cookie });
    const mastered = await db.studentSkillState.findMany({
      where: { studentId: amara.id, status: 'mastered' },
      include: { skill: true },
    });
    const slugs = mastered.map((m) => m.skill.slug).sort();
    expect(slugs).not.toContain('add-within-5');
    expect(slugs).not.toContain('add-within-10'); // depends on add-within-5
    expect(slugs).toContain('count-objects-to-10');
  });

  it('a student never gets placement twice automatically; a teacher can re-run it', async () => {
    const cookie = await studentCookie(amara);
    const placement = (await practice(cookie)).json<PracticeResponse>();
    await answerAll(cookie, placement.worksheet.id);
    await send(app, 'POST', `/api/me/worksheets/${placement.worksheet.id}/complete`, { cookie });
    expect((await practice(cookie)).json<PracticeResponse>().kind).toBe('practice');

    const rerun = await send(app, 'POST', `/api/classes/${cls.id}/students/${amara.id}/placement`, {
      cookie: teacher,
    });
    expect(rerun.statusCode, rerun.body).toBe(201);
    const list = (
      await send(app, 'GET', '/api/me/worksheets', { cookie })
    ).json<StudentWorksheetsResponse>();
    expect(list.worksheets.map((w) => w.source)).toEqual(['placement']);
  });
});
