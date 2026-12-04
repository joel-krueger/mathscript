import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadCatalog } from '@mathscript/curriculum';
import { syncCatalog } from '../../src/catalog/sync.js';
import { issueDeletionCode } from '../../src/auth/verification.js';
import { testDb } from '../helpers/db.js';
import { buildTestApp, cookieFor, send } from '../helpers/app.js';
import {
  createClass,
  createItem,
  createStudent,
  createUser,
  createWorksheet,
  enroll,
} from '../helpers/factories.js';

// T12.2: every route, as every role, against an expected permission table. A new route without an
// entry here fails the "covers every route" test, so permissions are decided when a route is added.
//
// Outcomes: 'ok' = got past authorization (2xx, or a 400/409 from the handler itself);
// 401 / 403 / 404 = refused with that status (404 where "not yours" deliberately looks like "missing").

const ROLES = [
  'anon',
  'student',
  'teacher',
  'otherTeacher',
  'parent',
  'otherParent',
  'admin',
] as const;
type Role = (typeof ROLES)[number];
type Outcome = 'ok' | 401 | 403 | 404;
type Row = Record<Role, Outcome>;

/** Builds a row: everyone is refused (anon 401, others 403) except the roles listed as 'ok'. */
function only(...allowed: Role[]): Row {
  const row = Object.fromEntries(ROLES.map((r) => [r, r === 'anon' ? 401 : 403])) as Row;
  for (const r of allowed) row[r] = 'ok';
  return row;
}
const PUBLIC: Row = Object.fromEntries(ROLES.map((r) => [r, 'ok'])) as Row;
const SIGNED_IN = only('student', 'teacher', 'otherTeacher', 'parent', 'otherParent', 'admin');
const STUDENT = only('student');
const TEACHERS = only('teacher', 'otherTeacher');
const PARENTS = only('parent', 'otherParent');
const ADMIN = only('admin');
/** A teacher of class C, or an admin. */
const CLASS_MANAGER = only('teacher', 'admin');
/** Anyone who may see student S: S, S's teacher, S's parent, an admin. */
const STUDENT_ACCESS = only('student', 'teacher', 'parent', 'admin');
/** Adults who may see student S. */
const ADULT_ACCESS = only('teacher', 'parent', 'admin');
const LINKED_PARENT = only('parent');
const OWN_ACCOUNT = only('teacher', 'otherTeacher', 'parent', 'otherParent');

