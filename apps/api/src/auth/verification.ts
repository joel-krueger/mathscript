import { createHash, randomBytes, randomInt } from 'node:crypto';
import { VERIFICATION_MAX_ATTEMPTS, VERIFICATION_TTL_MINUTES } from '@mathscript/shared';
import type { PrismaClient } from '../db.js';
import type { VerificationPurpose } from '../generated/prisma/client.js';

// One-time secrets emailed to a user (T12.3, T12.10). A password reset gets a long random token in a
// link; a deletion gets a 6-digit code the person types in. Only a hash is stored.

export interface IssueOptions {
  userId: string;
  purpose: VerificationPurpose;
  studentId?: string;
  requestedByUserId?: string;
  now?: Date;
}

const hashSecret = (secret: string) => createHash('sha256').update(secret).digest('hex');
/** Codes are short, so the hash is bound to the row id (no shared lookup table across rows). */
const hashCode = (id: string, code: string) => hashSecret(`${id}:${code}`);

const expiry = (now: Date) => new Date(now.getTime() + VERIFICATION_TTL_MINUTES * 60_000);

/** Earlier unused secrets for the same thing stop working when a new one is sent. */
async function retirePrevious(db: PrismaClient, opts: IssueOptions, now: Date) {
  await db.verificationCode.updateMany({
    where: {
      userId: opts.userId,
      purpose: opts.purpose,
      studentId: opts.studentId ?? null,
      usedAt: null,
    },
    data: { usedAt: now },
  });
}

/** A reset token for a link. Returns the raw token (only ever emailed). */
export async function issueResetToken(db: PrismaClient, opts: IssueOptions) {
  const now = opts.now ?? new Date();
  await retirePrevious(db, opts, now);
  const token = randomBytes(32).toString('base64url');
  const row = await db.verificationCode.create({
    data: {
      userId: opts.userId,
      purpose: opts.purpose,
      requestedByUserId: opts.requestedByUserId ?? opts.userId,
      secretHash: hashSecret(token),
      expiresAt: expiry(now),
      createdAt: now,
    },
    select: { id: true, expiresAt: true },
  });
  return { token, ...row };
}

/** Uses a reset token once. Returns the user id, or null if it is unknown, used, or expired. */
export async function consumeResetToken(
  db: PrismaClient,
  token: string,
  now = new Date(),
): Promise<string | null> {
  // updateMany with the conditions makes "use once" atomic under concurrent requests.
  const row = await db.verificationCode.findFirst({
    where: { secretHash: hashSecret(token), purpose: 'password_reset' },
    select: { id: true, userId: true },
  });
  if (!row) return null;
  const { count } = await db.verificationCode.updateMany({
    where: { id: row.id, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  return count === 1 ? row.userId : null;
}

/** A 6-digit code for a deletion. Returns the request id and the raw code (only ever emailed). */
export async function issueDeletionCode(db: PrismaClient, opts: IssueOptions) {
  const now = opts.now ?? new Date();
  await retirePrevious(db, opts, now);
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const row = await db.verificationCode.create({
    data: {
      userId: opts.userId,
      purpose: opts.purpose,
      studentId: opts.studentId ?? null,
      requestedByUserId: opts.requestedByUserId ?? opts.userId,
      secretHash: 'pending',
      expiresAt: expiry(now),
      createdAt: now,
    },
    select: { id: true, expiresAt: true },
  });
  await db.verificationCode.update({
    where: { id: row.id },
    data: { secretHash: hashCode(row.id, code) },
  });
  return { code, ...row };
}

export type CodeCheck =
  | { ok: true; userId: string; studentId: string | null; requestedByUserId: string | null }
  | { ok: false; reason: 'invalid' | 'expired' };

/**
 * Checks a deletion code on request `id`, counting wrong guesses; after
 * VERIFICATION_MAX_ATTEMPTS the request is spent. `matches` limits which requests may be used
 * (e.g. only ones this parent started for this student).
 */
export async function consumeDeletionCode(
  db: PrismaClient,
  where: {
    id?: string;
    userId?: string;
    purpose: VerificationPurpose;
    studentId?: string | null;
    requestedByUserId?: string;
  },
  code: string,
  now = new Date(),
): Promise<CodeCheck> {
  const row = await db.verificationCode.findFirst({
    where: { ...where, usedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  if (!row) return { ok: false, reason: 'invalid' };
  if (row.expiresAt <= now) return { ok: false, reason: 'expired' };

  if (row.secretHash !== hashCode(row.id, code)) {
    const attempts = row.attempts + 1;
    await db.verificationCode.update({
      where: { id: row.id },
      data: { attempts, ...(attempts >= VERIFICATION_MAX_ATTEMPTS ? { usedAt: now } : {}) },
    });
    return { ok: false, reason: 'invalid' };
  }
  const { count } = await db.verificationCode.updateMany({
    where: { id: row.id, usedAt: null },
    data: { usedAt: now },
  });
  if (count !== 1) return { ok: false, reason: 'invalid' };
  return {
    ok: true,
    userId: row.userId,
    studentId: row.studentId,
    requestedByUserId: row.requestedByUserId,
  };
}

/** SHA-256 of an id, for the deletion log (no names, no raw ids). */
export const hashId = (id: string) => hashSecret(id);
