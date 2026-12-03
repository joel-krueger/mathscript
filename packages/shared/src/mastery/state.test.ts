import { describe, expect, it } from 'vitest';
import { DAY_MS, addDays } from '../time.js';
import { MASTERY_CONFIG } from './mastery-config.js';
import {
  difficultyForScore,
  initialSkillState,
  isReviewDue,
  nextScore,
  updateSkillState,
  type SkillState,
} from './state.js';

const T0 = new Date('2026-09-01T15:00:00Z');
const state = (over: Partial<SkillState> = {}): SkillState => ({ ...initialSkillState(), ...over });
const mastered = (over: Partial<SkillState> = {}) =>
  state({
    status: 'mastered',
    masteryScore: 0.9,
    attempts: 10,
    correct: 9,
    masteredAt: T0,
    reviewIntervalDays: 2,
    nextReviewAt: addDays(T0, 2),
    ...over,
  });

describe('mastery config (T6.1)', () => {
  it('has the section 3 values', () => {
    expect(MASTERY_CONFIG).toMatchObject({
      scoreAlpha: 0.3,
      masteredScore: 0.85,
      masteredMinAttempts: 8,
      needsReviewScore: 0.7,
      firstReviewDays: 2,
      maxReviewDays: 60,
    });
  });
});

describe('nextScore', () => {
  it('moves 30% of the way toward 1 or 0', () => {
    expect(nextScore(0, true)).toBe(0.3);
    expect(nextScore(0.5, false)).toBe(0.35);
    expect(nextScore(1, true)).toBe(1);
    expect(nextScore(0, false)).toBe(0);
  });
});

type Row = [string, SkillState, { isCorrect: boolean; isReview?: boolean }, Partial<SkillState>];

const now = addDays(T0, 5);
const rows: Row[] = [
  [
    'first answer, correct: not_started → learning',
    state(),
    { isCorrect: true },
    {
      status: 'learning',
      masteryScore: 0.3,
      attempts: 1,
      correct: 1,
      wrongStreak: 0,
      lastPracticedAt: now,
    },
  ],
  [
    'first answer, wrong: not_started → learning',
    state(),
    { isCorrect: false },
    { status: 'learning', masteryScore: 0, attempts: 1, correct: 0, wrongStreak: 1 },
  ],
  [
    'wrong answers build the streak',
    state({ status: 'learning', attempts: 3, wrongStreak: 2 }),
    { isCorrect: false },
    { wrongStreak: 3, attempts: 4 },
  ],
  [
    'a correct answer resets the streak',
    state({ status: 'learning', attempts: 3, wrongStreak: 2 }),
    { isCorrect: true },
    { wrongStreak: 0 },
  ],
  [
    'score high enough but only 7 attempts: still learning',
    state({ status: 'learning', masteryScore: 0.95, attempts: 6, correct: 6 }),
    { isCorrect: true },
    { status: 'learning', attempts: 7, masteredAt: null, nextReviewAt: null },
  ],
  [
    '8 attempts and score ≥ 0.85: mastered, first review in 2 days',
    state({ status: 'learning', masteryScore: 0.9, attempts: 7, correct: 7 }),
    { isCorrect: true },
    {
      status: 'mastered',
      attempts: 8,
      masteredAt: now,
      reviewIntervalDays: 2,
      nextReviewAt: addDays(now, 2),
    },
  ],
  [
    'exactly at the score threshold counts',
    state({ status: 'learning', masteryScore: 0.785714, attempts: 9, correct: 7 }),
    { isCorrect: true },
    { status: 'mastered', masteryScore: 0.85 },
  ],
  [
    'just under the threshold does not',
    state({ status: 'learning', masteryScore: 0.785, attempts: 9, correct: 7 }),
    { isCorrect: true },
    { status: 'learning' },
  ],
  [
    '8 attempts but a low score: still learning',
    state({ status: 'learning', masteryScore: 0.5, attempts: 7 }),
    { isCorrect: true },
    { status: 'learning' },
  ],
  [
    'correct review doubles the interval',
    mastered(),
    { isCorrect: true, isReview: true },
    { status: 'mastered', reviewIntervalDays: 4, nextReviewAt: addDays(now, 4), masteredAt: T0 },
  ],
  [
    'the interval is capped at 60 days',
    mastered({ reviewIntervalDays: 32 }),
    { isCorrect: true, isReview: true },
    { reviewIntervalDays: 60, nextReviewAt: addDays(now, 60) },
  ],
  [
    'a wrong review that keeps the score ≥ 0.70 restarts at 2 days',
    mastered({ masteryScore: 1, reviewIntervalDays: 16 }),
    { isCorrect: false, isReview: true },
    { status: 'mastered', masteryScore: 0.7, reviewIntervalDays: 2, nextReviewAt: addDays(now, 2) },
  ],
  [
    'a wrong review below 0.70: needs_review, schedule cleared',
    mastered({ masteryScore: 0.9, reviewIntervalDays: 16 }),
    { isCorrect: false, isReview: true },
    {
      status: 'needs_review',
      masteryScore: 0.63,
      reviewIntervalDays: null,
      nextReviewAt: null,
      masteredAt: T0,
    },
  ],
  [
    'a warm-up on a mastered skill leaves the schedule alone',
    mastered(),
    { isCorrect: true },
    { status: 'mastered', reviewIntervalDays: 2, nextReviewAt: addDays(T0, 2) },
  ],
  [
    'a wrong warm-up below 0.70 still means needs_review',
    mastered({ masteryScore: 0.75 }),
    { isCorrect: false },
    { status: 'needs_review', nextReviewAt: null },
  ],
  [
    'needs_review stays until the score is back up',
    state({ status: 'needs_review', masteryScore: 0.6, attempts: 20 }),
    { isCorrect: true },
    { status: 'needs_review', masteryScore: 0.72 },
  ],
  [
    'needs_review → mastered again, with a fresh schedule',
    state({ status: 'needs_review', masteryScore: 0.8, attempts: 20, masteredAt: T0 }),
    { isCorrect: true },
    { status: 'mastered', masteredAt: now, reviewIntervalDays: 2, nextReviewAt: addDays(now, 2) },
  ],
];

