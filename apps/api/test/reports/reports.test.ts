import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadCatalog } from '@mathscript/curriculum';
import type {
  ClassDashboardResponse,
  ClassOverviewResponse,
  ClassSummary,
  CreateWorksheetsResponse,
  RosterStudent,
  StudentActivityResponse,
  StudentProgressResponse,
  WorksheetReviewResponse,
} from '@mathscript/shared';
import { syncCatalog } from '../../src/catalog/sync.js';
import { weekStarts } from '../../src/routes/reports.js';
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

/** Assigns `count` problems of one skill to a student and answers `right` of them correctly. */
async function practice(s: RosterStudent, slug: string, count: number, right: number) {
  const created = await send(app, 'POST', '/api/worksheets', {
    cookie: teacher,
    payload: {
      classId: cls.id,
      studentIds: [s.id],
      mode: 'interactive',
      source: 'skill',
      skillIds: [skillIds[slug]],
      count,
    },
  });
  expect(created.statusCode, created.body).toBe(201);
  const wsId = created.json<CreateWorksheetsResponse>().worksheets[0]!.id;
  const review = (
    await send(app, 'GET', `/api/worksheets/${wsId}`, { cookie: teacher })
  ).json<WorksheetReviewResponse>();
  const cookie = await studentCookie(s);
  for (const [i, item] of review.worksheet.items.entries()) {
    const response = i < right ? item.correctAnswer : '99';
    const res = await send(app, 'POST', `/api/me/worksheets/${wsId}/items/${item.id}/answer`, {
      cookie,
      payload: { response, timeMs: 1000 },
    });
    expect(res.statusCode, res.body).toBe(200);
  }
  await send(app, 'POST', `/api/me/worksheets/${wsId}/complete`, { cookie });
  return wsId;
}

async function linkParent(s: RosterStudent) {
  const parent = await registerAndSignIn(app, { role: 'parent' });
  const invite = await send(app, 'POST', `/api/classes/${cls.id}/students/${s.id}/parent-invites`, {
    cookie: teacher,
  });
  await send(app, 'POST', '/api/parent/invites/redeem', {
    cookie: parent,
    payload: { code: invite.json<{ code: string }>().code },
  });
  return parent;
}

const progress = (cookie: string, studentId = amara.id, qs = '') =>
  send(app, 'GET', `/api/students/${studentId}/progress${qs}`, { cookie });

describe('student progress (T11.1)', () => {
  it('teacher, parent and the student all see the same report', async () => {
    await practice(amara, 'add-within-5', 4, 3);
    const parent = await linkParent(amara);
    const student = await studentCookie(amara);
    const bodies = [];
    for (const cookie of [teacher, parent, student]) {
      const res = await progress(cookie);
      expect(res.statusCode, res.body).toBe(200);
      bodies.push(res.json<StudentProgressResponse>());
    }
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual(bodies[0]);

    const report = bodies[0]!;
    expect(report.student).toEqual({
      id: amara.id,
      firstName: 'Amara',
      lastInitial: 'O',
      gradeLevel: 0,
    });
    const skills = report.domains.flatMap((d) => d.skills);
    const add = skills.find((s) => s.slug === 'add-within-5')!;
    expect(add).toMatchObject({ status: 'learning', attempts: 4, correct: 3, accuracy: 0.75 });
    expect(add.lastPracticedAt).not.toBeNull();
    // Every Kindergarten skill is listed, pending ones as unavailable.
    expect(skills).toHaveLength(18);
    expect(skills.filter((s) => !s.available)).toHaveLength(13);
    expect(report.summary).toMatchObject({
      learning: 1,
      notStarted: 17,
      attempts: 4,
      correct: 3,
      accuracy: 0.75,
    });
    expect(report.domains.map((d) => d.name)).toContain('Operations and Algebraic Thinking');
  });

  it('an open flag shows as flagged; a grade filter lists that grade only', async () => {
    await practice(amara, 'add-within-5', 2, 0);
    await db.flag.create({
      data: { studentId: amara.id, skillId: skillIds['add-within-5']!, reason: 'Struggling' },
    });
    const report = (await progress(teacher)).json<StudentProgressResponse>();
    expect(report.summary.flagged).toBe(1);
    expect(
      report.domains.flatMap((d) => d.skills).find((s) => s.slug === 'add-within-5')?.status,
    ).toBe('flagged');
    const grade1 = (await progress(teacher, amara.id, '?grade=1')).json<StudentProgressResponse>();
    expect(grade1.grade).toBe(1);
    expect(grade1.domains.flatMap((d) => d.skills).every((s) => s.grade === 1)).toBe(true);
    expect((await progress(teacher, amara.id, '?grade=12')).statusCode).toBe(400);
  });

  it('others are kept out', async () => {
    const stranger = await registerAndSignIn(app);
    const otherParent = await linkParent(ben);
    expect((await progress(stranger)).statusCode).toBe(403);
    expect((await progress(otherParent)).statusCode).toBe(403);
    expect((await progress(await studentCookie(ben))).statusCode).toBe(403);
    expect((await send(app, 'GET', `/api/students/${amara.id}/progress`)).statusCode).toBe(401);
  });
});

