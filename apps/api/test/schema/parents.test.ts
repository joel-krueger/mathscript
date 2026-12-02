import { describe, expect, it } from 'vitest';
import { testDb } from '../helpers/db.js';
import { expectConstraintViolation } from '../helpers/constraints.js';
import { createStudent, createUser } from '../helpers/factories.js';

const db = testDb();
const DAY = 24 * 60 * 60 * 1000;

describe('parent links (T1.3)', () => {
  it('links two parents to one student and one parent to two students', async () => {
    const [mom, dad] = [await createUser({ role: 'parent' }), await createUser({ role: 'parent' })];
    const [sam, ana] = [await createStudent(), await createStudent()];

    await db.parentStudent.createMany({
      data: [
        { parentUserId: mom.id, studentId: sam.id },
        { parentUserId: dad.id, studentId: sam.id },
        { parentUserId: mom.id, studentId: ana.id },
      ],
    });

    expect(await db.parentStudent.count({ where: { studentId: sam.id } })).toBe(2);
    expect(await db.parentStudent.count({ where: { parentUserId: mom.id } })).toBe(2);
  });

  it('rejects linking the same parent and child twice', async () => {
    const parent = await createUser({ role: 'parent' });
    const child = await createStudent();
    await db.parentStudent.create({ data: { parentUserId: parent.id, studentId: child.id } });

    await expectConstraintViolation(
      db.parentStudent.create({ data: { parentUserId: parent.id, studentId: child.id } }),
      'parent_students_pkey',
    );
  });

  it('deleting a parent account removes the link but keeps the child', async () => {
    const parent = await createUser({ role: 'parent' });
    const child = await createStudent();
    await db.parentStudent.create({ data: { parentUserId: parent.id, studentId: child.id } });

    await db.user.delete({ where: { id: parent.id } });

    expect(await db.parentStudent.count()).toBe(0);
    expect(await db.student.count()).toBe(1);
  });
});

// parent_invites and transfer_codes share a shape and the same rules.
describe.each([
  ['parent invites (T1.3)', 'parent_invites', 'parentInvite'],
  ['transfer codes (T1.10)', 'transfer_codes', 'transferCode'],
] as const)('%s', (_label, table, model) => {
  const codes = () => db[model] as unknown as typeof db.parentInvite;

  async function createCode(overrides: Partial<{ code: string; expiresAt: Date }> = {}) {
    const teacher = await createUser();
    const student = await createStudent();
    return codes().create({
      data: {
        studentId: student.id,
        createdByUserId: teacher.id,
        code: 'ABCD2345',
        expiresAt: new Date(Date.now() + 14 * DAY),
        ...overrides,
      },
    });
  }

  it('rejects a duplicate code', async () => {
    await createCode();
    await expectConstraintViolation(createCode(), `${table}_code_key`);
  });

  it.each(['abcd2345', 'ABCD234', 'ABCDO234'])('rejects malformed code %s', async (code) => {
    await expectConstraintViolation(createCode({ code }), `${table}_code_format`);
  });

  it('rejects an expiry that is not after creation', async () => {
    await expectConstraintViolation(
      createCode({ expiresAt: new Date(Date.now() - DAY) }),
      `${table}_expires_after_created`,
    );
  });

  it('rejects a redeemer without a redemption time', async () => {
    const code = await createCode();
    const redeemer = await createUser();
    await expectConstraintViolation(
      codes().update({ where: { id: code.id }, data: { redeemedByUserId: redeemer.id } }),
      `${table}_redeemer_has_time`,
    );
  });

  it('can be redeemed only once with the documented conditional update', async () => {
    const code = await createCode();
    const [first, second] = [await createUser(), await createUser()];
    const redeem = (userId: string) =>
      codes().updateMany({
        where: { id: code.id, redeemedAt: null, expiresAt: { gt: new Date() } },
        data: { redeemedByUserId: userId, redeemedAt: new Date() },
      });

    expect((await redeem(first.id)).count).toBe(1);
    expect((await redeem(second.id)).count).toBe(0);
    expect((await codes().findUniqueOrThrow({ where: { id: code.id } })).redeemedByUserId).toBe(
      first.id,
    );
  });

  it('keeps the redemption record when the redeemer account is deleted', async () => {
    const code = await createCode();
    const redeemer = await createUser();
    await codes().update({
      where: { id: code.id },
      data: { redeemedByUserId: redeemer.id, redeemedAt: new Date() },
    });

    await db.user.delete({ where: { id: redeemer.id } });

    const after = await codes().findUniqueOrThrow({ where: { id: code.id } });
    expect(after.redeemedByUserId).toBeNull();
    expect(after.redeemedAt).toBeInstanceOf(Date);
  });

  it('is deleted with its student', async () => {
    const code = await createCode();
    await db.student.delete({ where: { id: code.studentId } });
    expect(await codes().count()).toBe(0);
  });
});
