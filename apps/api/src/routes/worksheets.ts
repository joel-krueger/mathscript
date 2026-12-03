import type { FastifyPluginAsync } from 'fastify';
import {
  createWorksheetSchema,
  submitAnswerSchema,
  type Assignment,
  type ClassAssignmentsResponse,
  type CreateWorksheetsResponse,
  type PracticeResponse,
  type PromptPartJson,
  type StudentWorksheetResponse,
  type StudentWorksheetsResponse,
  type SubmitAnswerResponse,
  type WorksheetCompletionSummary,
  type WorksheetReviewResponse,
} from '@mathscript/shared';
import {
  canAccessStudent,
  canManageClass,
  requireClassManager,
  requireRole,
  requireStudent,
  studentAuth,
  userAuth,
} from '../auth/permissions.js';
import { AppError, forbidden, notFound } from '../errors.js';
import { recordAttemptIn, studentTimeZone } from '../mastery/record-attempt.js';
import {
  applyPlacement,
  assignWorksheets,
  createPlacementWorksheet,
  createPracticeWorksheet,
} from '../worksheets/service.js';
import {
  REVIEW_SELECT,
  WORKSHEET_SELECT,
  completionSummary,
  toReviewWorksheet,
  toStudentItem,
  toSummary,
  type WorksheetRow,
} from '../worksheets/views.js';

// Phase 7 worksheet routes. Students reach only their own worksheets under /me; adults reach a
// worksheet through access to its student (T2.6).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPEN = ['assigned', 'in_progress'] as const;

