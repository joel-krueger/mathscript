// Every tunable number of the mastery engine (T6.1, PLAN section 3). Change values here only;
// the engine reads nothing else.

export const MASTERY_CONFIG = {
  /**
   * Weight of the newest answer in the mastery score, an exponentially weighted moving average:
   * score += alpha × (result − score), where result is 1 for correct and 0 for wrong. 0.3 means
   * roughly the last 6–8 answers matter.
   */
  scoreAlpha: 0.3,
  /** A skill is mastered when the score reaches this… */
  masteredScore: 0.85,
  /** …and the student has answered at least this many problems on it (so luck can't master it). */
  masteredMinAttempts: 8,
  /**
   * Wrong reviews in a row before a mastered skill goes back into practice (needs_review). One
   * slip only brings the next review closer; a correct review resets the count.
   */
  reviewMissesBeforeRelearn: 2,

  /** Days from mastering a skill to its first review. Also where a wrong review restarts. */
  firstReviewDays: 2,
  /** Each correct review multiplies the interval by this… */
  reviewGrowth: 2,
  /** …up to this many days. */
  maxReviewDays: 60,

  /** Wrong answers in a row (that count for flags) before the skill's lesson is shown. */
  lessonAfterWrongInARow: 3,
  /** After the lesson: this many wrong… */
  flagWrongAfterLesson: 3,
  /** …within this many attempts after it opens a flag for the teacher. */
  flagAfterLessonWindow: 5,
  /** Or: accuracy under this share… */
  flagLowAccuracy: 0.5,
  /** …over this many recent attempts… */
  flagAccuracyWindow: 10,
  /** …spread over at least this many different days (in the class's time zone). */
  flagAccuracyMinDays: 2,

  /** Difficulty from the score: under the first → 1, under the second → 2, otherwise 3. */
  difficultyThresholds: [0.4, 0.7] as const,
} as const;

export type MasteryConfig = typeof MASTERY_CONFIG;