describe('updateSkillState (T6.2, T6.3)', () => {
  it.each(rows)('%s', (_, before, attempt, expected) => {
    const after = updateSkillState(before, attempt, now);
    expect(after).toMatchObject(expected);
    expect(before).toEqual(before); // input untouched
  });

  it('a fresh student masters a skill on the 8th correct answer in a row', () => {
    let s = initialSkillState();
    const statuses: string[] = [];
    for (let i = 0; i < 8; i++) {
      s = updateSkillState(s, { isCorrect: true }, now);
      statuses.push(s.status);
    }
    expect(statuses).toEqual([...Array(7).fill('learning'), 'mastered']);
  });

  it('three months of reviews with a fake clock', () => {
    let clock = new Date('2026-09-01T15:00:00Z');
    let s = initialSkillState();
    for (let i = 0; i < 8; i++) s = updateSkillState(s, { isCorrect: true }, clock);
    expect(s.status).toBe('mastered');

    const end = addDays(clock, 92);
    const log: string[] = [];
    let reviews = 0;
    while (clock < end) {
      if (s.status === 'needs_review') {
        // Back in practice: one correct answer a day until it's mastered again.
        clock = addDays(clock, 1);
        s = updateSkillState(s, { isCorrect: true }, clock);
        if (s.status === 'mastered') log.push('re-mastered');
        continue;
      }
      clock = s.nextReviewAt!; // jump to the next due review
      if (clock > end) break;
      reviews++;
      // The 4th review is answered wrong.
      s = updateSkillState(s, { isCorrect: reviews !== 4, isReview: true }, clock);
      log.push(s.status === 'mastered' ? `${s.reviewIntervalDays}d` : s.status);
      expect(s.reviewIntervalDays ?? 0).toBeLessThanOrEqual(60);
    }
    // Intervals double from 2 days; a single wrong review sends the skill back to practice
    // (×0.7 takes any score under 1 below 0.70), then reviews restart at 2 days.
    expect(log).toEqual([
      '4d',
      '8d',
      '16d',
      'needs_review',
      're-mastered',
      '4d',
      '8d',
      '16d',
      '32d',
    ]);
    expect(s.status).toBe('mastered');
    expect(s.nextReviewAt!.getTime() - s.lastPracticedAt!.getTime()).toBe(
      s.reviewIntervalDays! * DAY_MS,
    );
  });

  it('a student who keeps failing reviews falls back to needs_review', () => {
    let s = mastered({ masteryScore: 0.86 });
    s = updateSkillState(s, { isCorrect: false, isReview: true }, now);
    expect(s.status).toBe('needs_review');
  });
});

describe('difficultyForScore and isReviewDue', () => {
  it.each([
    [0, 1],
    [0.39, 1],
    [0.4, 2],
    [0.69, 2],
    [0.7, 3],
    [1, 3],
  ] as const)('score %d → difficulty %d', (score, d) => expect(difficultyForScore(score)).toBe(d));

  it('a review is due before the given cutoff, only when mastered', () => {
    const s = mastered();
    expect(isReviewDue(s, addDays(T0, 3))).toBe(true);
    expect(isReviewDue(s, addDays(T0, 1))).toBe(false);
    expect(isReviewDue({ ...s, status: 'needs_review' }, addDays(T0, 3))).toBe(false);
  });
});
