import type { FastifyPluginAsync } from 'fastify';
import {
  MAX_GRADE,
  addStudentSchema,
  bulkAddStudentsSchema,
  BULK_MAX_STUDENTS,
  createClassSchema,
  moveStudentSchema,
  newYearSchema,
  parseRosterLines,
  redeemTransferSchema,
  updateClassSchema,
  updateStudentSchema,
  type BulkAddResponse,
  type ClassResponse,
  type ClassSummary,
  type ClassesResponse,
  type IssuedCode,
  type RosterResponse,
  type RosterStudent,
  type StudentResponse,
} from '@mathscript/shared';
import type { RateLimitSettings } from '../auth/rate-limits.js';
import { canManageClass, requireClassManager, requireRole, userAuth } from '../auth/permissions.js';
import {
  codeExpiry,
  isUniqueViolation,
  randomClassCode,
  randomInviteCode,
  randomStudentCode,
  withFreshCode,
} from '../codes.js';
import type { PrismaClient } from '../db.js';
import { AppError, badRequest, forbidden, notFound } from '../errors.js';
import { checkOneTimeCode } from './one-time-codes.js';

// Phase 3 class and roster routes. Every route below `/classes/:classId` requires
// `requireClassManager` (a teacher of the class, or an admin). Students are never deleted here:
// removing one ends their enrollment, and their history stays.

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
type Db = PrismaClient | Tx;

const CLASS_SELECT = {
  id: true,
  name: true,
  gradeLevel: true,
  classCode: true,
  timezone: true,
  createdAt: true,
  archivedAt: true,
  _count: { select: { enrollments: { where: { endedAt: null } } } },
} as const;

type ClassRow = {
  id: string;
  name: string;
  gradeLevel: number;
  classCode: string;
  timezone: string;
  createdAt: Date;
  archivedAt: Date | null;
  _count: { enrollments: number };
};

function toClassSummary({ _count, createdAt, archivedAt, ...rest }: ClassRow): ClassSummary {
  return {
    ...rest,
    createdAt: createdAt.toISOString(),
    archivedAt: archivedAt?.toISOString() ?? null,
    studentCount: _count.enrollments,
  };
}

const ENROLLMENT_SELECT = {
  studentCode: true,
  enrolledAt: true,
  student: {
    select: {
      id: true,
      firstName: true,
      lastInitial: true,
      gradeLevel: true,
      _count: { select: { parents: true } },
    },
  },
} as const;

type EnrollmentRow = {
  studentCode: string;
  enrolledAt: Date;
  student: {
    id: string;
    firstName: string;
    lastInitial: string;
    gradeLevel: number;
    _count: { parents: number };
  };
};

function toRosterStudent({ studentCode, enrolledAt, student }: EnrollmentRow): RosterStudent {
  const { _count, ...rest } = student;
  return {
    ...rest,
    studentCode,
    enrolledAt: enrolledAt.toISOString(),
    parentCount: _count.parents,
  };
}

const byName = (a: RosterStudent, b: RosterStudent) =>
  a.firstName.localeCompare(b.firstName) || a.lastInitial.localeCompare(b.lastInitial);

const STUDENT_CODE_KEY = 'enrollments_active_class_student_code_key';
const CLASS_CODE_KEY = 'classes_class_code_key';
const INVITE_CODE_KEY = 'parent_invites_code_key';
const TRANSFER_CODE_KEY = 'transfer_codes_code_key';

const studentCodeTaken = () =>
  new AppError(409, 'STUDENT_CODE_TAKEN', 'Another student in this class has that code', {
    field: 'studentCode',
  });

export interface ClassRoutesOptions {
  rateLimits: RateLimitSettings | false;
}

