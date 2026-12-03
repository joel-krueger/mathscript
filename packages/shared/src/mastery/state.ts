import { addDays } from '../time.js';
import { MASTERY_CONFIG, type MasteryConfig } from './mastery-config.js';

// Skill state updates (T6.2) and spaced review (T6.3). Pure: the caller loads the state, calls
// updateSkillState for each attempt, and saves the result.

export type MasteryStatus = 'not_started' | 'learning' | 'mastered' | 'needs_review';

/** One student's state on one skill; mirrors the student_skill_state row. */
export interface SkillState {
  status: MasteryStatus;
  /** 0…1, an exponentially weighted average of recent results. */
  masteryScore: number;
  attempts: number;
  correct: number;
  wrongStreak: number;
  lastPracticedAt: Date | null;
  masteredAt: Date | null;
  nextReviewAt: Date | null;
  reviewIntervalDays: number | null;
  /** Wrong reviews in a row while mastered. */
  reviewMisses: number;
  lessonViewedAt: Date | null;
}

export interface AttemptResult {
  isCorrect: boolean;
  /** The item was a scheduled review (worksheet_items.is_review). Only reviews move the schedule. */
  isReview?: boolean;
}

export const initialSkillState = (): SkillState => ({
  status: 'not_started',
  masteryScore: 0,
  attempts: 0,
  correct: 0,
  wrongStreak: 0,
  lastPracticedAt: null,
  masteredAt: null,
  nextReviewAt: null,
  reviewIntervalDays: null,
  reviewMisses: 0,
  lessonViewedAt: null,
});

/** The EWMA step. Rounded to 6 places so repeated updates stay stable in the database. */
export function nextScore(
  score: number,
  isCorrect: boolean,
  cfg: MasteryConfig = MASTERY_CONFIG,
): number {
  const next = score + cfg.scoreAlpha * ((isCorrect ? 1 : 0) - score);
  return Math.round(Math.min(1, Math.max(0, next)) * 1e6) / 1e6;
}

/**
 * Applies one answer to a skill state. Status changes:
 *
 *   not_started → learning            on the first answer
 *   learning / needs_review → mastered when score ≥ 0.85 and attempts ≥ 8; first review in 2 days
 *   mastered → mastered               a correct review doubles the interval (max 60 days)
 *   mastered → mastered               a first wrong review restarts the interval at 2 days
 *   mastered → needs_review           a second wrong review in a row; the review schedule is
 *                                     cleared and the skill goes back into practice
 *
 * Answers on a mastered skill that aren't reviews (warm-ups) change the score and counts but not
 * the status or schedule.
 */
export function updateSkillState(
  state: SkillState,
  attempt: AttemptResult,
  now: Date,
  cfg: MasteryConfig = MASTERY_CONFIG,
): SkillState {
  const s: SkillState = {
    ...state,
    masteryScore: nextScore(state.masteryScore, attempt.isCorrect, cfg),
    attempts: state.attempts + 1,
    correct: state.correct + (attempt.isCorrect ? 1 : 0),
    wrongStreak: attempt.isCorrect ? 0 : state.wrongStreak + 1,
    lastPracticedAt: now,
  };

  if (state.status === 'mastered') {
    if (!attempt.isReview) return s;
    if (attempt.isCorrect) {
      const interval = Math.min(
        cfg.maxReviewDays,
        (state.reviewIntervalDays ?? cfg.firstReviewDays) * cfg.reviewGrowth,
      );
      return {
        ...s,
        reviewMisses: 0,
        reviewIntervalDays: interval,
        nextReviewAt: addDays(now, interval),
      };
    }
    const misses = state.reviewMisses + 1;
    if (misses >= cfg.reviewMissesBeforeRelearn) {
      return {
        ...s,
        status: 'needs_review',
        reviewMisses: 0,
        nextReviewAt: null,
        reviewIntervalDays: null,
      };
    }
    return {
      ...s,
      reviewMisses: misses,
      reviewIntervalDays: cfg.firstReviewDays,
      nextReviewAt: addDays(now, cfg.firstReviewDays),
    };
  }

  if (s.masteryScore >= cfg.masteredScore && s.attempts >= cfg.masteredMinAttempts) {
    return {
      ...s,
      status: 'mastered',
      masteredAt: now,
      reviewMisses: 0,
      reviewIntervalDays: cfg.firstReviewDays,
      nextReviewAt: addDays(now, cfg.firstReviewDays),
    };
  }
  return { ...s, status: state.status === 'not_started' ? 'learning' : state.status };
}

/** Problem difficulty for a skill from its score: under 0.4 → 1, under 0.7 → 2, otherwise 3. */
export function difficultyForScore(score: number, cfg: MasteryConfig = MASTERY_CONFIG): 1 | 2 | 3 {
  const [easy, medium] = cfg.difficultyThresholds;
  return score < easy ? 1 : score < medium ? 2 : 3;
}

/** A review is due when its time is before the end of `now`'s day (or simply ≤ now). */
export const isReviewDue = (state: SkillState, dueBefore: Date) =>
  state.status === 'mastered' && state.nextReviewAt !== null && state.nextReviewAt < dueBefore;
