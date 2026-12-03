import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import {
  VERIFICATION_TTL_MINUTES,
  adminDeletionRequestSchema,
  adminUserLookupSchema,
  deletionConfirmSchema,
  maskEmail,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  type AdminUserLookupResponse,
  type DeletionCodeResponse,
} from '@mathscript/shared';
import { z } from 'zod';
import { hashPassword } from '../auth/password.js';
import { requireRole, userAuth } from '../auth/permissions.js';
import type { RateLimitSettings } from '../auth/rate-limits.js';
import {
  consumeDeletionCode,
  consumeResetToken,
  hashId,
  issueDeletionCode,
  issueResetToken,
  type CodeCheck,
} from '../auth/verification.js';
import { AppError, forbidden, notFound } from '../errors.js';

// T12.3 password reset and T12.10 data deletion (see docs/privacy.md, "How deletion works").

export interface AccountRoutesOptions {
  rateLimits: RateLimitSettings | false;
}

const codeError = (check: Extract<CodeCheck, { ok: false }>) =>
  check.reason === 'expired'
    ? new AppError(400, 'CODE_EXPIRED', 'That code has expired. Ask for a new one.')
    : new AppError(400, 'CODE_INVALID', 'That code isn’t right. Check the email and try again.');

const idParams = z.object({ studentId: z.uuid() });
const requestParams = z.object({ requestId: z.uuid() });

