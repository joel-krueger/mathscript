import type { FastifyPluginAsync } from 'fastify';
import {
  createChildWorksheetSchema,
  paperResultsSchema,
  worksheetCodeSchema,
  type ChildWorksheetsResponse,
  type CreateWorksheetsResponse,
  type WorksheetBatchResponse,
  type WorksheetLookupResponse,
  type WorksheetReviewResponse,
} from '@mathscript/shared';
import { canAccessStudent, canManageClass, requireRole, userAuth } from '../auth/permissions.js';
import { AppError, conflict, forbidden, notFound } from '../errors.js';
import { recordAttempt } from '../mastery/record-attempt.js';
import { assignWorksheets } from '../worksheets/service.js';
import {
  REVIEW_SELECT,
  WORKSHEET_SELECT,
  toReviewWorksheet,
  toSummary,
} from '../worksheets/views.js';

// Phase 9: paper worksheets. Printing reads the adult review data (answers included, so the
// answer key and the worksheet come from one place); students never reach these routes.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const byStudentName = (
  a: { student: { firstName: string; lastInitial: string } },
  b: { student: { firstName: string; lastInitial: string } },
) =>
  a.student.firstName.localeCompare(b.student.firstName) ||
  a.student.lastInitial.localeCompare(b.student.lastInitial);

