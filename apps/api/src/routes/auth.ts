import type { FastifyPluginAsync } from 'fastify';
import {
  TEACHER_TERMS,
  loginSchema,
  registerSchema,
  studentLoginSchema,
  type AuthResponse,
  type PublicAuth,
} from '@mathscript/shared';
import { Prisma } from '../generated/prisma/client.js';
import { FailureLimiter } from '../auth/failure-limiter.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import type { RateLimitSettings } from '../auth/rate-limits.js';
import type { Auth } from '../auth/types.js';
import { AppError } from '../errors.js';

/** Strips internal fields (the session id) before sending auth to the browser. */
export function toPublicAuth(auth: Auth | null): PublicAuth | null {
  if (!auth) return null;
  if (auth.kind === 'user') return { kind: 'user', user: auth.user };
  return {
    kind: 'student',
    student: auth.student,
    classId: auth.classId,
    className: auth.className,
  };
}

const invalidCredentials = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'That email and password don’t match an account');

const invalidStudentCodes = () =>
  new AppError(
    401,
    'INVALID_STUDENT_CODES',
    'Those codes didn’t work. Check them with your teacher.',
  );

/**
 * Verifying against a real hash when the email is unknown makes "no such user" take as long as
 * "wrong password", so response timing doesn't reveal which emails have accounts.
 */
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword('timing-equalizer-not-a-real-password'));

const tooManyAttempts = (seconds: number, message: string) =>
  new AppError(429, 'TOO_MANY_ATTEMPTS', message, { retryAfterSeconds: seconds });

export interface AuthRoutesOptions {
  /** Login throttling (T2.7), or false to disable it (most tests). */
  rateLimits: RateLimitSettings | false;
}

export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (app, opts) => {
  const limits = opts.rateLimits;
  // Per-IP limits, enforced by @fastify/rate-limit (registered in app.ts) via route config.
  const perIp = (max: number) =>
    limits ? { config: { rateLimit: { max, timeWindow: '1 minute' } } } : {};
  const adultIp = perIp(limits ? limits.adultPerIpPerMinute : 0);
  const studentIp = perIp(limits ? limits.studentPerIpPerMinute : 0);
  // Failure-only limits per account key.
  const emailFailures = limits && new FailureLimiter(limits.adultFailuresPerEmail);
  const classCodeFailures = limits && new FailureLimiter(limits.studentFailuresPerClassCode);

  // T2.3: teacher and parent sign-up. Admins are created only with the admin:create CLI (T2.11).
  app.post('/auth/register', adultIp, async (request, reply): Promise<AuthResponse> => {
    const input = registerSchema.parse(request.body);
    const passwordHash = await hashPassword(input.password);
    const terms =
      input.role === 'teacher'
        ? { termsVersion: TEACHER_TERMS.version, termsAcceptedAt: new Date() }
        : {};

    let userId: string;
    try {
      const user = await app.db.user.create({
        data: {
          email: input.email,
          passwordHash,
          role: input.role,
          displayName: input.displayName,
          ...terms,
        },
        select: { id: true },
      });
      userId = user.id;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError(409, 'EMAIL_TAKEN', 'An account with that email already exists', {
          field: 'email',
        });
      }
      throw err;
    }

    await reply.signIn({ userId });
    reply.status(201);
    return { auth: await currentAuth(userId) };
  });

  // T2.4: the same error for an unknown email and a wrong password.
  app.post('/auth/login', adultIp, async (request, reply): Promise<AuthResponse> => {
    const input = loginSchema.parse(request.body);
    const locked = emailFailures ? emailFailures.lockedForSeconds(input.email) : 0;
    if (locked) {
      throw tooManyAttempts(locked, 'Too many failed sign-ins. Please wait a few minutes.');
    }
    const user = await app.db.user.findUnique({
      where: { email: input.email },
      select: { id: true, passwordHash: true },
    });
    const ok = await verifyPassword(user?.passwordHash ?? (await getDummyHash()), input.password);
    if (!user || !ok) {
      if (emailFailures) emailFailures.recordFailure(input.email);
      throw invalidCredentials();
    }

    await reply.signIn({ userId: user.id });
    return { auth: await currentAuth(user.id) };
  });

  app.post('/auth/logout', async (_request, reply) => {
    await reply.signOut();
    return reply.status(204).send();
  });

  // 200 with `auth: null` when signed out, so the web app can ask "who am I?" without an error.
  app.get('/auth/me', async (request): Promise<AuthResponse> => ({
    auth: toPublicAuth(request.auth),
  }));

  // T2.5: class code + student code. The same error for an unknown class, an archived class,
  // and a wrong student code, so the response doesn't confirm which class codes exist.
  app.post('/auth/student-login', studentIp, async (request, reply): Promise<AuthResponse> => {
    const input = studentLoginSchema.parse(request.body);
    const locked = classCodeFailures ? classCodeFailures.lockedForSeconds(input.classCode) : 0;
    if (locked) {
      throw tooManyAttempts(
        locked,
        'Too many wrong codes for this class. Ask your teacher, or try again in a few minutes.',
      );
    }
    const enrollment = await app.db.enrollment.findFirst({
      where: {
        studentCode: input.studentCode,
        endedAt: null,
        class: { classCode: input.classCode, archivedAt: null },
      },
      select: {
        studentId: true,
        classId: true,
        class: { select: { name: true } },
        student: { select: { id: true, firstName: true, lastInitial: true, gradeLevel: true } },
      },
    });
    if (!enrollment) {
      if (classCodeFailures) classCodeFailures.recordFailure(input.classCode);
      throw invalidStudentCodes();
    }

    await reply.signIn({ studentId: enrollment.studentId, classId: enrollment.classId });
    return {
      auth: {
        kind: 'student',
        student: enrollment.student,
        classId: enrollment.classId,
        className: enrollment.class.name,
      },
    };
  });

  async function currentAuth(userId: string): Promise<PublicAuth> {
    const user = await app.db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, email: true, role: true, displayName: true },
    });
    return { kind: 'user', user };
  }
};