const EXPECTED: Record<string, Row> = {
  'GET /health': PUBLIC,
  'GET /api/health': PUBLIC,
  'POST /api/auth/register': PUBLIC,
  'POST /api/auth/login': PUBLIC,
  'POST /api/auth/logout': PUBLIC,
  'GET /api/auth/me': PUBLIC,
  'POST /api/auth/student-login': PUBLIC,
  'POST /api/auth/password-reset': PUBLIC,
  'POST /api/auth/password-reset/confirm': PUBLIC,
  'POST /api/students/:studentId/deletion-code': LINKED_PARENT,
  'POST /api/students/:studentId/delete': LINKED_PARENT,
  'POST /api/me/deletion-code': OWN_ACCOUNT,
  'POST /api/me/delete': OWN_ACCOUNT,
  'GET /api/admin/users': ADMIN,
  'POST /api/admin/deletions': ADMIN,
  'POST /api/admin/deletions/:requestId/confirm': ADMIN,
  'GET /api/classes': TEACHERS,
  'POST /api/classes': TEACHERS,
  'GET /api/classes/:classId': CLASS_MANAGER,
  'PATCH /api/classes/:classId': CLASS_MANAGER,
  'POST /api/classes/:classId/archive': CLASS_MANAGER,
  'POST /api/classes/:classId/regenerate-code': CLASS_MANAGER,
  'GET /api/classes/:classId/students': CLASS_MANAGER,
  'POST /api/classes/:classId/students': CLASS_MANAGER,
  'POST /api/classes/:classId/students/bulk': CLASS_MANAGER,
  'PATCH /api/classes/:classId/students/:studentId': CLASS_MANAGER,
  'POST /api/classes/:classId/students/:studentId/regenerate-code': CLASS_MANAGER,
  'DELETE /api/classes/:classId/students/:studentId': CLASS_MANAGER,
  'POST /api/classes/:classId/students/:studentId/parent-invites': CLASS_MANAGER,
  'POST /api/classes/:classId/students/:studentId/move': CLASS_MANAGER,
  'POST /api/classes/:classId/students/:studentId/transfer-codes': CLASS_MANAGER,
  'POST /api/classes/:classId/transfers/redeem': CLASS_MANAGER,
  'POST /api/classes/:classId/new-year': CLASS_MANAGER,
  'GET /api/parent/children': PARENTS,
  'POST /api/parent/invites/redeem': PARENTS,
  'GET /api/skills': SIGNED_IN,
  'GET /api/skills/:id': SIGNED_IN,
  'GET /api/skills/:id/lesson': SIGNED_IN,
  'GET /api/me/worksheets': STUDENT,
  'GET /api/me/worksheets/:worksheetId': STUDENT,
  'POST /api/me/worksheets/:worksheetId/items/:itemId/answer': STUDENT,
  'POST /api/me/worksheets/:worksheetId/complete': STUDENT,
  'POST /api/me/practice': STUDENT,
  'POST /api/worksheets': CLASS_MANAGER,
  'GET /api/classes/:classId/worksheets': CLASS_MANAGER,
  'GET /api/worksheets/:worksheetId': ADULT_ACCESS,
  'POST /api/worksheets/:worksheetId/cancel': CLASS_MANAGER,
  'POST /api/classes/:classId/assignments/:batchId/cancel': CLASS_MANAGER,
  'POST /api/classes/:classId/students/:studentId/placement': CLASS_MANAGER,
  'GET /api/worksheets/batches/:batchId': CLASS_MANAGER,
  'POST /api/students/:studentId/worksheets': LINKED_PARENT,
  'GET /api/students/:studentId/worksheets': LINKED_PARENT,
  // Unknown and not-yours look the same, so codes can't be probed.
  'GET /api/worksheets/by-code/:code': { ...ADULT_ACCESS, otherTeacher: 404, otherParent: 404 },
  'POST /api/worksheets/:worksheetId/results': ADULT_ACCESS,
  'GET /api/flags': TEACHERS,
  'GET /api/classes/:classId/flags': CLASS_MANAGER,
  'POST /api/flags/:id/acknowledge': CLASS_MANAGER,
  'POST /api/flags/:id/resolve': CLASS_MANAGER,
  'GET /api/students/:studentId/progress': STUDENT_ACCESS,
  'GET /api/students/:studentId/activity': STUDENT_ACCESS,
  'GET /api/classes/:classId/overview': CLASS_MANAGER,
  'GET /api/classes/:classId/dashboard': CLASS_MANAGER,
  'POST /api/client-errors': PUBLIC,
  // Throws on purpose: the admin's 500 counts as getting through.
  'POST /api/admin/debug/error': ADMIN,
};
/** Routes whose allowed outcome is a deliberate 500. */
const DELIBERATE_500 = new Set(['POST /api/admin/debug/error']);

const db = testDb();
const routes: string[] = [];
let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp({
    onRoute: (r) => {
      for (const m of [r.method].flat())
        if (m !== 'HEAD' && m !== 'OPTIONS') routes.push(`${m} ${r.url}`);
    },
  });
  await app.ready();
});
afterAll(async () => {
  await app.close();
});

/**
 * Two classes with different teachers and parents. Student S is in teacher T's class C, linked to
 * parent P, and has a worksheet W (item I), a parent-made paper worksheet PW, and a flag F.
 */