export const accountRoutes: FastifyPluginAsync<AccountRoutesOptions> = async (app, opts) => {
  const perIp = (max: number) =>
    opts.rateLimits ? { config: { rateLimit: { max, timeWindow: '1 minute' } } } : {};
  const adultIp = perIp(opts.rateLimits ? opts.rateLimits.adultPerIpPerMinute : 0);

  // ---- Password reset ------------------------------------------------------------------------

  // Always 204, so the response doesn't reveal which emails have accounts.
  app.post('/auth/password-reset', adultIp, async (request, reply) => {
    const { email } = passwordResetRequestSchema.parse(request.body);
    const user = await app.db.user.findUnique({ where: { email }, select: { id: true } });
    if (user) {
      const { token } = await issueResetToken(app.db, {
        userId: user.id,
        purpose: 'password_reset',
      });
      const link = `${app.appOrigin}/reset-password?token=${encodeURIComponent(token)}`;
      await app.email.send({
        to: email,
        subject: 'Reset your MathScript password',
        text:
          `Someone asked to reset the password for this MathScript account.\n\n` +
          `To choose a new password, open this link within ${VERIFICATION_TTL_MINUTES} minutes:\n${link}\n\n` +
          `If it wasn't you, ignore this email; your password stays the same.`,
      });
    }
    return reply.status(204).send();
  });

  // Sets the new password and signs the account out everywhere.
  app.post('/auth/password-reset/confirm', adultIp, async (request, reply) => {
    const input = passwordResetConfirmSchema.parse(request.body);
    const userId = await consumeResetToken(app.db, input.token);
    if (!userId) {
      throw new AppError(
        400,
        'RESET_LINK_INVALID',
        'This reset link has expired or was already used. Ask for a new one.',
      );
    }
    const passwordHash = await hashPassword(input.password);
    await app.db.$transaction([
      app.db.user.update({ where: { id: userId }, data: { passwordHash } }),
      app.db.session.deleteMany({ where: { userId } }),
    ]);
    return reply.status(204).send();
  });

  // ---- A parent deletes a linked child's data -------------------------------------------------

  app.post(
    '/students/:studentId/deletion-code',
    { preHandler: requireRole('parent') },
    async (request, reply): Promise<DeletionCodeResponse> => {
      const { studentId } = idParams.parse(request.params);
      const { user } = userAuth(request);
      const student = await linkedChild(app, user.id, studentId);
      const res = await sendDeletionCode(app, {
        userId: user.id,
        studentId,
        requestedByUserId: user.id,
        subject: `Confirm deleting ${student.firstName}’s MathScript data`,
      });
      reply.status(201);
      return res;
    },
  );

  app.post(
    '/students/:studentId/delete',
    { preHandler: requireRole('parent') },
    async (request, reply) => {
      const { studentId } = idParams.parse(request.params);
      const { code } = deletionConfirmSchema.parse(request.body);
      const { user } = userAuth(request);
      await linkedChild(app, user.id, studentId);
      const check = await consumeDeletionCode(
        app.db,
        { userId: user.id, purpose: 'delete_student', studentId, requestedByUserId: user.id },
        code,
      );
      if (!check.ok) throw codeError(check);
      await deleteStudent(app, studentId, { requestedByUserId: user.id, requesterRole: 'parent' });
      return reply.status(204).send();
    },
  );

  // ---- Teachers and parents delete their own accounts ----------------------------------------

  app.post(
    '/me/deletion-code',
    { preHandler: requireRole('teacher', 'parent') },
    async (request, reply): Promise<DeletionCodeResponse> => {
      const { user } = userAuth(request);
      await assertAccountDeletable(app, user.id);
      const res = await sendDeletionCode(app, {
        userId: user.id,
        requestedByUserId: user.id,
        subject: 'Confirm deleting your MathScript account',
      });
      reply.status(201);
      return res;
    },
  );

  app.post(
    '/me/delete',
    { preHandler: requireRole('teacher', 'parent') },
    async (request, reply) => {
      const { code } = deletionConfirmSchema.parse(request.body);
      const { user } = userAuth(request);
      const check = await consumeDeletionCode(
        app.db,
        { userId: user.id, purpose: 'delete_account', requestedByUserId: user.id },
        code,
      );
      if (!check.ok) throw codeError(check);
      await assertAccountDeletable(app, user.id);
      await deleteAccount(app, user.id, { requesterRole: user.role });
      await reply.signOut();
      return reply.status(204).send();
    },
  );

  // ---- Admin support tool: the same verification, started by an admin ------------------------

  app.get(
    '/admin/users',
    { preHandler: requireRole('admin') },
    async (request): Promise<AdminUserLookupResponse> => {
      const { email } = adminUserLookupSchema.parse(request.query);
      const user = await app.db.user.findUnique({
        where: { email },
        select: {
          id: true,
          email: true,
          role: true,
          displayName: true,
          createdAt: true,
          children: {
            select: {
              student: {
                select: { id: true, firstName: true, lastInitial: true, gradeLevel: true },
              },
            },
          },
        },
      });
      request.log.info(
        { adminUserId: userAuth(request).user.id, found: !!user },
        'admin user lookup',
      );
      if (!user) return { user: null };
      return {
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          displayName: user.displayName,
          createdAt: user.createdAt.toISOString(),
          children: user.children.map((c) => c.student),
        },
      };
    },
  );

  app.post(
    '/admin/deletions',
    { preHandler: requireRole('admin') },
    async (request, reply): Promise<DeletionCodeResponse> => {
      const input = adminDeletionRequestSchema.parse(request.body);
      const admin = userAuth(request).user;
      let res: DeletionCodeResponse;
      if (input.target === 'student') {
        const parent = await app.db.user.findUnique({
          where: { id: input.parentUserId },
          select: { role: true },
        });
        if (parent?.role !== 'parent') throw notFound('Parent not found');
        const student = await linkedChild(app, input.parentUserId, input.studentId);
        res = await sendDeletionCode(app, {
          userId: input.parentUserId,
          studentId: input.studentId,
          requestedByUserId: admin.id,
          subject: `Confirm deleting ${student.firstName}’s MathScript data`,
          viaSupport: true,
        });
      } else {
        const target = await app.db.user.findUnique({
          where: { id: input.userId },
          select: { role: true },
        });
        if (!target) throw notFound('Account not found');
        if (target.role === 'admin') throw forbidden('Admin accounts are removed by an operator');
        await assertAccountDeletable(app, input.userId);
        res = await sendDeletionCode(app, {
          userId: input.userId,
          requestedByUserId: admin.id,
          subject: 'Confirm deleting your MathScript account',
          viaSupport: true,
        });
      }
      request.log.info(
        { adminUserId: admin.id, requestId: res.requestId },
        'admin deletion code sent',
      );
      reply.status(201);
      return res;
    },
  );

  app.post(
    '/admin/deletions/:requestId/confirm',
    { preHandler: requireRole('admin') },
    async (request, reply) => {
      const { requestId } = requestParams.parse(request.params);
      const { code } = deletionConfirmSchema.parse(request.body);
      const admin = userAuth(request).user;
      const row = await app.db.verificationCode.findUnique({
        where: { id: requestId },
        select: { purpose: true, requestedByUserId: true },
      });
      if (!row || row.purpose === 'password_reset' || row.requestedByUserId !== admin.id) {
        throw notFound('Deletion request not found');
      }
      const check = await consumeDeletionCode(
        app.db,
        { id: requestId, purpose: row.purpose, requestedByUserId: admin.id },
        code,
      );
      if (!check.ok) throw codeError(check);
      if (check.studentId) {
        await deleteStudent(app, check.studentId, {
          requestedByUserId: check.userId,
          requesterRole: 'parent',
          adminUserId: admin.id,
        });
      } else {
        await assertAccountDeletable(app, check.userId);
        const target = await app.db.user.findUniqueOrThrow({
          where: { id: check.userId },
          select: { role: true },
        });
        await deleteAccount(app, check.userId, {
          requesterRole: target.role,
          adminUserId: admin.id,
        });
      }
      request.log.info({ adminUserId: admin.id, requestId }, 'admin deletion confirmed');
      return reply.status(204).send();
    },
  );
};