export const worksheetRoutes: FastifyPluginAsync = async (app) => {
  const db = app.db;

  async function loadWorksheet(
    id: string,
  ): Promise<
    WorksheetRow & { classId: string | null; batchId: string | null; createdByRole: string }
  > {
    if (!UUID.test(id)) throw notFound('Worksheet not found');
    const ws = await db.worksheet.findUnique({ where: { id }, select: WORKSHEET_SELECT });
    if (!ws) throw notFound('Worksheet not found');
    return ws;
  }

  /** The signed-in student's worksheet; cancelled ones are gone from their point of view. */
  async function ownWorksheet(request: Parameters<typeof studentAuth>[0], id: string) {
    const { student } = studentAuth(request);
    const ws = await loadWorksheet(id);
    if (ws.studentId !== student.id || ws.status === 'cancelled')
      throw notFound('Worksheet not found');
    return ws;
  }

  const studentView = (ws: WorksheetRow): StudentWorksheetResponse['worksheet'] => ({
    ...toSummary(ws),
    items: ws.items.map(toStudentItem),
  });

  async function classTimeZone(classId: string) {
    const cls = await db.class.findUnique({ where: { id: classId }, select: { timezone: true } });
    return cls?.timezone ?? 'UTC';
  }

  // -------------------------------------------------------------------------------------------
  // Students
  // -------------------------------------------------------------------------------------------

  /** T7.7: assigned and in-progress worksheets from adults, soonest due first. */
  app.get('/me/worksheets', { preHandler: requireStudent }, async (request) => {
    const { student } = studentAuth(request);
    const rows = await db.worksheet.findMany({
      where: {
        studentId: student.id,
        status: { in: [...OPEN] },
        // Teacher-assigned work; a child's own practice sits behind the Practice button and a
        // parent's paper practice stays at home.
        createdByRole: 'teacher',
      },
      select: WORKSHEET_SELECT,
      orderBy: [{ dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
    });
    return { worksheets: rows.map(toSummary) } satisfies StudentWorksheetsResponse;
  });

  /** T7.4: a worksheet without answers or explanations. */
  app.get('/me/worksheets/:worksheetId', { preHandler: requireStudent }, async (request) => {
    const { worksheetId } = request.params as { worksheetId: string };
    return {
      worksheet: studentView(await ownWorksheet(request, worksheetId)),
    } satisfies StudentWorksheetResponse;
  });

  /** T7.5: answer one item. One attempt per item; an unreadable answer can be retyped. */
  app.post(
    '/me/worksheets/:worksheetId/items/:itemId/answer',
    { preHandler: requireStudent },
    async (request) => {
      const { worksheetId, itemId } = request.params as { worksheetId: string; itemId: string };
      const { student } = studentAuth(request);
      // The hot path (T12.4): one query for just what checking and recording an answer needs.
      const ws = UUID.test(worksheetId)
        ? await db.worksheet.findUnique({
            where: { id: worksheetId },
            select: {
              id: true,
              studentId: true,
              mode: true,
              status: true,
              source: true,
              createdByRole: true,
              class: { select: { timezone: true } },
              items: {
                select: {
                  id: true,
                  skillId: true,
                  isReview: true,
                  problemJson: true,
                  attempt: { select: { id: true } },
                },
              },
            },
          })
        : null;
      if (!ws || ws.studentId !== student.id || ws.status === 'cancelled')
        throw notFound('Worksheet not found');
      if (ws.mode !== 'interactive')
        throw new AppError(409, 'PAPER_WORKSHEET', 'This worksheet is done on paper');
      if (ws.status === 'completed')
        throw new AppError(409, 'WORKSHEET_COMPLETED', 'This worksheet is finished');
      const item = ws.items.find((i) => i.id === itemId);
      if (!item) throw notFound('Problem not found');
      if (item.attempt)
        throw new AppError(409, 'ALREADY_ANSWERED', 'This problem has already been answered');

      const input = submitAnswerSchema.parse(request.body);
      const timeZone = ws.class?.timezone ?? (await studentTimeZone(db, student.id));
      const res = await recordAttemptIn(
        db,
        { item, worksheet: ws, timeZone },
        {
          itemId,
          response: { kind: 'typed', value: input.response },
          timeMs: input.timeMs ?? null,
          source: 'interactive',
        },
      );
      if (res.result === 'invalid') return res satisfies SubmitAnswerResponse;
      if (ws.status === 'assigned') {
        await db.worksheet.updateMany({
          where: { id: ws.id, status: 'assigned' },
          data: { status: 'in_progress' },
        });
      }
      const remaining = ws.items.filter((i) => !i.attempt && i.id !== itemId).length;
      return {
        result: 'recorded',
        isCorrect: res.isCorrect,
        ...(res.message ? { message: res.message } : {}),
        correctAnswer: res.correctAnswer,
        explanation: res.explanation as PromptPartJson[] | null,
        showLesson: res.showLesson,
        remaining,
      } satisfies SubmitAnswerResponse;
    },
  );

  /** T7.6: finish a worksheet (every item answered) and get the summary. Idempotent. */
  app.post(
    '/me/worksheets/:worksheetId/complete',
    { preHandler: requireStudent },
    async (request) => {
      const { worksheetId } = request.params as { worksheetId: string };
      const ws = await ownWorksheet(request, worksheetId);
      if (ws.items.some((i) => !i.attempt)) {
        throw new AppError(409, 'WORKSHEET_INCOMPLETE', 'Answer every problem first');
      }
      return complete(ws);
    },
  );

  async function complete(ws: WorksheetRow): Promise<WorksheetCompletionSummary> {
    const now = new Date();
    const firstAnswer = ws.items
      .map((i) => i.attempt?.createdAt.getTime() ?? Infinity)
      .reduce((a, b) => Math.min(a, b), Infinity);
    await db.$transaction(async (tx) => {
      const done = await tx.worksheet.updateMany({
        where: { id: ws.id, status: { in: [...OPEN] } },
        data: { status: 'completed', completedAt: now },
      });
      if (done.count > 0 && ws.source === 'placement')
        await applyPlacement(tx, ws.id, ws.studentId, now);
    });
    const since = new Date(Number.isFinite(firstAnswer) ? firstAnswer : now.getTime());
    const skillIds = [...new Set(ws.items.map((i) => i.skillId))];
    const mastered = await db.studentSkillState.findMany({
      where: {
        studentId: ws.studentId,
        status: 'mastered',
        masteredAt: { gte: since },
        // Placement can master skills that weren't on the worksheet (their prerequisites).
        ...(ws.source === 'placement' ? {} : { skillId: { in: skillIds } }),
      },
      select: { skillId: true, skill: { select: { name: true, grade: true, sortOrder: true } } },
    });
    mastered.sort((a, b) => a.skill.grade - b.skill.grade || a.skill.sortOrder - b.skill.sortOrder);
    return completionSummary(
      ws,
      mastered.map((m) => ({ skillId: m.skillId, name: m.skill.name })),
    );
  }

  /**
   * T7.3b: the Practice button. Placement first (once, unless a teacher re-runs it); then the
   * unfinished practice worksheet, or a new adaptive one.
   */
  app.post('/me/practice', { preHandler: requireStudent }, async (request, reply) => {
    const { student, classId } = studentAuth(request);
    const open = (source: 'placement' | 'adaptive', createdByRole?: 'student') =>
      db.worksheet.findFirst({
        where: {
          studentId: student.id,
          source,
          status: { in: [...OPEN] },
          ...(createdByRole ? { createdByRole } : {}),
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
    const respond = async (kind: PracticeResponse['kind'], id: string, created: boolean) => {
      if (created) reply.status(201);
      return {
        kind,
        created,
        worksheet: studentView(await loadWorksheet(id)),
      } satisfies PracticeResponse;
    };

    const placementDone =
      (await db.worksheet.count({
        where: { studentId: student.id, source: 'placement', status: 'completed' },
      })) > 0;
    if (!placementDone) {
      const pending = await open('placement');
      if (pending) return respond('placement', pending.id, false);
      const placement = await createPlacementWorksheet(db, {
        student,
        classId,
        createdByRole: 'student',
        createdByUserId: null,
      });
      // No placement possible (no active skills near the student's grade): straight to practice.
      if (placement) return respond('placement', placement.id, true);
    }

    const resume = await open('adaptive', 'student');
    if (resume) return respond('practice', resume.id, false);
    const ws = await createPracticeWorksheet(db, {
      student,
      classId,
      timeZone: await classTimeZone(classId),
    });
    if (!ws) throw new AppError(409, 'NOTHING_TO_PRACTICE', 'There’s nothing to practice yet');
    return respond('practice', ws.id, true);
  });

  // -------------------------------------------------------------------------------------------
  // Teachers
  // -------------------------------------------------------------------------------------------

  /** T7.3a/b: assign a worksheet to some or all students of a class, one per student. */
  app.post(
    '/worksheets',
    { preHandler: requireRole('teacher', 'admin') },
    async (request, reply) => {
      const { user } = userAuth(request);
      const input = createWorksheetSchema.parse(request.body);
      if (!(await canManageClass(db, request.auth, input.classId))) throw forbidden();
      const cls = await db.class.findUnique({
        where: { id: input.classId },
        select: { timezone: true, archivedAt: true },
      });
      if (!cls) throw notFound('Class not found');
      if (cls.archivedAt) throw new AppError(409, 'CLASS_ARCHIVED', 'This class is archived');

      // Current students only: students who join later don't receive existing assignments.
      const enrolled = await db.enrollment.findMany({
        where: {
          classId: input.classId,
          endedAt: null,
          ...(input.studentIds ? { studentId: { in: input.studentIds } } : {}),
        },
        select: { student: { select: { id: true, gradeLevel: true } } },
      });
      if (input.studentIds && enrolled.length !== new Set(input.studentIds).size) {
        throw new AppError(
          400,
          'STUDENT_NOT_IN_CLASS',
          'Some of those students aren’t in this class',
          { field: 'studentIds' },
        );
      }
      if (enrolled.length === 0) {
        throw new AppError(400, 'NO_STUDENTS', 'This class has no students yet', {
          field: 'studentIds',
        });
      }

      const result = await assignWorksheets(db, {
        classId: input.classId,
        timeZone: cls.timezone,
        students: enrolled.map((e) => e.student),
        mode: input.mode,
        source: input.source,
        skillIds: input.source === 'skill' ? [...new Set(input.skillIds)] : [],
        count: input.count,
        difficulty: input.difficulty,
        dueAt: input.dueAt ? new Date(input.dueAt) : null,
        createdByUserId: user.id,
      });
      reply.status(201);
      return result satisfies CreateWorksheetsResponse;
    },
  );

  /** T7.7: the class's assignments, newest first, with each student's progress. */
  app.get(
    '/classes/:classId/worksheets',
    { preHandler: requireClassManager() },
    async (request) => {
      const { classId } = request.params as { classId: string };
      const rows = await db.worksheet.findMany({
        where: { classId, batchId: { not: null }, status: { not: 'cancelled' } },
        select: {
          ...WORKSHEET_SELECT,
          student: { select: { id: true, firstName: true, lastInitial: true } },
        },
        orderBy: [{ createdAt: 'desc' }],
      });
      const batches = new Map<string, Assignment>();
      for (const ws of rows) {
        const summary = toSummary(ws);
        let a = batches.get(ws.batchId!);
        if (!a) {
          a = {
            batchId: ws.batchId!,
            mode: ws.mode,
            source: ws.source,
            createdAt: ws.createdAt.toISOString(),
            dueAt: summary.dueAt,
            skills: [],
            itemCount: summary.total,
            worksheets: [],
          };
          batches.set(ws.batchId!, a);
        }
        for (const name of summary.skills) if (!a.skills.includes(name)) a.skills.push(name);
        a.worksheets.push({
          worksheetId: ws.id,
          student: ws.student,
          status: ws.status,
          completedAt: ws.completedAt?.toISOString() ?? null,
          total: summary.total,
          answered: summary.answered,
          correct: summary.correct,
        });
      }
      for (const a of batches.values()) {
        a.worksheets.sort(
          (x, y) =>
            x.student.firstName.localeCompare(y.student.firstName) ||
            x.student.lastInitial.localeCompare(y.student.lastInitial),
        );
      }
      return { assignments: [...batches.values()] } satisfies ClassAssignmentsResponse;
    },
  );

  /** T7.11: one student's worksheet with answers, responses and times. */
  app.get(
    '/worksheets/:worksheetId',
    { preHandler: requireRole('teacher', 'parent', 'admin') },
    async (request) => {
      const { worksheetId } = request.params as { worksheetId: string };
      if (!UUID.test(worksheetId)) throw notFound('Worksheet not found');
      const ws = await db.worksheet.findUnique({
        where: { id: worksheetId },
        select: REVIEW_SELECT,
      });
      if (!ws) throw notFound('Worksheet not found');
      if (!(await canAccessStudent(db, request.auth, ws.studentId))) throw forbidden();
      return { worksheet: toReviewWorksheet(ws) } satisfies WorksheetReviewResponse;
    },
  );

  /** T7.10: cancel one worksheet. Answers already given are kept and still count. */
  app.post(
    '/worksheets/:worksheetId/cancel',
    { preHandler: requireRole('teacher', 'admin') },
    async (request) => {
      const { worksheetId } = request.params as { worksheetId: string };
      const ws = await loadWorksheet(worksheetId);
      if (!(await canAccessStudent(db, request.auth, ws.studentId))) throw forbidden();
      if (ws.status === 'completed')
        throw new AppError(409, 'WORKSHEET_COMPLETED', 'A finished worksheet can’t be cancelled');
      await db.worksheet.updateMany({
        where: { id: ws.id, status: { in: [...OPEN] } },
        data: { status: 'cancelled' },
      });
      return { cancelled: 1 };
    },
  );

  /** T7.10: cancel a whole assignment; finished worksheets stay. */
  app.post(
    '/classes/:classId/assignments/:batchId/cancel',
    { preHandler: requireClassManager() },
    async (request) => {
      const { classId, batchId } = request.params as { classId: string; batchId: string };
      if (!UUID.test(batchId)) throw notFound('Assignment not found');
      const res = await db.worksheet.updateMany({
        where: { classId, batchId, status: { in: [...OPEN] } },
        data: { status: 'cancelled' },
      });
      return { cancelled: res.count };
    },
  );

  /** T6.8: a teacher re-runs placement for a student (shows up in the student's list). */
  app.post(
    '/classes/:classId/students/:studentId/placement',
    { preHandler: requireClassManager() },
    async (request, reply) => {
      const { user } = userAuth(request);
      const { classId, studentId } = request.params as { classId: string; studentId: string };
      const enrollment = UUID.test(studentId)
        ? await db.enrollment.findFirst({
            where: { classId, studentId, endedAt: null },
            select: { student: { select: { id: true, gradeLevel: true } } },
          })
        : null;
      if (!enrollment)
        throw new AppError(404, 'STUDENT_NOT_IN_CLASS', 'That student isn’t in this class');
      const ws = await createPlacementWorksheet(db, {
        student: enrollment.student,
        classId,
        createdByRole: 'teacher',
        createdByUserId: user.id,
      });
      if (!ws)
        throw new AppError(
          409,
          'NOTHING_TO_PLACE',
          'There are no skills near this student’s grade to test yet',
        );
      reply.status(201);
      return { worksheetId: ws.id };
    },
  );
};
