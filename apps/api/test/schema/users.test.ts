import { describe, expect, it } from 'vitest';
import { testDb } from '../helpers/db.js';
import { expectConstraintViolation } from '../helpers/constraints.js';

const db = testDb();

const teacher = {
  email: 'ada@example.test',
  passwordHash: 'not-a-real-hash',
  role: 'teacher' as const,
  displayName: 'Ada',
};

describe('users table (T1.1)', () => {
  it('creates a user with a UUID id and timestamps', async () => {
    const user = await db.user.create({ data: teacher });

    expect(user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(user.createdAt).toBeInstanceOf(Date);
    expect(user.updatedAt).toBeInstanceOf(Date);
  });

  it('accepts every role', async () => {
    for (const role of ['teacher', 'parent', 'admin'] as const) {
      await db.user.create({ data: { ...teacher, email: `${role}@example.test`, role } });
    }
    expect(await db.user.count()).toBe(3);
  });

  it('rejects a duplicate email', async () => {
    await db.user.create({ data: teacher });

    await expectConstraintViolation(
      db.user.create({ data: { ...teacher, role: 'parent' } }),
      'users_email_key',
    );
  });

  it('rejects an email that is not lowercased', async () => {
    await expectConstraintViolation(
      db.user.create({ data: { ...teacher, email: 'Ada@Example.test' } }),
      'users_email_lowercase',
    );
  });

  it('rejects a blank email', async () => {
    await expectConstraintViolation(
      db.user.create({ data: { ...teacher, email: '  ' } }),
      'users_email_not_blank',
    );
  });
});