async function fixture() {
  await db.$executeRawUnsafe(
    'TRUNCATE TABLE users, students, classes, sessions, deletion_log RESTART IDENTITY CASCADE',
  );
  const skill = await db.skill.findUniqueOrThrow({ where: { slug: 'add-within-10' } });
  const [teacher, otherTeacher, parent, otherParent, admin] = await Promise.all([
    createUser({ role: 'teacher' }),
    createUser({ role: 'teacher' }),
    createUser({ role: 'parent' }),
    createUser({ role: 'parent' }),
    createUser({ role: 'admin' }),
  ]);
  const c = await createClass({ gradeLevel: 0 });
  const c2 = await createClass({ gradeLevel: 0 });
  const oc = await createClass({ gradeLevel: 0 });
  await db.classTeacher.createMany({
    data: [
      { classId: c.id, userId: teacher.id },
      { classId: c2.id, userId: teacher.id },
      { classId: oc.id, userId: otherTeacher.id },
    ],
  });
  const s = await createStudent({ gradeLevel: 0 });
  const os = await createStudent({ gradeLevel: 0 });
  await enroll(c.id, s.id, '1234');
  await enroll(oc.id, os.id, '1234');
  await db.parentStudent.createMany({
    data: [
      { parentUserId: parent.id, studentId: s.id },
      { parentUserId: otherParent.id, studentId: os.id },
    ],
  });
  const batchId = '0190a000-0000-7000-8000-000000000001';
  const w = await db.worksheet.create({
    data: {
      studentId: s.id,
      classId: c.id,
      mode: 'interactive',
      source: 'skill',
      seed: 1,
      createdByRole: 'teacher',
      createdByUserId: teacher.id,
      shortCode: '22222222',
      batchId,
      status: 'assigned',
    },
  });
  const item = await createItem(w.id, skill.id);
  const pw = await createWorksheet(s.id, {
    mode: 'paper',
    createdByRole: 'parent',
    createdByUserId: parent.id,
    shortCode: '33333333',
  });
  const paperItem = await createItem(pw.id, skill.id);
  const flag = await db.flag.create({
    data: { studentId: s.id, skillId: skill.id, reason: 'struggle_after_lesson' },
  });
  const request = await issueDeletionCode(db, {
    userId: parent.id,
    purpose: 'delete_student',
    studentId: s.id,
    requestedByUserId: admin.id,
  });

  const cookies: Record<Role, string | undefined> = {
    anon: undefined,
    student: await cookieFor({ studentId: s.id, classId: c.id }),
    teacher: await cookieFor({ userId: teacher.id }),
    otherTeacher: await cookieFor({ userId: otherTeacher.id }),
    parent: await cookieFor({ userId: parent.id }),
    otherParent: await cookieFor({ userId: otherParent.id }),
    admin: await cookieFor({ userId: admin.id }),
  };
  return {
    skill,
    c,
    c2,
    s,
    os,
    w,
    item,
    pw,
    paperItem,
    flag,
    batchId,
    request,
    otherParent,
    cookies,
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

function request(route: string, f: Fixture): { method: string; url: string; payload: unknown } {
  const [method, path] = route.split(' ') as [string, string];
  const worksheetId = route.includes('/results') ? f.pw.id : f.w.id;
  const url = path
    .replace(':classId', f.c.id)
    .replace(':studentId', f.s.id)
    .replace(':worksheetId', worksheetId)
    .replace(':itemId', f.item.id)
    .replace(':batchId', f.batchId)
    .replace(':code', f.pw.shortCode)
    .replace(':requestId', f.request.id)
    .replace(':id', path.startsWith('/api/flags') ? f.flag.id : f.skill.id);
  const bodies: Record<string, unknown> = {
    'POST /api/worksheets': {
      classId: f.c.id,
      studentIds: [f.s.id],
      mode: 'interactive',
      source: 'skill',
      skillIds: [f.skill.id],
      count: 5,
    },
    'POST /api/worksheets/:worksheetId/results': {
      marks: [{ itemId: f.paperItem.id, isCorrect: true }],
    },
    'POST /api/classes/:classId/students/:studentId/move': { toClassId: f.c2.id },
    'POST /api/admin/deletions': { target: 'account', userId: f.otherParent.id },
    'POST /api/students/:studentId/delete': { code: '000000' },
    'POST /api/me/delete': { code: '000000' },
    'POST /api/admin/deletions/:requestId/confirm': { code: '000000' },
    'POST /api/me/worksheets/:worksheetId/items/:itemId/answer': { response: '7', timeMs: 900 },
    'POST /api/client-errors': { message: 'test', path: '/' },
  };
  return {
    method,
    url: method === 'GET' && path === '/api/admin/users' ? `${url}?email=x@example.test` : url,
    payload: method === 'GET' ? undefined : (bodies[route] ?? {}),
  };
}

function outcome(status: number): Outcome {
  return status === 401 || status === 403 || status === 404 ? status : 'ok';
}

describe('route × role permissions (T12.2)', () => {
  it('the table covers every registered route', () => {
    expect([...new Set(routes)].sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it.each(Object.keys(EXPECTED))('%s', async (route) => {
    await syncCatalog(db, loadCatalog());
    const actual = {} as Row;
    const bodies: Record<string, string> = {};
    for (const role of ROLES) {
      // A fresh fixture per role, so one role's changes can't affect the next.
      const f = await fixture();
      const req = request(route, f);
      const res = await send(app, req.method as 'GET', req.url, {
        cookie: f.cookies[role],
        payload: req.payload,
      });
      actual[role] = outcome(res.statusCode);
      if (res.statusCode >= 500 && !DELIBERATE_500.has(route)) bodies[role] = res.body;
    }
    expect(bodies).toEqual({});
    expect(actual).toEqual(EXPECTED[route]);
  });
});

describe('CSRF (T12.2)', () => {
  it('every state-changing route refuses a missing or foreign Origin', async () => {
    await syncCatalog(db, loadCatalog());
    const f = await fixture();
    const unsafe = Object.keys(EXPECTED).filter((r) => !r.startsWith('GET '));
    expect(unsafe.length).toBeGreaterThan(30);
    for (const route of unsafe) {
      const req = request(route, f);
      for (const origin of [null, 'https://evil.example']) {
        const res = await send(app, req.method as 'POST', req.url, {
          cookie: f.cookies.admin,
          payload: req.payload,
          origin,
        });
        expect(res.json().error?.code, `${route} origin=${origin}`).toBe('CSRF_ORIGIN_MISMATCH');
      }
    }
  });
});

describe('answers never reach students (T12.2)', () => {
  it('worksheet views for students have no answers or explanations until they answer', async () => {
    await syncCatalog(db, loadCatalog());
    const f = await fixture();
    for (const url of ['/api/me/worksheets', `/api/me/worksheets/${f.w.id}`]) {
      const res = await send(app, 'GET', url, { cookie: f.cookies.student });
      expect(res.statusCode).toBe(200);
      expect(res.body).not.toMatch(/correctAnswer|explanation|"answer"\s*:\s*\{[^}]*"value"/);
      expect(res.body).not.toContain('"value":7');
    }
  });
});

describe('security headers (T12.2)', () => {
  it('sets CSP, frame, sniffing and referrer headers', async () => {
    const res = await send(app, 'GET', '/api/health');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['strict-transport-security']).toContain('max-age=');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('student PII (T12.2)', () => {
  it('stores only a first name and last initial: a full last name is never saved', async () => {
    const teacher = await createUser({ role: 'teacher' });
    const cookie = await cookieFor({ userId: teacher.id });
    const cls = await send(app, 'POST', '/api/classes', {
      cookie,
      payload: { name: 'Room K', gradeLevel: 0, timezone: 'America/Chicago' },
    });
    const classId = cls.json<{ class: { id: string } }>().class.id;
    await send(app, 'POST', `/api/classes/${classId}/students/bulk`, {
      cookie,
      payload: { names: 'Amara Okafor\nBen Zyskowski' },
    });
    await send(app, 'POST', `/api/classes/${classId}/students`, {
      cookie,
      payload: { firstName: 'Chen', lastInitial: 'Wolfenden' },
    });
    expect(await db.student.count()).toBeGreaterThanOrEqual(2);

    const columns = await db.$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND data_type IN ('text', 'character varying', 'jsonb')`;
    for (const { table_name, column_name } of columns) {
      const [row] = await db.$queryRawUnsafe<{ n: bigint }[]>(
        `SELECT count(*) AS n FROM "${table_name}" WHERE "${column_name}"::text ~* '(okafor|zyskowski|wolfenden)'`,
      );
      expect(row!.n, `${table_name}.${column_name}`).toBe(0n);
    }
    const lastInitials = (await db.student.findMany()).map((s) => s.lastInitial);
    for (const initial of lastInitials) expect(initial).toMatch(/^.?$/);
  });
});
