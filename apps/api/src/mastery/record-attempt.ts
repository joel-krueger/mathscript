import {
  answerSpecSchema,
  checkAnswer,
  formatAnswer,
  promptPartSchema,
  type PromptPart,
} from '@mathscript/generators';
import { detectStruggle, updateSkillState, type SkillState } from '@mathscript/shared';
import { z } from 'zod';
import type { PrismaClient } from '../db.js';
import { isUniqueViolation } from '../codes.js';
import { conflict, notFound } from '../errors.js';

// The attempt recording service (T6.5). Every answer goes through here: check it, store it,
// update the skill state, and run struggle detection, all in one transaction.

export type AttemptResponse =
  /** What the student typed or chose (interactive work, or a typed paper answer). */
  | { kind: 'typed'; value: string }
  /** An adult marked a paper answer right or wrong (T9.4). */
  | { kind: 'marked'; isCorrect: boolean };

export interface RecordAttemptInput {
  itemId: string;
  response: AttemptResponse;
  timeMs?: number | null;
  source: 'interactive' | 'paper';
  /** The adult entering a paper result. */
  recordedByUserId?: string | null;
}

export type RecordAttemptResult =
  | { result: 'invalid'; message: string }
  | {
      result: 'recorded';
      isCorrect: boolean;
      /** A hint for an answer that is equal but not in the asked-for form, etc. */
      message?: string;
      correctAnswer: string;
      explanation: PromptPart[] | null;
      /** Show the skill's lesson now (3 wrong in a row). */
      showLesson: boolean;
      flagRaised: boolean;
      state: SkillState;
    };

/** Just enough of the stored problem to check it; the full snapshot was validated when created. */
const storedProblemSchema = z.object({
  answer: answerSpecSchema,
  explanation: z.array(promptPartSchema).optional(),
});

/** How many recent attempts struggle detection looks at (it needs the last 10 that count). */
const RECENT_ATTEMPTS = 30;

/** What recordAttempt needs to know about the item; the answer route loads it with the worksheet. */
export interface AttemptContext {
  item: { id: string; skillId: string; isReview: boolean; problemJson: unknown };
  worksheet: {
    studentId: string;
    createdByRole: 'teacher' | 'parent' | 'student';
    source: string;
  };
  /** The time zone days are counted in (the worksheet's class, else the student's current class). */
  timeZone: string;
}

export async function recordAttempt(
  db: PrismaClient,
  input: RecordAttemptInput,
  now: Date = new Date(),
): Promise<RecordAttemptResult> {
  const item = await db.worksheetItem.findUnique({
    where: { id: input.itemId },
    include: {
      attempt: { select: { id: true } },
      worksheet: {
        select: {
          studentId: true,
          createdByRole: true,
          source: true,
          status: true,
          class: { select: { timezone: true } },
        },
      },
    },
  });
  if (!item) throw notFound('Problem not found');
  if (item.attempt)
    throw conflict('This problem has already been answered', { code: 'ALREADY_ANSWERED' });
  if (item.worksheet.status === 'cancelled') throw conflict('This worksheet was cancelled');
  const timeZone =
    item.worksheet.class?.timezone ?? (await studentTimeZone(db, item.worksheet.studentId));
  return recordAttemptIn(db, { item, worksheet: item.worksheet, timeZone }, input, now);
}

/**
 * recordAttempt for a caller that already loaded and checked the item (it exists, has no attempt,
 * and its worksheet isn't cancelled). A racing second answer still fails on the unique attempt.
 */
