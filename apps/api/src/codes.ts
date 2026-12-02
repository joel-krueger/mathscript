import { randomInt } from 'node:crypto';
import { CODE_ALPHABET, CODE_EXPIRY_DAYS } from '@mathscript/shared';
import { Prisma } from './generated/prisma/client.js';
import { AppError } from './errors.js';

// Code generators for class codes, student codes, parent invites, and transfer codes. All use a
// CSPRNG: these codes are login credentials or grant access to a child.

/** A random code from CODE_ALPHABET (no 0/O/1/I/L look-alikes). */
export function randomCode(length: number): string {
  let code = '';
  for (let i = 0; i < length; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

export const randomClassCode = () => randomCode(6);
export const randomInviteCode = () => randomCode(8);

/** A 4-digit student code (1000–9999, so it never starts with 0) not in `taken`. */
export function randomStudentCode(taken: ReadonlySet<string>): string {
  if (taken.size >= 9000) throw new AppError(409, 'CLASS_FULL', 'This class has no codes left');
  for (;;) {
    const code = String(randomInt(1000, 10000));
    if (!taken.has(code)) return code;
  }
}

export const codeExpiry = (now = new Date()) =>
  new Date(now.getTime() + CODE_EXPIRY_DAYS * 24 * 60 * 60 * 1000);

/**
 * True when `err` is a unique violation on the named index (e.g. "classes_class_code_key"). Prisma 7
 * with the pg adapter reports the index name under `meta.driverAdapterError.cause.constraint`.
 */
export function isUniqueViolation(err: unknown, target: string): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') return false;
  return JSON.stringify(err.meta ?? {}).includes(target);
}

/**
 * Runs `attempt` with fresh random codes until it doesn't hit a unique violation on `target`.
 * Collisions are rare (31^6 class codes, 31^8 invite codes), so a few tries is plenty.
 */
export async function withFreshCode<T>(
  target: string,
  attempt: () => Promise<T>,
  tries = 5,
): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await attempt();
    } catch (err) {
      if (i >= tries || !isUniqueViolation(err, target)) throw err;
    }
  }
}
