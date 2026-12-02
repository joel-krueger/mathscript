import { randomBytes } from 'node:crypto';
import { emailSchema } from '@mathscript/shared';
import type { PrismaClient } from '../db.js';
import { hashPassword } from './password.js';

/**
 * Creates an internal admin account (T2.11) with a generated password, returned once.
 * There is no sign-up path for admins; this is the only way to make one.
 */
export async function createAdmin(
  db: PrismaClient,
  input: { email: string; displayName: string },
): Promise<{ id: string; email: string; password: string }> {
  const email = emailSchema.parse(input.email);
  const displayName = input.displayName.trim();
  if (!displayName) throw new Error('A display name is required');
  if (await db.user.findUnique({ where: { email } })) {
    throw new Error(`A user with email ${email} already exists`);
  }

  const password = randomBytes(18).toString('base64url'); // 24 characters, ~144 bits
  const user = await db.user.create({
    data: { email, displayName, role: 'admin', passwordHash: await hashPassword(password) },
    select: { id: true, email: true },
  });
  return { ...user, password };
}
