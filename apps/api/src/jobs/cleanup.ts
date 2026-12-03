import type { PrismaClient } from '../db.js';

// T12.9: scheduled cleanup. docs/privacy.md keeps all student data indefinitely; the only things
// deleted on a schedule are credentials that can no longer be used. Every job is idempotent: running
// it twice, or late, deletes nothing extra.

export interface CleanupReport {
  sessions: number;
  parentInvites: number;
  transferCodes: number;
  verificationCodes: number;
}

/** Expired sign-in sessions (adults 7 days, students 1 day). */
export async function deleteExpiredSessions(db: PrismaClient, now = new Date()): Promise<number> {
  const { count } = await db.session.deleteMany({ where: { expiresAt: { lte: now } } });
  return count;
}

/**
 * Parent invites and transfer codes that expired unused. Redeemed ones stay: they record when a
 * parent was linked or a student transferred.
 */
export async function deleteExpiredInvites(db: PrismaClient, now = new Date()): Promise<number> {
  const { count } = await db.parentInvite.deleteMany({
    where: { expiresAt: { lte: now }, redeemedAt: null },
  });
  return count;
}

export async function deleteExpiredTransferCodes(
  db: PrismaClient,
  now = new Date(),
): Promise<number> {
  const { count } = await db.transferCode.deleteMany({
    where: { expiresAt: { lte: now }, redeemedAt: null },
  });
  return count;
}

/** Password reset links and deletion codes that expired or were used, kept a day for support. */
export async function deleteSpentVerificationCodes(
  db: PrismaClient,
  now = new Date(),
): Promise<number> {
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const { count } = await db.verificationCode.deleteMany({
    where: { OR: [{ expiresAt: { lte: dayAgo } }, { usedAt: { lte: dayAgo } }] },
  });
  return count;
}

export async function runCleanup(db: PrismaClient, now = new Date()): Promise<CleanupReport> {
  return {
    sessions: await deleteExpiredSessions(db, now),
    parentInvites: await deleteExpiredInvites(db, now),
    transferCodes: await deleteExpiredTransferCodes(db, now),
    verificationCodes: await deleteSpentVerificationCodes(db, now),
  };
}
