import { localDateKey } from '../time.js';
import { MASTERY_CONFIG, type MasteryConfig } from './mastery-config.js';

// Struggle detection (T6.4, PLAN section 3). Pure: the caller passes the recent attempts.

export interface StruggleAttempt {
  isCorrect: boolean;
  /** False for paper work a parent assigned and graded: it never shows a lesson or raises a flag. */
  countsForFlags: boolean;
  createdAt: Date;
}

export interface StruggleContext {
  /** When the skill's lesson was last shown to this student (student_skill_state.lesson_viewed_at). */
  lessonViewedAt: Date | null;
  /** Whether an open or acknowledged flag already exists for this student and skill. */
  hasUnresolvedFlag: boolean;
  /**
   * When the latest flag for this student and skill was created (any status). Attempts before it
   * were already judged, so a resolved flag isn't reopened by the same old answers.
   */
  lastFlagAt: Date | null;
  /** The class's time zone, for counting days. */
  timeZone: string;
}

export interface StruggleResult {
  showLesson: boolean;
  raiseFlag: boolean;
  /** Why the flag was raised, shown to the teacher. */
  reason?: string;
}

/**
 * Decides, right after an attempt, whether to show the skill's lesson and whether to flag the
 * student for the teacher. `recent` holds this student's latest attempts on the skill, oldest
 * first, including the one just made (at least the last 10 that count for flags).
 *
 * - Lesson: the last 3 counted answers are wrong and the lesson wasn't already shown during
 *   this run of wrong answers. Fires once per run.
 * - Flag (only after a lesson has been shown, never while a flag is unresolved):
 *   a) 3 wrong among the first 5 counted answers after the lesson, decided when the latest
 *      answer is one of those 5; or
 *   b) under 50% correct over the last 10 counted answers, spread over at least 2 days.
 *   Answers from before the latest flag are ignored.
 */
export function detectStruggle(
  recent: readonly StruggleAttempt[],
  ctx: StruggleContext,
  cfg: MasteryConfig = MASTERY_CONFIG,
): StruggleResult {
  const latest = recent.at(-1);
  if (!latest?.countsForFlags) return { showLesson: false, raiseFlag: false };
  const counted = recent.filter((a) => a.countsForFlags);

  // Lesson: a run of wrong answers long enough, and no lesson shown since the run began.
  let run = 0;
  while (run < counted.length && !counted[counted.length - 1 - run]!.isCorrect) run++;
  const runStart = counted[counted.length - run]?.createdAt;
  const showLesson =
    run >= cfg.lessonAfterWrongInARow &&
    (ctx.lessonViewedAt === null || (runStart !== undefined && ctx.lessonViewedAt < runStart));

  if (ctx.lessonViewedAt === null || ctx.hasUnresolvedFlag) return { showLesson, raiseFlag: false };
  const lessonAt = ctx.lessonViewedAt;
  const since = ctx.lastFlagAt;
  const eligible = since ? counted.filter((a) => a.createdAt > since) : counted;

  // a) Wrong answers right after the lesson.
  const afterLesson = eligible
    .filter((a) => a.createdAt > lessonAt)
    .slice(0, cfg.flagAfterLessonWindow);
  const wrongAfter = afterLesson.filter((a) => !a.isCorrect).length;
  if (afterLesson.includes(latest) && wrongAfter >= cfg.flagWrongAfterLesson) {
    return {
      showLesson,
      raiseFlag: true,
      reason: `${wrongAfter} of the first ${afterLesson.length} answers after the lesson were wrong`,
    };
  }

  // b) Low accuracy over several days.
  const window = eligible.slice(-cfg.flagAccuracyWindow);
  if (window.length === cfg.flagAccuracyWindow) {
    const right = window.filter((a) => a.isCorrect).length;
    const days = new Set(window.map((a) => localDateKey(a.createdAt, ctx.timeZone))).size;
    if (right / window.length < cfg.flagLowAccuracy && days >= cfg.flagAccuracyMinDays) {
      return {
        showLesson,
        raiseFlag: true,
        reason: `${right} of the last ${window.length} answers were correct, over ${days} days`,
      };
    }
  }
  return { showLesson, raiseFlag: false };
}