describe('student activity (T11.2)', () => {
  it('pages through completed worksheets and totals this week', async () => {
    const first = await practice(amara, 'add-within-5', 2, 2);
    const second = await practice(amara, 'subtract-within-5', 3, 1);
    const third = await practice(amara, 'add-within-5', 1, 0);
    const page1 = (
      await send(app, 'GET', `/api/students/${amara.id}/activity?limit=2&weeks=4`, {
        cookie: teacher,
      })
    ).json<StudentActivityResponse>();
    expect(page1.worksheets.map((w) => w.id)).toEqual([third, second]);
    expect(page1.worksheets[1]).toMatchObject({
      correct: 1,
      total: 3,
      mode: 'interactive',
      assignedBy: 'teacher',
    });
    expect(page1.nextCursor).toBe(second);
    expect(page1.timeZone).toBe('America/Chicago');
    expect(page1.weeks).toHaveLength(4);
    expect(page1.weeks.at(-1)).toMatchObject({ problems: 6, correct: 3 });
    expect(page1.weeks.slice(0, 3).every((w) => w.problems === 0)).toBe(true);

    const page2 = (
      await send(app, 'GET', `/api/students/${amara.id}/activity?limit=2&cursor=${second}`, {
        cookie: teacher,
      })
    ).json<StudentActivityResponse>();
    expect(page2.worksheets.map((w) => w.id)).toEqual([first]);
    expect(page2.nextCursor).toBeNull();
  });

  it('weeks start on Monday in the class time zone', () => {
    // 2026-11-30 03:00 UTC is Monday in UTC but still Sunday evening in Chicago.
    expect(weekStarts(new Date('2026-12-01T03:00:00Z'), 'America/Chicago', 2)).toEqual([
      '2026-11-23',
      '2026-11-30',
    ]);
    expect(weekStarts(new Date('2026-11-30T03:00:00Z'), 'America/Chicago', 1)).toEqual([
      '2026-11-23',
    ]);
    expect(weekStarts(new Date('2026-11-30T03:00:00Z'), 'UTC', 1)).toEqual(['2026-11-30']);
  });
});

