import type { FastifyPluginAsync } from 'fastify';
import {
  activityQuerySchema,
  addDays,
  localDateKey,
  overviewQuerySchema,
  progressQuerySchema,
  startOfNextLocalDay,
  type ActivityWeek,
  type ClassDashboardResponse,
  type ClassOverviewResponse,
  type ProgressDomain,
  type ProgressStatus,
  type ProgressSummary,
  type SkillProgress,
  type StudentActivityResponse,
  type StudentProgressResponse,
} from '@mathscript/shared';
import { requireClassManager, requireStudentAccess } from '../auth/permissions.js';
import type { PrismaClient } from '../db.js';
import { notFound } from '../errors.js';

// Phase 11: reports. Student reports use canAccessStudent (teachers of a current class, linked
// parents, the student themself); class reports are for the class's teachers.

const byName = (
  a: { firstName: string; lastInitial: string },
  b: { firstName: string; lastInitial: string },
) => a.firstName.localeCompare(b.firstName) || a.lastInitial.localeCompare(b.lastInitial);

const ratio = (correct: number, total: number) => (total ? correct / total : null);

/** The time zone of the student's current class (the earliest enrollment), else UTC. */
async function studentTimeZone(db: PrismaClient, studentId: string): Promise<string> {
  const e = await db.enrollment.findFirst({
    where: { studentId, endedAt: null },
    orderBy: { enrolledAt: 'asc' },
    select: { class: { select: { timezone: true } } },
  });
  return e?.class.timezone ?? 'UTC';
}

/** "YYYY-MM-DD" keys for the Mondays of the last `count` weeks, oldest first. */
export function weekStarts(now: Date, timeZone: string, count: number): string[] {
  const [y, m, d] = localDateKey(now, timeZone).split('-').map(Number) as [number, number, number];
  const today = Date.UTC(y, m - 1, d);
  const monday = today - ((new Date(today).getUTCDay() + 6) % 7) * 86_400_000;
  return Array.from({ length: count }, (_, i) =>
    new Date(monday - (count - 1 - i) * 7 * 86_400_000).toISOString().slice(0, 10),
  );
}

