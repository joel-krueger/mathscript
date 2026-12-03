import type { FastifyPluginAsync } from 'fastify';
import {
  redeemInviteSchema,
  type ParentChild,
  type ParentChildrenResponse,
  type RedeemInviteResponse,
} from '@mathscript/shared';
import type { RateLimitSettings } from '../auth/rate-limits.js';
import { requireRole, userAuth } from '../auth/permissions.js';
import type { PrismaClient } from '../db.js';
import { AppError } from '../errors.js';
import { checkOneTimeCode } from './one-time-codes.js';

// Parent routes (T3.4, T3.5). A parent sees only the children linked to them.

const CHILD_SELECT = {
  id: true,
  firstName: true,
  lastInitial: true,
  gradeLevel: true,
  enrollments: {
    where: { endedAt: null, class: { archivedAt: null } },
    select: { class: { select: { id: true, name: true } } },
  },
} as const;

type ChildRow = {
  id: string;
  firstName: string;
  lastInitial: string;
  gradeLevel: number;
  enrollments: { class: { id: string; name: string } }[];
};

const toParentChild = ({ enrollments, ...rest }: ChildRow): ParentChild => ({
  ...rest,
  classes: enrollments.map((e) => e.class),
});

async function loadChild(db: PrismaClient, studentId: string): Promise<ParentChild> {
  return toParentChild(
    await db.student.findUniqueOrThrow({ where: { id: studentId }, select: CHILD_SELECT }),
  );
}

export interface ParentRoutesOptions {
  rateLimits: RateLimitSettings | false;
}

export const parentRoutes: FastifyPluginAsync<ParentRoutesOptions> = async (app, opts) => {
  const db = app.db;
  const parentOnly = requireRole('parent');
  const redeemLimit = opts.rateLimits
    ? {
        config: {
          rateLimit: { max: opts.rateLimits.adultPerIpPerMinute, timeWindow: '1 minute' },
        },
      }
    : {};

  app.get('/parent/children', { preHandler: parentOnly }, async (request) => {
    const { user } = userAuth(request);
    const links = await db.parentStudent.findMany({
      where: { parentUserId: user.id },
      select: { student: { select: CHILD_SELECT } },
      orderBy: { createdAt: 'asc' },
    });
    return {
      children: links.map((l) => toParentChild(l.student)),
    } satisfies ParentChildrenResponse;
  });

  /** Single use: a conditional update claims the invite, so two parents can't both redeem it. */
  app.post(
    '/parent/invites/redeem',
    { preHandler: parentOnly, ...redeemLimit },
    async (request, reply) => {
      const { user } = userAuth(request);
      const { code } = redeemInviteSchema.parse(request.body);
      const studentId = await db.$transaction(async (tx) => {
        const invite = await tx.parentInvite.findUnique({ where: { code } });
        checkOneTimeCode(invite, 'invite');
        const linked = await tx.parentStudent.count({
          where: { parentUserId: user.id, studentId: invite.studentId },
        });
        if (linked) {
          // Leave the invite unused so it can still go to another parent.
          throw new AppError(409, 'ALREADY_LINKED', 'This child is already on your account', {
            field: 'code',
          });
        }
        const claimed = await tx.parentInvite.updateMany({
          where: { id: invite.id, redeemedAt: null, expiresAt: { gt: new Date() } },
          data: { redeemedAt: new Date(), redeemedByUserId: user.id },
        });
        if (claimed.count !== 1) checkOneTimeCode({ ...invite, redeemedAt: new Date() }, 'invite');
        await tx.parentStudent.create({
          data: { parentUserId: user.id, studentId: invite.studentId },
        });
        return invite.studentId;
      });
      reply.status(201);
      return { child: await loadChild(db, studentId) } satisfies RedeemInviteResponse;
    },
  );
};
