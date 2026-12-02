import { describe, expect, it } from 'vitest';
import { createAdmin } from '../../src/auth/admin.js';
import { verifyPassword } from '../../src/auth/password.js';
import { testDb } from '../helpers/db.js';
import { buildTestApp, send } from '../helpers/app.js';

const db = testDb();

describe('createAdmin (T2.11)', () => {
  it('creates an admin with a generated password that can log in', async () => {
    const admin = await createAdmin(db, { email: ' Ops@Example.test ', displayName: 'Ops' });

    expect(admin.email).toBe('ops@example.test');
    expect(admin.password).toHaveLength(24);
    const user = await db.user.findUniqueOrThrow({ where: { id: admin.id } });
    expect(user.role).toBe('admin');
    expect(await verifyPassword(user.passwordHash, admin.password)).toBe(true);

    const app = await buildTestApp();
    try {
      const res = await send(app, 'POST', '/api/auth/login', {
        payload: { email: 'ops@example.test', password: admin.password },
      });
      expect(res.json().auth.user.role).toBe('admin');
    } finally {
      await app.close();
    }
  });

  it('generates a different password each time', async () => {
    const a = await createAdmin(db, { email: 'a@example.test', displayName: 'A' });
    const b = await createAdmin(db, { email: 'b@example.test', displayName: 'B' });
    expect(a.password).not.toBe(b.password);
  });

  it('refuses an email that already exists', async () => {
    await createAdmin(db, { email: 'ops@example.test', displayName: 'Ops' });
    await expect(
      createAdmin(db, { email: 'OPS@example.test', displayName: 'Ops 2' }),
    ).rejects.toThrow('already exists');
  });

  it('rejects an invalid email or a blank name', async () => {
    await expect(createAdmin(db, { email: 'nope', displayName: 'Ops' })).rejects.toThrow();
    await expect(createAdmin(db, { email: 'x@example.test', displayName: ' ' })).rejects.toThrow(
      'display name',
    );
  });
});
