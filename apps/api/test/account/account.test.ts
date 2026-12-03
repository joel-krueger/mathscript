import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadCatalog } from '@mathscript/curriculum';
import type {
  ClassSummary,
  CreateWorksheetsResponse,
  DeletionCodeResponse,
  RosterStudent,
  WorksheetReviewResponse,
} from '@mathscript/shared';
import { syncCatalog } from '../../src/catalog/sync.js';
import { MemoryEmailSender } from '../../src/email/index.js';
import { hashId } from '../../src/auth/verification.js';
import { testDb } from '../helpers/db.js';
import { buildTestApp, cookieFor, registerAndSignIn, send, sessionCookie } from '../helpers/app.js';
import { createUser } from '../helpers/factories.js';

const db = testDb();
const email = new MemoryEmailSender();
let app: FastifyInstance;

beforeAll(async () => {
  app = await buildTestApp({ email });
});
afterAll(async () => {
  await app.close();
});

const PASSWORD = 'a good long password';

async function register(role: 'teacher' | 'parent', address: string) {
  return registerAndSignIn(app, { role, email: address, password: PASSWORD });
}

const login = (address: string, password: string) =>
  send(app, 'POST', '/api/auth/login', { payload: { email: address, password } });

/** The reset token from the last email to `to`. */
function tokenFrom(to: string): string {
  const text = email.lastTo(to)?.text ?? '';
  const match = /reset-password\?token=([\w%-]+)/.exec(text);
  if (!match) throw new Error(`no reset link in: ${text}`);
  return decodeURIComponent(match[1]!);
}

/** The 6-digit code from the last email to `to`. */
function codeFrom(to: string): string {
  const match = /^\s+(\d{6})$/m.exec(email.lastTo(to)?.text ?? '');
  if (!match) throw new Error('no code in email');
  return match[1]!;
}