describe('class overview (T11.3)', () => {
  it('a students × skills matrix with grade and domain filters', async () => {
    await practice(amara, 'add-within-5', 2, 2);
    await db.flag.create({
      data: { studentId: amara.id, skillId: skillIds['add-within-5']!, reason: 'Struggling' },
    });
    await practice(ben, 'count-objects-to-10', 1, 1);
    const res = await send(app, 'GET', `/api/classes/${cls.id}/overview`, { cookie: teacher });
    expect(res.statusCode, res.body).toBe(200);
    const o = res.json<ClassOverviewResponse>();
    expect(o.grade).toBe(0);
    expect(o.students.map((s) => s.firstName)).toEqual(['Amara', 'Ben']);
    expect(o.skills).toHaveLength(5); // active Kindergarten skills
    const col = (slug: string) => o.skills.findIndex((s) => s.id === skillIds[slug]);
    expect(o.statuses[0]![col('add-within-5')]).toBe('flagged');
    expect(o.statuses[1]![col('count-objects-to-10')]).toBe('learning');
    expect(o.statuses[1]![col('add-within-5')]).toBe('not_started');

    const domain = 'Counting and Cardinality';
    expect(o.domains).toContain(domain);
    const filtered = (
      await send(
        app,
        'GET',
        `/api/classes/${cls.id}/overview?domain=${encodeURIComponent(domain)}`,
        {
          cookie: teacher,
        },
      )
    ).json<ClassOverviewResponse>();
    expect(filtered.skills.every((s) => s.domain === domain)).toBe(true);
    expect(filtered.statuses[0]).toHaveLength(filtered.skills.length);

    const stranger = await registerAndSignIn(app);
    expect(
      (await send(app, 'GET', `/api/classes/${cls.id}/overview`, { cookie: stranger })).statusCode,
    ).toBe(403);
  });

  it('30 students × 100 skills in under 200ms', async () => {
    const standard = await db.standard.findFirstOrThrow();
    const skills = await db.skill.createManyAndReturn({
      data: Array.from({ length: 100 }, (_, i) => ({
        slug: `perf-${i}`,
        name: `Perf skill ${i}`,
        grade: 5,
        sortOrder: i,
        standardId: standard.id,
        status: 'active' as const,
        generatorKey: 'add-within-5', // active skills need one; it isn't used here
      })),
      select: { id: true },
    });
    const bulk = await send(app, 'POST', `/api/classes/${cls.id}/students/bulk`, {
      cookie: teacher,
      payload: { names: Array.from({ length: 28 }, (_, i) => `Student${i} Test`).join('\n') },
    });
    expect(bulk.statusCode, bulk.body).toBe(201);
    const enrolled = await db.enrollment.findMany({ where: { classId: cls.id } });
    expect(enrolled).toHaveLength(30);
    const statuses = ['learning', 'mastered', 'needs_review'] as const;
    await db.studentSkillState.createMany({
      data: enrolled.flatMap((e, i) =>
        skills.map((s, j) => ({
          studentId: e.studentId,
          skillId: s.id,
          status: statuses[(i + j) % 3]!,
          attempts: 5,
          correct: 3,
        })),
      ),
    });
    const url = `/api/classes/${cls.id}/overview?grade=5`;
    await send(app, 'GET', url, { cookie: teacher }); // warm up
    const started = performance.now();
    const res = await send(app, 'GET', url, { cookie: teacher });
    const ms = performance.now() - started;
    const o = res.json<ClassOverviewResponse>();
    expect(o.students).toHaveLength(30);
    expect(o.skills).toHaveLength(100);
    expect(o.statuses.flat().filter((s) => s === 'not_started')).toHaveLength(0);
    expect(ms).toBeLessThan(200);
  });
});

describe('class dashboard (T11.7)', () => {
  it('inactive students, weakest skills, and open flags', async () => {
    await practice(amara, 'add-within-5', 4, 1);
    await practice(ben, 'add-within-5', 3, 1);
    await practice(amara, 'count-objects-to-10', 3, 3);
    await practice(ben, 'count-objects-to-10', 3, 2);
    const [chen] = (
      await send(app, 'POST', `/api/classes/${cls.id}/students/bulk`, {
        cookie: teacher,
        payload: { names: 'Chen Li' },
      })
    ).json<{ students: RosterStudent[] }>().students;
    // Ben last practiced 8 days ago.
    await db.attempt.updateMany({
      where: { studentId: ben.id },
      data: { createdAt: new Date(Date.now() - 8 * 86_400_000) },
    });
    await db.flag.create({
      data: { studentId: amara.id, skillId: skillIds['add-within-5']!, reason: 'Struggling' },
    });

    const res = await send(app, 'GET', `/api/classes/${cls.id}/dashboard`, { cookie: teacher });
    expect(res.statusCode, res.body).toBe(200);
    const d = res.json<ClassDashboardResponse>();
    expect(d.inactive.map((s) => [s.firstName, s.lastPracticedAt === null])).toEqual([
      ['Ben', false],
      ['Chen', true],
    ]);
    expect(d.inactive[1]!.id).toBe(chen!.id);
    expect(d.weakestSkills.map((s) => [s.name, s.students, s.attempts])).toEqual([
      ['Add within 5', 2, 7],
      ['Count objects to 10', 2, 6],
    ]);
    expect(d.weakestSkills[0]!.accuracy).toBeCloseTo(2 / 7);
    expect(d.openFlags).toBe(1);
  });
});