export const classRoutes: FastifyPluginAsync<ClassRoutesOptions> = async (app, opts) => {
  const db = app.db;
  const manager = { preHandler: requireClassManager() };
  const redeemLimit = opts.rateLimits
    ? {
        config: {
          rateLimit: { max: opts.rateLimits.adultPerIpPerMinute, timeWindow: '1 minute' },
        },
      }
    : {};

  async function getClass(classId: string, tx: Db = db): Promise<ClassRow> {
    // requireClassManager already confirmed access; only an admin can reach a missing class.
    const cls = await tx.class.findUnique({ where: { id: classId }, select: CLASS_SELECT });
    if (!cls) throw notFound('Class not found');
    return cls;
  }

  /** Roster changes aren't allowed in archived classes (students can't sign in there). */
  async function getOpenClass(classId: string, tx: Db = db): Promise<ClassRow> {
    const cls = await getClass(classId, tx);
    if (cls.archivedAt) {
      throw new AppError(409, 'CLASS_ARCHIVED', 'This class is archived, so its roster is locked');
    }
    return cls;
  }

  async function activeEnrollment(classId: string, studentId: string, tx: Db = db) {
    const enrollment = await tx.enrollment.findFirst({
      where: { classId, studentId, endedAt: null },
      select: { id: true, ...ENROLLMENT_SELECT },
    });
    if (!enrollment) {
      throw new AppError(404, 'STUDENT_NOT_IN_CLASS', 'That student isn’t in this class');
    }
    return enrollment;
  }

  async function takenCodes(classId: string, tx: Db = db): Promise<Set<string>> {
    const rows = await tx.enrollment.findMany({
      where: { classId, endedAt: null },
      select: { studentCode: true },
    });
    return new Set(rows.map((r) => r.studentCode));
  }

  /** Student sessions end when their sign-in codes change or they leave the class. */
  const endStudentSessions = (studentId: string, classId: string, tx: Db = db) =>
    tx.session.deleteMany({ where: { studentId, classId } });

  const params = (request: { params: unknown }) =>
    request.params as { classId: string; studentId: string };

  // ---------------------------------------------------------------------------------------------
  // T3.1 Classes
  // ---------------------------------------------------------------------------------------------

  /** The teacher's classes, active first (newest first), then archived. */
  app.get('/classes', { preHandler: requireRole('teacher') }, async (request) => {
    const { user } = userAuth(request);
    const rows = await db.class.findMany({
      where: { teachers: { some: { userId: user.id } } },
      select: CLASS_SELECT,
      orderBy: [{ archivedAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
    });
    return { classes: rows.map(toClassSummary) } satisfies ClassesResponse;
  });

  app.post('/classes', { preHandler: requireRole('teacher') }, async (request, reply) => {
    const { user } = userAuth(request);
    const input = createClassSchema.parse(request.body);
    const created = await withFreshCode(CLASS_CODE_KEY, () =>
      db.class.create({
        data: {
          ...input,
          classCode: randomClassCode(),
          teachers: { create: { userId: user.id } },
        },
        select: CLASS_SELECT,
      }),
    );
    reply.status(201);
    return { class: toClassSummary(created) } satisfies ClassResponse;
  });

  app.get('/classes/:classId', manager, async (request) => {
    return {
      class: toClassSummary(await getClass(params(request).classId)),
    } satisfies ClassResponse;
  });

  app.patch('/classes/:classId', manager, async (request) => {
    const input = updateClassSchema.parse(request.body);
    const updated = await db.class.update({
      where: { id: params(request).classId },
      data: input,
      select: CLASS_SELECT,
    });
    return { class: toClassSummary(updated) } satisfies ClassResponse;
  });

  /** Archiving locks the roster and signs students out; teachers keep read access to history. */
  app.post('/classes/:classId/archive', manager, async (request) => {
    const { classId } = params(request);
    const updated = await db.$transaction(async (tx) => {
      await getOpenClass(classId, tx);
      await tx.session.deleteMany({ where: { classId } });
      return tx.class.update({
        where: { id: classId },
        data: { archivedAt: new Date() },
        select: CLASS_SELECT,
      });
    });
    return { class: toClassSummary(updated) } satisfies ClassResponse;
  });

  // T3.11: a new class code; every student session for the class ends.
  app.post('/classes/:classId/regenerate-code', manager, async (request) => {
    const { classId } = params(request);
    await getOpenClass(classId);
    const updated = await withFreshCode(CLASS_CODE_KEY, () =>
      db.$transaction(async (tx) => {
        await tx.session.deleteMany({ where: { classId } });
        return tx.class.update({
          where: { id: classId },
          data: { classCode: randomClassCode() },
          select: CLASS_SELECT,
        });
      }),
    );
    return { class: toClassSummary(updated) } satisfies ClassResponse;
  });

  // ---------------------------------------------------------------------------------------------
  // T3.2, T3.3, T3.5 Roster
  // ---------------------------------------------------------------------------------------------

  app.get('/classes/:classId/students', manager, async (request) => {
    const rows = await db.enrollment.findMany({
      where: { classId: params(request).classId, endedAt: null },
      select: ENROLLMENT_SELECT,
    });
    return { students: rows.map(toRosterStudent).sort(byName) } satisfies RosterResponse;
  });

  app.post('/classes/:classId/students', manager, async (request, reply) => {
    const { classId } = params(request);
    const input = addStudentSchema.parse(request.body);
    const cls = await getOpenClass(classId);
    const create = () =>
      db.$transaction(async (tx) => {
        const studentCode = input.studentCode ?? randomStudentCode(await takenCodes(classId, tx));
        const student = await tx.student.create({
          data: {
            firstName: input.firstName,
            lastInitial: input.lastInitial,
            gradeLevel: input.gradeLevel ?? cls.gradeLevel,
          },
          select: { id: true },
        });
        return tx.enrollment.create({
          data: { classId, studentId: student.id, studentCode },
          select: ENROLLMENT_SELECT,
        });
      });
    try {
      // A teacher-chosen code that's taken is an error; a generated one that raced is retried.
      const row = input.studentCode
        ? await create()
        : await withFreshCode(STUDENT_CODE_KEY, create);
      reply.status(201);
      return { student: toRosterStudent(row) } satisfies StudentResponse;
    } catch (err) {
      if (isUniqueViolation(err, STUDENT_CODE_KEY)) throw studentCodeTaken();
      throw err;
    }
  });

  // T3.3: all or nothing, in one transaction.
  app.post('/classes/:classId/students/bulk', manager, async (request, reply) => {
    const { classId } = params(request);
    const input = bulkAddStudentsSchema.parse(request.body);
    const { names, errors } = parseRosterLines(input.names);
    if (errors.length) {
      throw new AppError(400, 'INVALID_ROSTER', 'Some lines need fixing', { lines: errors });
    }
    if (names.length === 0) throw badRequest('Paste at least one name');
    if (names.length > BULK_MAX_STUDENTS) {
      throw badRequest(`Add at most ${BULK_MAX_STUDENTS} students at a time`);
    }
    const cls = await getOpenClass(classId);
    const rows = await withFreshCode(STUDENT_CODE_KEY, () =>
      db.$transaction(async (tx) => {
        const taken = await takenCodes(classId, tx);
        const created: EnrollmentRow[] = [];
        for (const name of names) {
          const studentCode = randomStudentCode(taken);
          taken.add(studentCode);
          const student = await tx.student.create({
            data: { ...name, gradeLevel: cls.gradeLevel },
            select: { id: true },
          });
          created.push(
            await tx.enrollment.create({
              data: { classId, studentId: student.id, studentCode },
              select: ENROLLMENT_SELECT,
            }),
          );
        }
        return created;
      }),
    );
    reply.status(201);
    return { students: rows.map(toRosterStudent) } satisfies BulkAddResponse;
  });

  app.patch('/classes/:classId/students/:studentId', manager, async (request) => {
    const { classId, studentId } = params(request);
    const input = updateStudentSchema.parse(request.body);
    await getOpenClass(classId);
    try {
      const row = await db.$transaction(async (tx) => {
        const enrollment = await activeEnrollment(classId, studentId, tx);
        const { studentCode, ...studentFields } = input;
        if (Object.keys(studentFields).length) {
          await tx.student.update({ where: { id: studentId }, data: studentFields });
        }
        if (studentCode && studentCode !== enrollment.studentCode) {
          await tx.enrollment.update({ where: { id: enrollment.id }, data: { studentCode } });
          await endStudentSessions(studentId, classId, tx);
        }
        return activeEnrollment(classId, studentId, tx);
      });
      return { student: toRosterStudent(row) } satisfies StudentResponse;
    } catch (err) {
      if (isUniqueViolation(err, STUDENT_CODE_KEY)) throw studentCodeTaken();
      throw err;
    }
  });

  // T3.11: one student's new code; only that student's sessions in this class end.
  app.post('/classes/:classId/students/:studentId/regenerate-code', manager, async (request) => {
    const { classId, studentId } = params(request);
    await getOpenClass(classId);
    const row = await withFreshCode(STUDENT_CODE_KEY, () =>
      db.$transaction(async (tx) => {
        const enrollment = await activeEnrollment(classId, studentId, tx);
        const studentCode = randomStudentCode(await takenCodes(classId, tx));
        await tx.enrollment.update({ where: { id: enrollment.id }, data: { studentCode } });
        await endStudentSessions(studentId, classId, tx);
        return activeEnrollment(classId, studentId, tx);
      }),
    );
    return { student: toRosterStudent(row) } satisfies StudentResponse;
  });

  /** Removing ends the enrollment. The student record and all history stay. */
  app.delete('/classes/:classId/students/:studentId', manager, async (request, reply) => {
    const { classId, studentId } = params(request);
    await getOpenClass(classId);
    await db.$transaction(async (tx) => {
      const enrollment = await activeEnrollment(classId, studentId, tx);
      await tx.enrollment.update({ where: { id: enrollment.id }, data: { endedAt: new Date() } });
      await endStudentSessions(studentId, classId, tx);
    });
    return reply.status(204).send();
  });

  // ---------------------------------------------------------------------------------------------
  // T3.4 Parent invites (redeemed in routes/parents.ts)
  // ---------------------------------------------------------------------------------------------

  app.post(
    '/classes/:classId/students/:studentId/parent-invites',
    manager,
    async (request, reply) => {
      const { classId, studentId } = params(request);
      const { user } = userAuth(request);
      await activeEnrollment(classId, studentId);
      const invite = await withFreshCode(INVITE_CODE_KEY, () =>
        db.parentInvite.create({
          data: {
            studentId,
            code: randomInviteCode(),
            createdByUserId: user.id,
            expiresAt: codeExpiry(),
          },
          select: { code: true, expiresAt: true },
        }),
      );
      reply.status(201);
      return { code: invite.code, expiresAt: invite.expiresAt.toISOString() } satisfies IssuedCode;
    },
  );

  // ---------------------------------------------------------------------------------------------
  // T3.10 Moving students between classes and years
  // ---------------------------------------------------------------------------------------------

  /** Within one teacher: end the enrollment here and enroll in another of their classes. */
  app.post('/classes/:classId/students/:studentId/move', manager, async (request) => {
    const { classId, studentId } = params(request);
    const { toClassId } = moveStudentSchema.parse(request.body);
    if (toClassId === classId) throw badRequest('The student is already in this class');
    if (!(await canManageClass(db, request.auth, toClassId))) throw forbidden();
    await getOpenClass(classId);
    const row = await withFreshCode(STUDENT_CODE_KEY, () =>
      db.$transaction(async (tx) => {
        await getOpenClass(toClassId, tx);
        const from = await activeEnrollment(classId, studentId, tx);
        const created = await enrollInto(tx, toClassId, studentId, from.studentCode);
        await tx.enrollment.update({ where: { id: from.id }, data: { endedAt: new Date() } });
        await endStudentSessions(studentId, classId, tx);
        return created;
      }),
    );
    return { student: toRosterStudent(row) } satisfies StudentResponse;
  });

  /** To another teacher: issue a one-time code the new teacher redeems. */
  app.post(
    '/classes/:classId/students/:studentId/transfer-codes',
    manager,
    async (request, reply) => {
      const { classId, studentId } = params(request);
      const { user } = userAuth(request);
      await activeEnrollment(classId, studentId);
      const transfer = await withFreshCode(TRANSFER_CODE_KEY, () =>
        db.transferCode.create({
          data: {
            studentId,
            code: randomInviteCode(),
            createdByUserId: user.id,
            expiresAt: codeExpiry(),
          },
          select: { code: true, expiresAt: true },
        }),
      );
      reply.status(201);
      return {
        code: transfer.code,
        expiresAt: transfer.expiresAt.toISOString(),
      } satisfies IssuedCode;
    },
  );

  /**
   * The new teacher redeems a transfer code into this class. The student's enrollments in the
   * issuing teacher's classes end; skill state, attempts, and parent links stay with the student.
   */
  app.post(
    '/classes/:classId/transfers/redeem',
    { ...manager, ...redeemLimit },
    async (request, reply) => {
      const { classId } = params(request);
      const { user } = userAuth(request);
      const { code } = redeemTransferSchema.parse(request.body);
      await getOpenClass(classId);
      const row = await withFreshCode(STUDENT_CODE_KEY, () =>
        db.$transaction(async (tx) => {
          const transfer = await tx.transferCode.findUnique({ where: { code } });
          checkOneTimeCode(transfer, 'transfer');
          const already = await tx.enrollment.count({
            where: { classId, studentId: transfer.studentId, endedAt: null },
          });
          if (already) {
            throw new AppError(409, 'ALREADY_ENROLLED', 'That student is already in this class');
          }
          // Conditional update: only one redemption can win, even when two race.
          const claimed = await tx.transferCode.updateMany({
            where: { id: transfer.id, redeemedAt: null, expiresAt: { gt: new Date() } },
            data: { redeemedAt: new Date(), redeemedByUserId: user.id },
          });
          if (claimed.count !== 1)
            checkOneTimeCode({ ...transfer, redeemedAt: new Date() }, 'transfer');

          const old = await tx.enrollment.findMany({
            where: {
              studentId: transfer.studentId,
              endedAt: null,
              class: { teachers: { some: { userId: transfer.createdByUserId } } },
            },
            select: { id: true, classId: true, studentCode: true },
          });
          const created = await enrollInto(tx, classId, transfer.studentId, old[0]?.studentCode);
          await tx.enrollment.updateMany({
            where: { id: { in: old.map((e) => e.id) } },
            data: { endedAt: new Date() },
          });
          await tx.session.deleteMany({
            where: { studentId: transfer.studentId, classId: { in: old.map((e) => e.classId) } },
          });
          return created;
        }),
      );
      reply.status(201);
      return { student: toRosterStudent(row) } satisfies StudentResponse;
    },
  );

  /**
   * New school year: a new class (new code, grade + 1) with the same teachers and students
   * (same student codes). The old class is archived and its enrollments end, so access follows
   * the new class only.
   */
  app.post('/classes/:classId/new-year', manager, async (request, reply) => {
    const { classId } = params(request);
    const input = newYearSchema.parse(request.body ?? {});
    const old = await getOpenClass(classId);
    if (old.gradeLevel >= MAX_GRADE) {
      throw new AppError(409, 'LAST_GRADE', 'Grade 8 is the last grade MathScript covers');
    }
    const created = await withFreshCode(CLASS_CODE_KEY, () =>
      db.$transaction(async (tx) => {
        const teachers = await tx.classTeacher.findMany({
          where: { classId },
          select: { userId: true },
        });
        const enrollments = await tx.enrollment.findMany({
          where: { classId, endedAt: null },
          select: { id: true, studentId: true, studentCode: true },
        });
        const next = await tx.class.create({
          data: {
            name: input.name ?? old.name,
            gradeLevel: old.gradeLevel + 1,
            timezone: old.timezone,
            classCode: randomClassCode(),
            teachers: { createMany: { data: teachers } },
          },
          select: { id: true },
        });
        const now = new Date();
        await tx.enrollment.updateMany({
          where: { id: { in: enrollments.map((e) => e.id) } },
          data: { endedAt: now },
        });
        await tx.enrollment.createMany({
          data: enrollments.map((e) => ({
            classId: next.id,
            studentId: e.studentId,
            studentCode: e.studentCode,
          })),
        });
        const studentIds = enrollments.map((e) => e.studentId);
        await tx.student.updateMany({
          where: { id: { in: studentIds }, gradeLevel: { lt: MAX_GRADE } },
          data: { gradeLevel: { increment: 1 } },
        });
        await tx.session.deleteMany({ where: { classId } });
        await tx.class.update({ where: { id: classId }, data: { archivedAt: now } });
        return tx.class.findUniqueOrThrow({ where: { id: next.id }, select: CLASS_SELECT });
      }),
    );
    reply.status(201);
    return { class: toClassSummary(created) } satisfies ClassResponse;
  });
};

/** Enrolls a student, keeping `preferredCode` if it's free in the target class. */
async function enrollInto(
  tx: Tx,
  classId: string,
  studentId: string,
  preferredCode: string | undefined,
): Promise<EnrollmentRow> {
  const taken = new Set(
    (
      await tx.enrollment.findMany({
        where: { classId, endedAt: null },
        select: { studentCode: true, studentId: true },
      })
    ).map((r) => {
      if (r.studentId === studentId) {
        throw new AppError(409, 'ALREADY_ENROLLED', 'That student is already in that class');
      }
      return r.studentCode;
    }),
  );
  const studentCode =
    preferredCode && !taken.has(preferredCode) ? preferredCode : randomStudentCode(taken);
  return tx.enrollment.create({
    data: { classId, studentId, studentCode },
    select: ENROLLMENT_SELECT,
  });
}
