import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ClassSummary, IssuedCode, ParentChild, RosterStudent } from '@mathscript/shared';
import { testDb } from '../helpers/db.js';
import { buildTestApp, registerAndSignIn, send } from '../helpers/app.js';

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

beforeEach(async () => {
  teacher = await registerAndSignIn(app);
  cls = (
    await send(app, 'POST', '/api/classes', {
      cookie: teacher,
      payload: { name: 'Room 12', gradeLevel: 3, timezone: 'America/New_York' },
    })
  ).json<{ class: ClassSummary }>().class;
  const bulk = await send(app, 'POST', `/api/classes/${cls.id}/students/bulk`, {
    cookie: teacher,
    payload: { names: 'Amara Okafor\nBen Okafor' },
  });
  [amara, ben] = bulk.json<{ students: RosterStudent[] }>().students as [
    RosterStudent,
    RosterStudent,
  ];
});

async function invite(studentId: string, cookie = teacher): Promise<IssuedCode> {
  const res = await send(
    app,
    'POST',
    `/api/classes/${cls.id}/students/${studentId}/parent-invites`,
    {
      cookie,
    },
  );
  expect(res.statusCode, res.body).toBe(201);
  return res.json<IssuedCode>();
}

const redeem = (cookie: string, code: string) =>
  send(app, 'POST', '/api/parent/invites/redeem', { cookie, payload: { code } });

async function children(cookie: string): Promise<ParentChild[]> {
  const res = await send(app, 'GET', '/api/parent/children', { cookie });
  expect(res.statusCode, res.body).toBe(200);
  return res.json<{ children: ParentChild[] }>().children;
}

describe('parent invites (T3.4)', () => {
  it('issues an 8-character code that expires in 14 days', async () => {
    const { code, expiresAt } = await invite(amara.id);
    expect(code).toMatch(/^[2-9ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/);
    const days = (Date.parse(expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThanOrEqual(14);
  });

  it('a parent redeems a code (case and spacing don’t matter) and sees the child', async () => {
    const parent = await registerAndSignIn(app, { role: 'parent' });
    const { code } = await invite(amara.id);
    const pretty = `${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase();
    const res = await redeem(parent, pretty);
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json<{ child: ParentChild }>().child).toEqual({
      id: amara.id,
      firstName: 'Amara',
      lastInitial: 'O',
      gradeLevel: 3,
      classes: [{ id: cls.id, name: 'Room 12' }],
    });
    expect((await children(parent)).map((c) => c.id)).toEqual([amara.id]);
  });

  it('a code works once', async () => {
    const [p1, p2] = [
      await registerAndSignIn(app, { role: 'parent' }),
      await registerAndSignIn(app, { role: 'parent' }),
    ];
    const { code } = await invite(amara.id);
    expect((await redeem(p1, code)).statusCode).toBe(201);
    const again = await redeem(p2, code);
    expect(again.statusCode).toBe(400);
    expect(again.json().error).toMatchObject({
      code: 'INVITE_CODE_USED',
      details: { field: 'code' },
    });
    expect(await children(p2)).toEqual([]);
  });

  it('an expired code fails', async () => {
    const parent = await registerAndSignIn(app, { role: 'parent' });
    const { code } = await invite(amara.id);
    await db.parentInvite.update({
      where: { code },
      data: {
        createdAt: new Date(Date.now() - 20 * 86_400_000),
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    const res = await redeem(parent, code);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('INVITE_CODE_EXPIRED');
  });

  it('an unknown code fails', async () => {
    const parent = await registerAndSignIn(app, { role: 'parent' });
    const res = await redeem(parent, 'ZZZZZZZZ');
    expect(res.json().error.code).toBe('INVITE_CODE_INVALID');
    const malformed = await redeem(parent, 'abc');
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('two parents redeem separate invites for the same child', async () => {
    const [mom, dad] = [
      await registerAndSignIn(app, { role: 'parent' }),
      await registerAndSignIn(app, { role: 'parent' }),
    ];
    expect((await redeem(mom, (await invite(amara.id)).code)).statusCode).toBe(201);
    expect((await redeem(dad, (await invite(amara.id)).code)).statusCode).toBe(201);
    expect((await children(mom)).map((c) => c.id)).toEqual([amara.id]);
    expect((await children(dad)).map((c) => c.id)).toEqual([amara.id]);
    const rosterRes = await send(app, 'GET', `/api/classes/${cls.id}/students`, {
      cookie: teacher,
    });
    const row = rosterRes
      .json<{ students: RosterStudent[] }>()
      .students.find((s) => s.id === amara.id);
    expect(row?.parentCount).toBe(2);
  });

  it('redeeming a second code for a child already linked leaves that code unused', async () => {
    const parent = await registerAndSignIn(app, { role: 'parent' });
    await redeem(parent, (await invite(amara.id)).code);
    const { code } = await invite(amara.id);
    const res = await redeem(parent, code);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('ALREADY_LINKED');
    expect((await db.parentInvite.findUniqueOrThrow({ where: { code } })).redeemedAt).toBeNull();
  });

  it('only parents redeem; only the class’s teachers issue invites', async () => {
    const { code } = await invite(amara.id);
    expect((await redeem(teacher, code)).statusCode).toBe(403);
    const otherTeacher = await registerAndSignIn(app);
    const res = await send(
      app,
      'POST',
      `/api/classes/${cls.id}/students/${amara.id}/parent-invites`,
      { cookie: otherTeacher },
    );
    expect(res.statusCode).toBe(403);
  });
});

describe('list endpoints (T3.5)', () => {
  it('a parent with two children sees both, and nobody else’s', async () => {
    const parent = await registerAndSignIn(app, { role: 'parent' });
    const stranger = await registerAndSignIn(app, { role: 'parent' });
    await redeem(parent, (await invite(amara.id)).code);
    await redeem(parent, (await invite(ben.id)).code);
    expect((await children(parent)).map((c) => c.firstName)).toEqual(['Amara', 'Ben']);
    expect(await children(stranger)).toEqual([]);
  });

  it('roles that aren’t parents can’t list children; parents can’t list rosters', async () => {
    const parent = await registerAndSignIn(app, { role: 'parent' });
    await redeem(parent, (await invite(amara.id)).code);
    expect((await send(app, 'GET', '/api/parent/children', { cookie: teacher })).statusCode).toBe(
      403,
    );
    expect((await send(app, 'GET', '/api/parent/children')).statusCode).toBe(401);
    // Even a linked parent can't see the class roster.
    expect(
      (await send(app, 'GET', `/api/classes/${cls.id}/students`, { cookie: parent })).statusCode,
    ).toBe(403);
    expect((await send(app, 'GET', '/api/classes', { cookie: parent })).statusCode).toBe(403);
  });
});
