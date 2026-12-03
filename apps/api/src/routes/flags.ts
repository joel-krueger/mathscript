import type { FastifyPluginAsync } from 'fastify';
import { formatAnswer, type AnswerSpec } from '@mathscript/generators';
import {
  flagListQuerySchema,
  resolveFlagSchema,
  type FlagResponse,
  type FlagsResponse,
  type PromptPartJson,
  type TeacherFlag,
} from '@mathscript/shared';
import {
  canAccessStudent,
  requireClassManager,
  requireRole,
  userAuth,
} from '../auth/permissions.js';
import type { UserAuth } from '../auth/types.js';
import type { PrismaClient } from '../db.js';
import { AppError, forbidden, notFound } from '../errors.js';
import { responseText } from '../worksheets/views.js';

// T10.4: teacher flags. A teacher sees flags for the students currently enrolled in their
// classes (the same rule as student access, T2.6). Parents never see flags.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RECENT_WRONG = 5;
const MAX_FLAGS = 200;

type ClassFilter = { id?: string; teachers?: { some: { userId: string } } };

/** The classes whose flags a user may see: a teacher's own; an admin's, any. */
const classesOf = (auth: UserAuth): ClassFilter =>
  auth.user.role === 'admin' ? {} : { teachers: { some: { userId: auth.user.id } } };

const statusWhere = (status: 'open' | 'acknowledged' | 'resolved' | 'unresolved') =>
  status === 'unresolved' ? { not: 'resolved' as const } : status;

const FLAG_SELECT = (classFilter: ClassFilter) =>
  ({
    id: true,
    status: true,
    reason: true,
    note: true,
    createdAt: true,
    resolvedAt: true,
    resolvedBy: { select: { displayName: true } },
    skill: { select: { id: true, name: true } },
    student: {
      select: {
        id: true,
        firstName: true,
        lastInitial: true,
        enrollments: {
          where: { endedAt: null, class: classFilter },
          orderBy: { enrolledAt: 'asc' },
          take: 1,
          select: { class: { select: { id: true, name: true } } },
        },
      },
    },
  }) as const;

async function toTeacherFlags(
  db: PrismaClient,
  rows: Awaited<ReturnType<typeof findFlags>>,
): Promise<TeacherFlag[]> {
  return Promise.all(
    rows.map(async ({ student, ...flag }) => {
      const { enrollments, ...who } = student;
      const wrong = await db.attempt.findMany({
        where: { studentId: student.id, skillId: flag.skill.id, isCorrect: false },
        orderBy: { createdAt: 'desc' },
        take: RECENT_WRONG,
        select: {
          responseJson: true,
          source: true,
          createdAt: true,
          worksheetItem: { select: { problemJson: true } },
        },
      });
      return {
        ...flag,
        createdAt: flag.createdAt.toISOString(),
        resolvedAt: flag.resolvedAt?.toISOString() ?? null,
        student: who,
        // Every listed flag comes from a class filter, so there is an enrollment; an admin
        // looking at a flag of a student who has left sees "no class".
        class: enrollments[0]?.class ?? { id: '', name: 'No current class' },
        recentWrong: wrong.map((a) => {
          const problem = a.worksheetItem.problemJson as {
            prompt: PromptPartJson[];
            answer: AnswerSpec;
          };
          return {
            prompt: problem.prompt,
            response: responseText(a),
            correctAnswer: formatAnswer(problem.answer),
            source: a.source,
            createdAt: a.createdAt.toISOString(),
          };
        }),
      };
    }),
  );
}

function findFlags(
  db: PrismaClient,
  classFilter: ClassFilter,
  status: 'open' | 'acknowledged' | 'resolved' | 'unresolved',
) {
  return db.flag.findMany({
    where: {
      status: statusWhere(status),
      student: { enrollments: { some: { endedAt: null, class: classFilter } } },
    },
    orderBy: { createdAt: 'desc' },
    take: MAX_FLAGS,
    select: FLAG_SELECT(classFilter),
  });
}

export const flagRoutes: FastifyPluginAsync = async (app) => {
  const db = app.db;

  /** Every flag across the teacher's classes: the inbox and the nav badge. */
  app.get('/flags', { preHandler: requireRole('teacher') }, async (request) => {
    const { status } = flagListQuerySchema.parse(request.query);
    const rows = await findFlags(db, classesOf(userAuth(request)), status);
    return { flags: await toTeacherFlags(db, rows) } satisfies FlagsResponse;
  });

  app.get(
    '/classes/:classId/flags',
    { preHandler: [requireRole('teacher', 'admin'), requireClassManager()] },
    async (request) => {
      const { classId } = request.params as { classId: string };
      const { status } = flagListQuerySchema.parse(request.query);
      const rows = await findFlags(db, { id: classId }, status);
      return { flags: await toTeacherFlags(db, rows) } satisfies FlagsResponse;
    },
  );

  /** Loads a flag the user may act on, or throws 404/403. */
  async function flagFor(request: { params: unknown; auth: unknown }, auth: UserAuth) {
    const { id } = request.params as { id: string };
    const flag = UUID.test(id)
      ? await db.flag.findUnique({
          where: { id },
          select: { id: true, studentId: true, status: true },
        })
      : null;
    if (!flag) throw notFound('Flag not found');
    if (!(await canAccessStudent(db, auth, flag.studentId))) throw forbidden();
    return flag;
  }

  async function respond(id: string, auth: UserAuth): Promise<FlagResponse> {
    const classFilter = classesOf(auth);
    const row = await db.flag.findUniqueOrThrow({
      where: { id },
      select: FLAG_SELECT(classFilter),
    });
    const [flag] = await toTeacherFlags(db, [row]);
    return { flag: flag! };
  }

  /** "I've seen it." Idempotent; a resolved flag stays resolved. */
  app.post(
    '/flags/:id/acknowledge',
    { preHandler: requireRole('teacher', 'admin') },
    async (request) => {
      const auth = userAuth(request);
      const flag = await flagFor(request, auth);
      if (flag.status === 'resolved') {
        throw new AppError(409, 'FLAG_RESOLVED', 'This flag is already resolved');
      }
      if (flag.status === 'open') {
        await db.flag.update({ where: { id: flag.id }, data: { status: 'acknowledged' } });
      }
      return respond(flag.id, auth);
    },
  );

  /** Closes the flag, with an optional note. The student can be flagged again later. */
  app.post(
    '/flags/:id/resolve',
    { preHandler: requireRole('teacher', 'admin') },
    async (request) => {
      const auth = userAuth(request);
      const { note } = resolveFlagSchema.parse(request.body ?? {});
      const flag = await flagFor(request, auth);
      if (flag.status === 'resolved') {
        throw new AppError(409, 'FLAG_RESOLVED', 'This flag is already resolved');
      }
      await db.flag.update({
        where: { id: flag.id },
        data: {
          status: 'resolved',
          note: note ?? null,
          resolvedAt: new Date(),
          resolvedByUserId: auth.user.id,
        },
      });
      return respond(flag.id, auth);
    },
  );
};