async function linkedChild(app: FastifyInstance, parentUserId: string, studentId: string) {
  const link = await app.db.parentStudent.findUnique({
    where: { parentUserId_studentId: { parentUserId, studentId } },
    select: { student: { select: { firstName: true } } },
  });
  if (!link) throw forbidden();
  return link.student;
}

async function sendDeletionCode(
  app: FastifyInstance,
  opts: {
    userId: string;
    studentId?: string;
    requestedByUserId: string;
    subject: string;
    viaSupport?: boolean;
  },
): Promise<DeletionCodeResponse> {
  const user = await app.db.user.findUniqueOrThrow({
    where: { id: opts.userId },
    select: { email: true },
  });
  const issued = await issueDeletionCode(app.db, {
    userId: opts.userId,
    purpose: opts.studentId ? 'delete_student' : 'delete_account',
    studentId: opts.studentId,
    requestedByUserId: opts.requestedByUserId,
  });
  const what = opts.studentId ? 'your child’s data' : 'your account';
  const next = opts.viaSupport
    ? 'If you asked MathScript support to do this, read this code to them'
    : 'To confirm, enter this code in MathScript';
  await app.email.send({
    to: user.email,
    subject: opts.subject,
    text:
      `We got a request to permanently delete ${what} from MathScript.\n\n` +
      `${next} within ${VERIFICATION_TTL_MINUTES} minutes:\n\n    ${issued.code}\n\n` +
      `Deleting can't be undone. If you didn't ask for this, ignore this email and nothing will be deleted.`,
  });
  return {
    requestId: issued.id,
    sentTo: maskEmail(user.email),
    expiresAt: issued.expiresAt.toISOString(),
  };
}

/**
 * A teacher can't leave students without a teacher: deleting is blocked while they are the only
 * teacher of a class that still has students. They can add a co-teacher or move the students first.
 */
async function assertAccountDeletable(app: FastifyInstance, userId: string): Promise<void> {
  const soleClasses = await app.db.class.count({
    where: {
      teachers: { some: { userId }, every: { userId } },
      enrollments: { some: { endedAt: null } },
    },
  });
  if (soleClasses > 0) {
    throw new AppError(
      409,
      'ACCOUNT_HAS_STUDENTS',
      'You’re the only teacher of a class that still has students. Add a co-teacher or remove the students first.',
      { classes: soleClasses },
    );
  }
}

interface LogOptions {
  requestedByUserId?: string;
  requesterRole: string;
  adminUserId?: string;
}

/**
 * Deletes every row about a student in one transaction. All student tables cascade from `students`
 * (enrollments, parent links, invites, transfer codes, skill state, worksheets → items → attempts,
 * flags, sessions, verification codes); the test checks every table with a student_id column.
 */
export async function deleteStudent(app: FastifyInstance, studentId: string, log: LogOptions) {
  await app.db.$transaction([
    app.db.student.delete({ where: { id: studentId } }),
    app.db.deletionLog.create({
      data: {
        subject: 'student',
        subjectIdHash: hashId(studentId),
        requestedByUserId: log.requestedByUserId ?? null,
        requesterRole: log.requesterRole,
        adminUserId: log.adminUserId ?? null,
      },
    }),
  ]);
}

/**
 * Deletes an adult account. Their sessions, class memberships, parent links, invites and codes go
 * with it; worksheets they made and answers they recorded stay with the student, with the creator
 * cleared. Linked children's data is not deleted; a parent deletes that first, separately.
 */
async function deleteAccount(app: FastifyInstance, userId: string, log: LogOptions) {
  await app.db.$transaction([
    app.db.user.delete({ where: { id: userId } }),
    app.db.deletionLog.create({
      data: {
        subject: 'account',
        subjectIdHash: hashId(userId),
        requestedByUserId: null,
        requesterRole: log.requesterRole,
        adminUserId: log.adminUserId ?? null,
      },
    }),
  ]);
}