export const paperRoutes: FastifyPluginAsync = async (app) => {
  const db = app.db;

  /** T9.1: every worksheet of one class assignment, for batch printing (and batch keys). */
  app.get(
    '/worksheets/batches/:batchId',
    { preHandler: requireRole('teacher', 'admin') },
    async (request) => {
      const { batchId } = request.params as { batchId: string };
      if (!UUID.test(batchId)) throw notFound('Assignment not found');
      const rows = await db.worksheet.findMany({
        where: { batchId, status: { not: 'cancelled' } },
        select: REVIEW_SELECT,
      });
      const classId = rows[0]?.classId;
      if (!classId) throw notFound('Assignment not found');
      if (!(await canManageClass(db, request.auth, classId))) throw forbidden();
      return {
        worksheets: rows.sort(byStudentName).map(toReviewWorksheet),
      } satisfies WorksheetBatchResponse;
    },
  );

  /** T9.3: a parent makes paper practice for their child (never part of a class assignment). */
  app.post(
    '/students/:studentId/worksheets',
    { preHandler: requireRole('parent') },
    async (request, reply) => {
      const { user } = userAuth(request);
      const { studentId } = request.params as { studentId: string };
      if (!(await canAccessStudent(db, request.auth, studentId))) throw forbidden();
      const input = createChildWorksheetSchema.parse(request.body);
      const student = await db.student.findUniqueOrThrow({
        where: { id: studentId },
        select: {
          id: true,
          gradeLevel: true,
          enrollments: {
            where: { endedAt: null },
            select: { class: { select: { timezone: true } } },
            take: 1,
          },
        },
      });
      const result = await assignWorksheets(db, {
        classId: null,
        timeZone: student.enrollments[0]?.class.timezone ?? 'UTC',
        createdByRole: 'parent',
        students: [{ id: student.id, gradeLevel: student.gradeLevel }],
        mode: 'paper',
        source: input.source,
        skillIds: input.source === 'skill' ? [...new Set(input.skillIds)] : [],
        count: input.count,
        difficulty: input.difficulty,
        dueAt: null,
        createdByUserId: user.id,
      });
      reply.status(201);
      return result satisfies CreateWorksheetsResponse;
    },
  );

  /** T9.3: the paper practice a parent made for their child, newest first. */
  app.get(
    '/students/:studentId/worksheets',
    { preHandler: requireRole('parent') },
    async (request) => {
      const { studentId } = request.params as { studentId: string };
      if (!(await canAccessStudent(db, request.auth, studentId))) throw forbidden();
      const rows = await db.worksheet.findMany({
        where: { studentId, createdByRole: 'parent', status: { not: 'cancelled' } },
        select: WORKSHEET_SELECT,
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      return {
        worksheets: rows.map((ws) => ({
          ...toSummary(ws),
          shortCode: ws.shortCode,
          completedAt: ws.completedAt?.toISOString() ?? null,
          createdByRole: ws.createdByRole,
        })),
      } satisfies ChildWorksheetsResponse;
    },
  );

  /** T9.4: find a worksheet by the code printed on it. Unknown and inaccessible look the same. */
  app.get(
    '/worksheets/by-code/:code',
    { preHandler: requireRole('teacher', 'parent', 'admin') },
    async (request) => {
      const parsed = worksheetCodeSchema.safeParse((request.params as { code: string }).code);
      const notThere = () =>
        new AppError(404, 'WORKSHEET_NOT_FOUND', 'No worksheet with that code', { field: 'code' });
      if (!parsed.success) throw notThere();
      const ws = await db.worksheet.findUnique({
        where: { shortCode: parsed.data },
        select: { id: true, studentId: true, status: true },
      });
      if (!ws || ws.status === 'cancelled') throw notThere();
      if (!(await canAccessStudent(db, request.auth, ws.studentId))) throw notThere();
      return { worksheetId: ws.id } satisfies WorksheetLookupResponse;
    },
  );

  /**
   * T9.4: ✓/✗ for paper problems. Each mark goes through recordAttempt (source paper, recorded
   * by this adult), so paper work moves mastery too. Parents enter results only for worksheets a
   * parent made: those never raise teacher flags, and a teacher's paper work is the teacher's
   * to grade.
   */
  app.post(
    '/worksheets/:worksheetId/results',
    { preHandler: requireRole('teacher', 'parent', 'admin') },
    async (request) => {
      const { user } = userAuth(request);
      const { worksheetId } = request.params as { worksheetId: string };
      const { marks } = paperResultsSchema.parse(request.body);
      if (!UUID.test(worksheetId)) throw notFound('Worksheet not found');
      const ws = await db.worksheet.findUnique({
        where: { id: worksheetId },
        select: REVIEW_SELECT,
      });
      if (!ws) throw notFound('Worksheet not found');
      if (!(await canAccessStudent(db, request.auth, ws.studentId))) throw forbidden();
      if (user.role === 'parent' && ws.createdByRole !== 'parent') {
        throw forbidden('Your child’s teacher enters results for this worksheet');
      }
      if (ws.mode !== 'paper')
        throw new AppError(409, 'NOT_PAPER', 'Students answer this worksheet on screen');
      if (ws.status === 'cancelled') throw conflict('This worksheet was cancelled');

      const items = new Map(ws.items.map((i) => [i.id, i]));
      const seen = new Set<string>();
      for (const m of marks) {
        const item = items.get(m.itemId);
        if (!item || seen.has(m.itemId))
          throw new AppError(400, 'UNKNOWN_ITEM', 'Those problems don’t match this worksheet');
        if (item.attempt)
          throw conflict(`Problem ${item.position} already has a result`, {
            code: 'ALREADY_ANSWERED',
          });
        seen.add(m.itemId);
      }

      const now = new Date();
      // In worksheet order, so struggle detection sees them as they were done.
      const ordered = [...marks].sort(
        (a, b) => items.get(a.itemId)!.position - items.get(b.itemId)!.position,
      );
      for (const m of ordered) {
        await recordAttempt(
          db,
          {
            itemId: m.itemId,
            response: { kind: 'marked', isCorrect: m.isCorrect },
            source: 'paper',
            recordedByUserId: user.id,
          },
          now,
        );
      }
      const allDone = ws.items.every((i) => i.attempt || seen.has(i.id));
      await db.worksheet.updateMany({
        where: { id: ws.id, status: { in: ['assigned', 'in_progress'] } },
        data: allDone ? { status: 'completed', completedAt: now } : { status: 'in_progress' },
      });
      const updated = await db.worksheet.findUniqueOrThrow({
        where: { id: ws.id },
        select: REVIEW_SELECT,
      });
      return { worksheet: toReviewWorksheet(updated) } satisfies WorksheetReviewResponse;
    },
  );
};