export const reportRoutes: FastifyPluginAsync = async (app) => {
  const db = app.db;

  /** T11.1: each skill's status and accuracy, grouped by grade and domain. */
  app.get(
    '/students/:studentId/progress',
    { preHandler: requireStudentAccess() },
    async (request) => {
      const { studentId } = request.params as { studentId: string };
      const { grade } = progressQuerySchema.parse(request.query);
      const student = await db.student.findUnique({
        where: { id: studentId },
        select: { id: true, firstName: true, lastInitial: true, gradeLevel: true },
      });
      if (!student) throw notFound('Student not found');

      const [states, flags] = await Promise.all([
        db.studentSkillState.findMany({
          where: { studentId },
          select: {
            skillId: true,
            status: true,
            masteryScore: true,
            attempts: true,
            correct: true,
            lastPracticedAt: true,
            masteredAt: true,
          },
        }),
        db.flag.findMany({
          where: { studentId, status: { not: 'resolved' } },
          select: { skillId: true },
        }),
      ]);
      const stateOf = new Map(states.map((s) => [s.skillId, s]));
      const flagged = new Set(flags.map((f) => f.skillId));
      const listed = { in: ['active' as const, 'pending' as const] };
      const skills = await db.skill.findMany({
        where:
          grade === undefined
            ? {
                OR: [
                  { grade: student.gradeLevel, status: listed },
                  { id: { in: states.filter((s) => s.attempts > 0).map((s) => s.skillId) } },
                ],
              }
            : { grade, status: listed },
        orderBy: [{ grade: 'asc' }, { sortOrder: 'asc' }, { slug: 'asc' }],
        select: {
          id: true,
          slug: true,
          name: true,
          grade: true,
          status: true,
          standard: { select: { code: true, domain: true } },
        },
      });

      const domains: ProgressDomain[] = [];
      const summary: ProgressSummary = {
        mastered: 0,
        learning: 0,
        needsReview: 0,
        flagged: 0,
        notStarted: 0,
        attempts: 0,
        correct: 0,
        accuracy: null,
        lastPracticedAt: null,
      };
      let last = 0;
      for (const skill of skills) {
        const state = stateOf.get(skill.id);
        const status: ProgressStatus = flagged.has(skill.id)
          ? 'flagged'
          : (state?.status ?? 'not_started');
        const row: SkillProgress = {
          id: skill.id,
          slug: skill.slug,
          name: skill.name,
          grade: skill.grade,
          standardCode: skill.standard.code,
          available: skill.status === 'active',
          status,
          masteryScore: state?.masteryScore ?? 0,
          attempts: state?.attempts ?? 0,
          correct: state?.correct ?? 0,
          accuracy: ratio(state?.correct ?? 0, state?.attempts ?? 0),
          lastPracticedAt: state?.lastPracticedAt?.toISOString() ?? null,
          masteredAt: state?.masteredAt?.toISOString() ?? null,
        };
        let domain = domains.find(
          (d) => d.grade === skill.grade && d.name === skill.standard.domain,
        );
        if (!domain) {
          domains.push((domain = { grade: skill.grade, name: skill.standard.domain, skills: [] }));
        }
        domain.skills.push(row);

        const key = {
          mastered: 'mastered',
          learning: 'learning',
          needs_review: 'needsReview',
          flagged: 'flagged',
          not_started: 'notStarted',
        } as const;
        summary[key[status]]++;
        summary.attempts += row.attempts;
        summary.correct += row.correct;
        last = Math.max(last, state?.lastPracticedAt?.getTime() ?? 0);
      }
      summary.accuracy = ratio(summary.correct, summary.attempts);
      summary.lastPracticedAt = last ? new Date(last).toISOString() : null;
      return {
        student,
        grade: grade ?? null,
        summary,
        domains,
      } satisfies StudentProgressResponse;
    },
  );

  /** T11.2: completed worksheets (newest first, paginated) and weekly totals for charts. */
  app.get(
    '/students/:studentId/activity',
    { preHandler: requireStudentAccess() },
    async (request) => {
      const { studentId } = request.params as { studentId: string };
      const { cursor, limit, weeks } = activityQuerySchema.parse(request.query);
      const timeZone = await studentTimeZone(db, studentId);

      const rows = await db.worksheet.findMany({
        where: { studentId, status: 'completed', completedAt: { not: null } },
        orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: {
          id: true,
          completedAt: true,
          mode: true,
          source: true,
          createdByRole: true,
          items: {
            orderBy: { position: 'asc' },
            select: { skill: { select: { name: true } }, attempt: { select: { isCorrect: true } } },
          },
        },
      });
      const page = rows.slice(0, limit);

      const keys = weekStarts(new Date(), timeZone, weeks);
      const since = addDays(new Date(`${keys[0]}T00:00:00Z`), -1); // a day early: covers any offset
      const counts = await db.$queryRaw<{ week: string; problems: number; correct: number }[]>`
        SELECT to_char(date_trunc('week', created_at AT TIME ZONE ${timeZone}), 'YYYY-MM-DD') AS week,
               count(*)::int AS problems,
               (count(*) FILTER (WHERE is_correct))::int AS correct
        FROM attempts
        WHERE student_id = ${studentId}::uuid AND created_at >= ${since}
        GROUP BY 1`;
      const byWeek = new Map(counts.map((c) => [c.week, c]));
      const weekRows: ActivityWeek[] = keys.map((weekStart) => ({
        weekStart,
        problems: byWeek.get(weekStart)?.problems ?? 0,
        correct: byWeek.get(weekStart)?.correct ?? 0,
      }));

      return {
        worksheets: page.map((ws) => ({
          id: ws.id,
          completedAt: ws.completedAt!.toISOString(),
          mode: ws.mode,
          source: ws.source,
          assignedBy: ws.createdByRole,
          skills: [...new Set(ws.items.map((i) => i.skill.name))],
          correct: ws.items.filter((i) => i.attempt?.isCorrect).length,
          total: ws.items.length,
        })),
        nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
        weeks: weekRows,
        timeZone,
      } satisfies StudentActivityResponse;
    },
  );

  /** T11.3: students × skills statuses for one grade (and domain), in one aggregated query. */
  app.get('/classes/:classId/overview', { preHandler: requireClassManager() }, async (request) => {
    const { classId } = request.params as { classId: string };
    const query = overviewQuerySchema.parse(request.query);
    const cls = await db.class.findUniqueOrThrow({
      where: { id: classId },
      select: { gradeLevel: true },
    });
    const grade = query.grade ?? cls.gradeLevel;
    const [gradeSkills, enrollments] = await Promise.all([
      db.skill.findMany({
        where: { grade, status: 'active' },
        orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }],
        select: {
          id: true,
          name: true,
          grade: true,
          standard: { select: { code: true, domain: true } },
        },
      }),
      db.enrollment.findMany({
        where: { classId, endedAt: null },
        select: { student: { select: { id: true, firstName: true, lastInitial: true } } },
      }),
    ]);
    const domains = [...new Set(gradeSkills.map((s) => s.standard.domain))];
    const skills = gradeSkills
      .filter((s) => !query.domain || s.standard.domain === query.domain)
      .map((s) => ({
        id: s.id,
        name: s.name,
        grade: s.grade,
        domain: s.standard.domain,
        standardCode: s.standard.code,
      }));
    const students = enrollments.map((e) => e.student).sort(byName);

    const cells = skills.length
      ? await db.$queryRaw<{ student_id: string; skill_id: string; status: ProgressStatus }[]>`
            SELECT st.student_id, st.skill_id,
                   CASE WHEN f.student_id IS NOT NULL THEN 'flagged' ELSE st.status::text END AS status
            FROM enrollments e
            JOIN student_skill_state st ON st.student_id = e.student_id
            LEFT JOIN flags f
              ON f.student_id = st.student_id AND f.skill_id = st.skill_id AND f.status <> 'resolved'
            WHERE e.class_id = ${classId}::uuid AND e.ended_at IS NULL
              AND st.skill_id = ANY(${skills.map((s) => s.id)}::uuid[])`
      : [];
    const studentIndex = new Map(students.map((s, i) => [s.id, i]));
    const skillIndex = new Map(skills.map((s, i) => [s.id, i]));
    const statuses: ProgressStatus[][] = students.map(() =>
      skills.map((): ProgressStatus => 'not_started'),
    );
    for (const c of cells) {
      const row = statuses[studentIndex.get(c.student_id) ?? -1];
      const col = skillIndex.get(c.skill_id);
      if (row && col !== undefined) row[col] = c.status;
    }
    return {
      grade,
      domain: query.domain ?? null,
      domains,
      students,
      skills,
      statuses,
    } satisfies ClassOverviewResponse;
  });

  /** T11.7: who hasn't practiced, the hardest skills, and the open flag count. */
  app.get('/classes/:classId/dashboard', { preHandler: requireClassManager() }, async (request) => {
    const { classId } = request.params as { classId: string };
    const cls = await db.class.findUniqueOrThrow({
      where: { id: classId },
      select: { timezone: true },
    });
    const now = new Date();
    // "In the last 7 days" by the class's calendar: today and the six days before it.
    const cutoff = startOfNextLocalDay(addDays(now, -7), cls.timezone);
    const students = (
      await db.enrollment.findMany({
        where: { classId, endedAt: null },
        select: { student: { select: { id: true, firstName: true, lastInitial: true } } },
      })
    ).map((e) => e.student);
    const ids = students.map((s) => s.id);

    const [lastAttempts, weakest, openFlags] = await Promise.all([
      db.attempt.groupBy({
        by: ['studentId'],
        where: { studentId: { in: ids } },
        _max: { createdAt: true },
      }),
      ids.length
        ? db.$queryRaw<
            { id: string; name: string; students: number; attempts: number; correct: number }[]
          >`
              SELECT a.skill_id AS id, s.name,
                     count(DISTINCT a.student_id)::int AS students,
                     count(*)::int AS attempts,
                     (count(*) FILTER (WHERE a.is_correct))::int AS correct
              FROM attempts a JOIN skills s ON s.id = a.skill_id
              WHERE a.student_id = ANY(${ids}::uuid[]) AND a.created_at >= ${addDays(now, -30)}
              GROUP BY a.skill_id, s.name
              HAVING count(DISTINCT a.student_id) >= 2 AND count(*) >= 5
              ORDER BY (count(*) FILTER (WHERE a.is_correct))::float / count(*) ASC, s.name
              LIMIT 5`
        : [],
      db.flag.count({ where: { studentId: { in: ids }, status: 'open' } }),
    ]);
    const lastOf = new Map(lastAttempts.map((a) => [a.studentId, a._max.createdAt]));
    const inactive = students
      .filter((s) => (lastOf.get(s.id)?.getTime() ?? 0) < cutoff.getTime())
      .sort(byName)
      .map((s) => ({ ...s, lastPracticedAt: lastOf.get(s.id)?.toISOString() ?? null }));

    return {
      timeZone: cls.timezone,
      inactive,
      weakestSkills: weakest.map((w) => ({
        id: w.id,
        name: w.name,
        students: w.students,
        attempts: w.attempts,
        accuracy: w.correct / w.attempts,
      })),
      openFlags,
    } satisfies ClassDashboardResponse;
  });
};