describe('password reset (T12.3)', () => {
  it('emails a link; the new password works, the old one and old sessions stop', async () => {
    const session = await register('teacher', 'reset@example.test');
    const res = await send(app, 'POST', '/api/auth/password-reset', {
      payload: { email: 'RESET@example.test' },
    });
    expect(res.statusCode).toBe(204);
    const message = email.lastTo('reset@example.test')!;
    expect(message.subject).toBe('Reset your MathScript password');
    expect(message.text).toContain('http://localhost:5173/reset-password?token=');
    const token = tokenFrom('reset@example.test');

    const confirm = await send(app, 'POST', '/api/auth/password-reset/confirm', {
      payload: { token, password: 'a brand new password' },
    });
    expect(confirm.statusCode, confirm.body).toBe(204);
    expect((await login('reset@example.test', PASSWORD)).statusCode).toBe(401);
    expect((await login('reset@example.test', 'a brand new password')).statusCode).toBe(200);
    // Signed out everywhere.
    const me = await send(app, 'GET', '/api/auth/me', { cookie: session });
    expect(me.json()).toEqual({ auth: null });

    // The link works once.
    const again = await send(app, 'POST', '/api/auth/password-reset/confirm', {
      payload: { token, password: 'yet another password' },
    });
    expect(again.statusCode).toBe(400);
    expect(again.json().error.code).toBe('RESET_LINK_INVALID');
  });

  it('answers the same for unknown emails and sends nothing', async () => {
    const before = email.sent.length;
    const res = await send(app, 'POST', '/api/auth/password-reset', {
      payload: { email: 'nobody@example.test' },
    });
    expect(res.statusCode).toBe(204);
    expect(email.sent.length).toBe(before);
  });

  it('expires after 30 minutes, and a newer link replaces an older one', async () => {
    await register('parent', 'expire@example.test');
    await send(app, 'POST', '/api/auth/password-reset', {
      payload: { email: 'expire@example.test' },
    });
    const first = tokenFrom('expire@example.test');
    await send(app, 'POST', '/api/auth/password-reset', {
      payload: { email: 'expire@example.test' },
    });
    const second = tokenFrom('expire@example.test');

    const old = await send(app, 'POST', '/api/auth/password-reset/confirm', {
      payload: { token: first, password: 'a brand new password' },
    });
    expect(old.statusCode).toBe(400);

    await db.verificationCode.updateMany({
      where: { usedAt: null },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const late = await send(app, 'POST', '/api/auth/password-reset/confirm', {
      payload: { token: second, password: 'a brand new password' },
    });
    expect(late.statusCode).toBe(400);
  });

  it('checks the new password like sign-up does', async () => {
    const res = await send(app, 'POST', '/api/auth/password-reset/confirm', {
      payload: { token: 'x'.repeat(43), password: 'short' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });
});

// ---------------------------------------------------------------------------------------------

let teacher: string;
let cls: ClassSummary;
let amara: RosterStudent;
let ben: RosterStudent;
let parent: string;
const PARENT_EMAIL = 'parent@example.test';

/** Gives Amara data in every student table: worksheets, answers, skill state, a flag, codes. */
async function buildHistory() {
  await syncCatalog(db, loadCatalog());
  const skill = await db.skill.findUniqueOrThrow({ where: { slug: 'add-within-5' } });
  for (const s of [amara, ben]) {
    const created = await send(app, 'POST', '/api/worksheets', {
      cookie: teacher,
      payload: {
        classId: cls.id,
        studentIds: [s.id],
        mode: 'interactive',
        source: 'skill',
        skillIds: [skill.id],
        count: 10,
      },
    });
    const wsId = created.json<CreateWorksheetsResponse>().worksheets[0]!.id;
    const review = (
      await send(app, 'GET', `/api/worksheets/${wsId}`, { cookie: teacher })
    ).json<WorksheetReviewResponse>();
    const login = await send(app, 'POST', '/api/auth/student-login', {
      payload: { classCode: cls.classCode, studentCode: s.studentCode },
    });
    const cookie = sessionCookie(login)!;
    for (const item of review.worksheet.items) {
      await send(app, 'POST', `/api/me/worksheets/${wsId}/items/${item.id}/answer`, {
        cookie,
        payload: { response: '99', timeMs: 1000 },
      });
    }
  }
  await send(app, 'POST', `/api/classes/${cls.id}/students/${amara.id}/transfer-codes`, {
    cookie: teacher,
  });
  await send(app, 'POST', `/api/classes/${cls.id}/students/${amara.id}/parent-invites`, {
    cookie: teacher,
  });
}

/** Every row in any table with a uuid column equal to `id`. */
async function rowsMentioning(id: string): Promise<Record<string, number>> {
  const columns = await db.$queryRaw<{ table_name: string; column_name: string }[]>`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type = 'uuid'`;
  const found: Record<string, number> = {};
  for (const { table_name, column_name } of columns) {
    const [row] = await db.$queryRawUnsafe<{ n: bigint }[]>(
      `SELECT count(*) AS n FROM "${table_name}" WHERE "${column_name}" = $1::uuid`,
      id,
    );
    if (row && row.n > 0n) found[`${table_name}.${column_name}`] = Number(row.n);
  }
  return found;
}

beforeEach(async () => {
  email.sent.length = 0;
  teacher = await register('teacher', 'teacher@example.test');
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
  parent = await register('parent', PARENT_EMAIL);
  const invite = await send(
    app,
    'POST',
    `/api/classes/${cls.id}/students/${amara.id}/parent-invites`,
    {
      cookie: teacher,
    },
  );
  await send(app, 'POST', '/api/parent/invites/redeem', {
    cookie: parent,
    payload: { code: invite.json<{ code: string }>().code },
  });
});

const requestCode = (cookie: string, studentId = amara.id) =>
  send(app, 'POST', `/api/students/${studentId}/deletion-code`, { cookie });
const confirmDelete = (cookie: string, code: string, studentId = amara.id) =>
  send(app, 'POST', `/api/students/${studentId}/delete`, { cookie, payload: { code } });

describe('a parent deletes a child’s data (T12.10)', () => {
  it('deletes every row about the student after the emailed code, and logs it without the name', async () => {
    await buildHistory();
    const before = await rowsMentioning(amara.id);
    for (const table of [
      'students.id',
      'enrollments.student_id',
      'parent_students.student_id',
      'parent_invites.student_id',
      'transfer_codes.student_id',
      'student_skill_state.student_id',
      'worksheets.student_id',
      'attempts.student_id',
      'flags.student_id',
      'sessions.student_id',
    ]) {
      expect(before[table], table).toBeGreaterThan(0);
    }
    const benBefore = await rowsMentioning(ben.id);

    const res = await requestCode(parent);
    expect(res.statusCode, res.body).toBe(201);
    const body = res.json<DeletionCodeResponse>();
    expect(body.sentTo).toBe('pa•••@example.test');
    const message = email.lastTo(PARENT_EMAIL)!;
    expect(message.subject).toBe('Confirm deleting Amara’s MathScript data');

    // Nothing is deleted before the code is entered.
    expect((await rowsMentioning(amara.id))['students.id']).toBe(1);

    const done = await confirmDelete(parent, codeFrom(PARENT_EMAIL));
    expect(done.statusCode, done.body).toBe(204);
    expect(await rowsMentioning(amara.id)).toEqual({});
    // Worksheet items had no student_id column: none are left without a worksheet.
    const orphans = await db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM worksheet_items i
      LEFT JOIN worksheets w ON w.id = i.worksheet_id WHERE w.id IS NULL`;
    expect(orphans[0]!.n).toBe(0n);
    // Other students are untouched.
    expect(await rowsMentioning(ben.id)).toEqual(benBefore);

    const log = await db.deletionLog.findMany();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      subject: 'student',
      subjectIdHash: hashId(amara.id),
      requesterRole: 'parent',
      adminUserId: null,
    });
    expect(JSON.stringify(log)).not.toContain('Amara');
  });

  it('rejects wrong codes, burns the code after 5 tries, and rejects expired codes', async () => {
    await requestCode(parent);
    const code = codeFrom(PARENT_EMAIL);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const res = await confirmDelete(parent, wrong);
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('CODE_INVALID');
    }
    expect((await confirmDelete(parent, code)).statusCode).toBe(400);

    await requestCode(parent);
    await db.verificationCode.updateMany({
      where: { usedAt: null },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const late = await confirmDelete(parent, codeFrom(PARENT_EMAIL));
    expect(late.json().error.code).toBe('CODE_EXPIRED');
    expect(await db.student.count({ where: { id: amara.id } })).toBe(1);
  });

  it('only a linked parent can ask; teachers, other parents and students cannot', async () => {
    const other = await register('parent', 'other@example.test');
    expect((await requestCode(other)).statusCode).toBe(403);
    expect((await requestCode(parent, ben.id)).statusCode).toBe(403);
    expect((await requestCode(teacher)).statusCode).toBe(403);
    const studentLogin = await send(app, 'POST', '/api/auth/student-login', {
      payload: { classCode: cls.classCode, studentCode: amara.studentCode },
    });
    expect((await requestCode(sessionCookie(studentLogin)!)).statusCode).toBe(403);
    expect((await requestCode('')).statusCode).toBe(401);

    // A code another parent asked for can't be used by this one.
    await requestCode(parent);
    const code = codeFrom(PARENT_EMAIL);
    expect((await confirmDelete(other, code)).statusCode).toBe(403);
  });
});

describe('deleting your own account (T12.10)', () => {
  it('a parent deletes their account; the child’s data stays, the link goes', async () => {
    const res = await send(app, 'POST', '/api/me/deletion-code', { cookie: parent });
    expect(res.statusCode, res.body).toBe(201);
    const done = await send(app, 'POST', '/api/me/delete', {
      cookie: parent,
      payload: { code: codeFrom(PARENT_EMAIL) },
    });
    expect(done.statusCode, done.body).toBe(204);
    expect(await db.user.count({ where: { email: PARENT_EMAIL } })).toBe(0);
    expect(await db.student.count({ where: { id: amara.id } })).toBe(1);
    expect(await db.parentStudent.count()).toBe(0);
    expect((await login(PARENT_EMAIL, PASSWORD)).statusCode).toBe(401);
    const [entry] = await db.deletionLog.findMany();
    expect(entry).toMatchObject({
      subject: 'account',
      requesterRole: 'parent',
      requestedByUserId: null,
    });
  });

  it('a teacher who is the only teacher of a class with students must hand it on first', async () => {
    const res = await send(app, 'POST', '/api/me/deletion-code', { cookie: teacher });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('ACCOUNT_HAS_STUDENTS');

    for (const s of [amara, ben]) {
      await send(app, 'DELETE', `/api/classes/${cls.id}/students/${s.id}`, { cookie: teacher });
    }
    expect((await send(app, 'POST', '/api/me/deletion-code', { cookie: teacher })).statusCode).toBe(
      201,
    );
    const done = await send(app, 'POST', '/api/me/delete', {
      cookie: teacher,
      payload: { code: codeFrom('teacher@example.test') },
    });
    expect(done.statusCode, done.body).toBe(204);
    // Their history stays with the students, without the creator.
    expect(await db.student.count()).toBe(2);
  });
});

describe('admin support tool (T12.10)', () => {
  let admin: string;
  let adminId: string;
  beforeEach(async () => {
    const user = await createUser({ role: 'admin', email: 'admin@example.test' });
    adminId = user.id;
    admin = await cookieFor({ userId: user.id });
  });

  it('looks up an account and deletes a child after the parent reads out the code', async () => {
    const lookup = await send(app, 'GET', `/api/admin/users?email=${PARENT_EMAIL}`, {
      cookie: admin,
    });
    expect(lookup.statusCode).toBe(200);
    const user = lookup.json().user;
    expect(user.children).toEqual([
      { id: amara.id, firstName: 'Amara', lastInitial: 'O', gradeLevel: 0 },
    ]);

    const req = await send(app, 'POST', '/api/admin/deletions', {
      cookie: admin,
      payload: { target: 'student', studentId: amara.id, parentUserId: user.id },
    });
    expect(req.statusCode, req.body).toBe(201);
    const { requestId } = req.json<DeletionCodeResponse>();
    // The code goes to the parent, never to the admin.
    expect(email.lastTo(PARENT_EMAIL)!.text).toContain('read this code to them');
    expect(email.lastTo('admin@example.test')).toBeUndefined();

    const done = await send(app, 'POST', `/api/admin/deletions/${requestId}/confirm`, {
      cookie: admin,
      payload: { code: codeFrom(PARENT_EMAIL) },
    });
    expect(done.statusCode, done.body).toBe(204);
    expect(await rowsMentioning(amara.id)).toEqual({});
    const [entry] = await db.deletionLog.findMany();
    expect(entry).toMatchObject({
      subject: 'student',
      requestedByUserId: user.id,
      adminUserId: adminId,
    });
  });

  it('rejects a student the parent isn’t linked to, and other admins’ requests', async () => {
    const parentId = (await db.user.findUniqueOrThrow({ where: { email: PARENT_EMAIL } })).id;
    const bad = await send(app, 'POST', '/api/admin/deletions', {
      cookie: admin,
      payload: { target: 'student', studentId: ben.id, parentUserId: parentId },
    });
    expect(bad.statusCode).toBe(403);

    const req = await send(app, 'POST', '/api/admin/deletions', {
      cookie: admin,
      payload: { target: 'account', userId: parentId },
    });
    const { requestId } = req.json<DeletionCodeResponse>();
    const other = await cookieFor({ userId: (await createUser({ role: 'admin' })).id });
    const res = await send(app, 'POST', `/api/admin/deletions/${requestId}/confirm`, {
      cookie: other,
      payload: { code: codeFrom(PARENT_EMAIL) },
    });
    expect(res.statusCode).toBe(404);
    // Parents and teachers can't use the tool.
    expect(
      (await send(app, 'GET', `/api/admin/users?email=${PARENT_EMAIL}`, { cookie: parent }))
        .statusCode,
    ).toBe(403);
  });
});