export async function recordAttemptIn(
  db: PrismaClient,
  { item, worksheet, timeZone }: AttemptContext,
  input: RecordAttemptInput,
  now: Date = new Date(),
): Promise<RecordAttemptResult> {
  const problem = storedProblemSchema.parse(item.problemJson);
  let isCorrect: boolean;
  let message: string | undefined;
  if (input.response.kind === 'typed') {
    const verdict = checkAnswer(problem.answer, input.response.value);
    // An unreadable answer isn't stored or counted; the student fixes it and tries again.
    if (verdict.result === 'invalid') return { result: 'invalid', message: verdict.message };
    isCorrect = verdict.result === 'correct';
    if (verdict.result === 'incorrect') message = verdict.message;
  } else {
    isCorrect = input.response.isCorrect;
  }

  const { studentId } = worksheet;
  const skillId = item.skillId;
  // Paper work a parent assigned and graded at home updates mastery but never raises a flag.
  const countsForFlags = !(input.source === 'paper' && worksheet.createdByRole === 'parent');

  try {
    return await db.$transaction(async (tx) => {
      // Create-or-lock this student's state row for the skill in one statement, so concurrent
      // answers on the same skill update it one at a time (and can't both open a flag).
      // (Raw SQL: Prisma's upsert isn't atomic, so two first answers could both try to insert.
      // The no-op DO UPDATE takes the row lock and makes RETURNING give back an existing row.)
      const [row] = await tx.$queryRaw<SkillState[]>`
        INSERT INTO student_skill_state (student_id, skill_id, updated_at)
        VALUES (${studentId}::uuid, ${skillId}::uuid, now())
        ON CONFLICT (student_id, skill_id) DO UPDATE SET updated_at = student_skill_state.updated_at
        RETURNING status::text AS "status", mastery_score AS "masteryScore", attempts,
          correct, wrong_streak AS "wrongStreak", last_practiced_at AS "lastPracticedAt",
          mastered_at AS "masteredAt", next_review_at AS "nextReviewAt",
          review_interval_days AS "reviewIntervalDays", review_misses AS "reviewMisses",
          lesson_viewed_at AS "lessonViewedAt"`;
      if (!row) throw new Error('student_skill_state upsert returned no row');

      await tx.attempt.create({
        data: {
          worksheetItemId: item.id,
          studentId,
          skillId,
          responseJson: input.response,
          isCorrect,
          timeMs: input.timeMs ?? null,
          source: input.source,
          countsForFlags,
          recordedByUserId: input.recordedByUserId ?? null,
          createdAt: now,
        },
      });

      let state = updateSkillState(toState(row), { isCorrect, isReview: item.isReview }, now);

      const recent = (
        await tx.attempt.findMany({
          where: { studentId, skillId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: RECENT_ATTEMPTS,
          select: { isCorrect: true, countsForFlags: true, createdAt: true },
        })
      ).reverse();
      // A student has few flags on one skill: read them all once for both checks.
      const flags = await tx.flag.findMany({
        where: { studentId, skillId },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true, status: true },
      });
      const lastFlag = flags[0];
      const unresolved = flags.filter((f) => f.status !== 'resolved').length;
      // Placement is a test of what the student already knows: no lessons or flags there.
      const struggle =
        worksheet.source === 'placement'
          ? { showLesson: false, raiseFlag: false, reason: undefined }
          : detectStruggle(recent, {
              lessonViewedAt: state.lessonViewedAt,
              hasUnresolvedFlag: unresolved > 0,
              lastFlagAt: lastFlag?.createdAt ?? null,
              timeZone,
            });

      // Lessons are shown on screen, so only interactive answers trigger one.
      const showLesson = struggle.showLesson && input.source === 'interactive';
      if (showLesson) state = { ...state, lessonViewedAt: now };

      await tx.studentSkillState.update({
        where: { studentId_skillId: { studentId, skillId } },
        data: state,
      });
      if (struggle.raiseFlag) {
        await tx.flag.create({
          data: { studentId, skillId, reason: struggle.reason ?? 'Struggling', createdAt: now },
        });
      }

      return {
        result: 'recorded' as const,
        isCorrect,
        ...(message ? { message } : {}),
        correctAnswer: formatAnswer(problem.answer),
        explanation: problem.explanation ?? null,
        showLesson,
        flagRaised: struggle.raiseFlag,
        state,
      };
    });
  } catch (err) {
    if (isUniqueViolation(err, 'attempts_worksheet_item_id_key')) {
      throw conflict('This problem has already been answered', { code: 'ALREADY_ANSWERED' });
    }
    throw err;
  }
}

/** The time zone of the student's current class (for counting days), or UTC. */
export async function studentTimeZone(db: PrismaClient, studentId: string): Promise<string> {
  const enrollment = await db.enrollment.findFirst({
    where: { studentId, endedAt: null },
    orderBy: { enrolledAt: 'desc' },
    select: { class: { select: { timezone: true } } },
  });
  return enrollment?.class.timezone ?? 'UTC';
}

function toState(row: SkillState): SkillState {
  return {
    status: row.status,
    masteryScore: row.masteryScore,
    attempts: row.attempts,
    correct: row.correct,
    wrongStreak: row.wrongStreak,
    lastPracticedAt: row.lastPracticedAt,
    masteredAt: row.masteredAt,
    nextReviewAt: row.nextReviewAt,
    reviewIntervalDays: row.reviewIntervalDays,
    reviewMisses: row.reviewMisses,
    lessonViewedAt: row.lessonViewedAt,
  };
}
