import { createHash, randomBytes } from 'node:crypto';
import type { PrismaClient } from '../db.js';
import type { Auth } from './types.js';

export const SESSION_COOKIE = 'ms_session';

const HOUR_MS = 60 * 60 * 1000;
/** Session lifetimes: a week for adults, one school day for students (shared classroom devices). */
export const SESSION_TTL_MS = { user: 7 * 24 * HOUR_MS, student: 24 * HOUR_MS } as const;

export type SessionOwner = { userId: string } | { studentId: string; classId: string };

/** 256 bits of randomness, URL-safe. This is what goes in the (signed) cookie. */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Only this hash is stored, so a database leak doesn't expose usable tokens. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Creates a session row and returns the raw token for the cookie, plus its expiry. */
export async function createSession(
  db: PrismaClient,
  owner: SessionOwner,
  now = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = newSessionToken();
  const ttl = 'userId' in owner ? SESSION_TTL_MS.user : SESSION_TTL_MS.student;
  const expiresAt = new Date(now.getTime() + ttl);
  await db.session.create({
    data: { tokenHash: hashSessionToken(token), expiresAt, createdAt: now, ...owner },
  });
  return { token, expiresAt };
}

/**
 * Looks up the session for a raw token. Returns null (and deletes the row) when it has expired.
 * A student session is also rejected when the class is archived or the enrollment has ended, so
 * removing a student or archiving a class signs them out immediately.
 */
export async function resolveSession(
  db: PrismaClient,
  token: string,
  now = new Date(),
): Promise<Auth | null> {
  const session = await db.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: {
      user: { select: { id: true, email: true, role: true, displayName: true } },
      student: {
        select: {
          id: true,
          firstName: true,
          lastInitial: true,
          gradeLevel: true,
          // Current enrollments in live classes (one, nearly always); matched to the session's
          // class below. Loaded here so a student request costs one query, not two (T12.4).
          enrollments: {
            where: { endedAt: null, class: { archivedAt: null } },
            select: { classId: true, class: { select: { name: true } } },
          },
        },
      },
    },
  });
  if (!session) return null;

  if (session.expiresAt <= now) {
    await db.session.deleteMany({ where: { id: session.id } });
    return null;
  }

  if (session.user) return { kind: 'user', sessionId: session.id, user: session.user };

  if (session.student && session.classId) {
    const { enrollments, ...student } = session.student;
    const enrollment = enrollments.find((e) => e.classId === session.classId);
    if (!enrollment) return null;
    return {
      kind: 'student',
      sessionId: session.id,
      student,
      classId: session.classId,
      className: enrollment.class.name,
    };
  }

  return null;
}

export async function deleteSession(db: PrismaClient, sessionId: string): Promise<void> {
  await db.session.deleteMany({ where: { id: sessionId } });
}
