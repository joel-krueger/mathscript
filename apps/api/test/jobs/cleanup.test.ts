import { describe, expect, it } from 'vitest';
import { createSession } from '../../src/auth/sessions.js';
import { issueDeletionCode, issueResetToken } from '../../src/auth/verification.js';
import { runCleanup } from '../../src/jobs/cleanup.js';
import { testDb } from '../helpers/db.js';
import { createClass, createStudent, createUser, enroll } from '../helpers/factories.js';

const db = testDb();
const DAY = 24 * 60 * 60 * 1000;

describe('cleanup job (T12.9)', () => {
  it('deletes only expired sessions, unused expired codes, and spent verification codes', async () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const user = await createUser({ role: 'teacher' });
    const parent = await createUser({ role: 'parent' });
    const cls = await createClass();
    const student = await createStudent();
    await enroll(cls.id, student.id);

    // Sessions: one expired, one live.
    await createSession(db, { userId: user.id }, new Date(now.getTime() - 8 * DAY));
    await createSession(db, { userId: user.id }, new Date(now.getTime() - DAY));

    // Invites and transfer codes: expired-unused (goes), expired-redeemed (stays), live (stays).
    // Created well before the fixed "now", so the rows are valid whatever today's date is.
    const base = {
      studentId: student.id,
      createdByUserId: user.id,
      createdAt: new Date(now.getTime() - 10 * DAY),
    };
    await db.parentInvite.createMany({
      data: [
        { ...base, code: 'AAAAAAAA', expiresAt: new Date(now.getTime() - DAY) },
        {
          ...base,
          code: 'BBBBBBBB',
          expiresAt: new Date(now.getTime() - DAY),
          redeemedAt: new Date(now.getTime() - 2 * DAY),
          redeemedByUserId: parent.id,
        },
        { ...base, code: 'CCCCCCCC', expiresAt: new Date(now.getTime() + DAY) },
      ],
    });
    await db.transferCode.createMany({
      data: [
        { ...base, code: 'DDDDDDDD', expiresAt: new Date(now.getTime() - 1) },
        { ...base, code: 'EEEEEEEE', expiresAt: new Date(now.getTime() + DAY) },
      ],
    });

    // Verification codes: expired 2 days ago (goes), used just now (stays a day), live (stays).
    await issueResetToken(db, {
      userId: user.id,
      purpose: 'password_reset',
      now: new Date(now.getTime() - 2 * DAY),
    });
    await issueDeletionCode(db, { userId: parent.id, purpose: 'delete_account', now });
    await issueResetToken(db, { userId: parent.id, purpose: 'password_reset', now });

    const report = await runCleanup(db, now);
    expect(report).toEqual({
      sessions: 1,
      parentInvites: 1,
      transferCodes: 1,
      verificationCodes: 1,
    });
    expect(await db.session.count()).toBe(1);
    expect((await db.parentInvite.findMany()).map((i) => i.code).sort()).toEqual([
      'BBBBBBBB',
      'CCCCCCCC',
    ]);
    expect((await db.transferCode.findMany()).map((i) => i.code)).toEqual(['EEEEEEEE']);
    expect(await db.verificationCode.count()).toBe(2);

    // Idempotent: a second run deletes nothing, and students' data is untouched.
    expect(await runCleanup(db, now)).toEqual({
      sessions: 0,
      parentInvites: 0,
      transferCodes: 0,
      verificationCodes: 0,
    });
    expect(await db.student.count()).toBe(1);
    expect(await db.enrollment.count()).toBe(1);
  });
});
