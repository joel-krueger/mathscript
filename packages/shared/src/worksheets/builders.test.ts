import { describe, expect, it } from 'vitest';
import { addDays } from '../time.js';
import { initialSkillState, type SkillState } from '../mastery/state.js';
import type { FrontierSkill } from '../mastery/frontier.js';
import {
  buildAdaptiveWorksheet,
  buildPlacementWorksheet,
  buildSkillWorksheet,
  difficultyForState,
  evenSplit,
  placementResults,
} from './builders.js';
import { createWorksheetSchema } from './api.js';

const count = <T>(xs: T[]) =>
  xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<T, number>());

describe('buildSkillWorksheet (T7.1)', () => {
  it('is deterministic and gives every item its own seed', () => {
    const opts = { skillIds: ['a', 'b', 'c'], count: 10, difficulty: 2 as const, seed: 42 };
    const ws = buildSkillWorksheet(opts);
    expect(buildSkillWorksheet(opts)).toEqual(ws);
    expect(new Set(ws.map((i) => i.seed)).size).toBe(10);
    expect(buildSkillWorksheet({ ...opts, seed: 43 })).not.toEqual(ws);
  });

  it('spreads items evenly across skills and shuffles them', () => {
    for (let seed = 0; seed < 50; seed++) {
      const ws = buildSkillWorksheet({ skillIds: ['a', 'b', 'c'], count: 10, difficulty: 1, seed });
      const per = [...count(ws.map((i) => i.skillId)).values()].sort();
      expect(per).toEqual([3, 3, 4]);
    }
    const orders = new Set(
      Array.from({ length: 10 }, (_, seed) =>
        buildSkillWorksheet({ skillIds: ['a', 'b'], count: 6, difficulty: 1, seed })
          .map((i) => i.skillId)
          .join(''),
      ),
    );
    expect(orders.size).toBeGreaterThan(1);
  });

  it('supports a difficulty per skill ("auto")', () => {
    const ws = buildSkillWorksheet({
      skillIds: ['a', 'b'],
      count: 4,
      difficulty: (id) => (id === 'a' ? 1 : 3),
      seed: 1,
    });
    expect(ws.every((i) => i.difficulty === (i.skillId === 'a' ? 1 : 3))).toBe(true);
    expect(buildSkillWorksheet({ skillIds: [], count: 4, difficulty: 1, seed: 1 })).toEqual([]);
  });

  it('evenSplit', () => {
    expect(evenSplit(10, 3)).toEqual([4, 3, 3]);
    expect(evenSplit(2, 3)).toEqual([1, 1, 0]);
  });
});

// Catalog: K count → add5 → add10, compare; grade 1 add20 (needs add10), sub20 (needs add10).
const sk = (
  id: string,
  grade: number,
  sortOrder: number,
  prerequisiteIds: string[] = [],
): FrontierSkill => ({
  id,
  grade,
  sortOrder,
  prerequisiteIds,
  status: 'active',
});
const SKILLS = [
  sk('count', 0, 1),
  sk('add5', 0, 2, ['count']),
  sk('add10', 0, 3, ['add5']),
  sk('compare', 0, 4),
  sk('add20', 1, 1, ['add10']),
  sk('sub20', 1, 2, ['add10']),
  sk('dbl', 1, 3, ['add10']),
  sk('half', 1, 4, ['add10']),
];
const NOW = new Date('2026-12-03T18:00:00Z');
const END_OF_DAY = new Date('2026-12-04T06:00:00Z');

const masteredState = (daysAgo: number, reviewInDays: number, score = 0.9): SkillState => ({
  ...initialSkillState(),
  status: 'mastered',
  masteryScore: score,
  attempts: 10,
  correct: 9,
  masteredAt: addDays(NOW, -daysAgo),
  reviewIntervalDays: 4,
  nextReviewAt: addDays(NOW, reviewInDays),
});

const build = (states: Record<string, SkillState>, gradeLevel = 1, seed = 7) =>
  buildAdaptiveWorksheet({
    skills: SKILLS,
    states: new Map(Object.entries(states)),
    gradeLevel,
    now: NOW,
    dueBefore: END_OF_DAY,
    seed,
  });

describe('buildAdaptiveWorksheet (T7.2)', () => {
  it('a new student: all frontier, at most 3 skills, lowest first', () => {
    const ws = build({});
    expect(ws).toHaveLength(10);
    expect([...count(ws.map((i) => i.skillId)).keys()].sort()).toEqual(['compare', 'count']);
    expect(ws.every((i) => !i.isReview && i.difficulty === 1)).toBe(true);
  });

  it('caps the frontier at 3 skills, and is deterministic', () => {
    const states = {
      count: masteredState(60, 30),
      add5: masteredState(60, 30),
      add10: masteredState(60, 30),
      compare: masteredState(60, 30),
    };
    const ws = build(states);
    expect([...count(ws.map((i) => i.skillId)).keys()].sort()).toEqual(['add20', 'dbl', 'sub20']);
    expect(build(states)).toEqual(ws);
  });

  it('many due reviews: 2 reviews (20%), 1 warm-up (10%), 7 frontier, reviews spread out', () => {
    const states = {
      count: masteredState(60, -10), // most overdue
      add5: masteredState(60, -5),
      add10: masteredState(60, -1),
      compare: masteredState(3, 20), // recently mastered, not due: warm-up
    };
    const ws = build(states);
    const reviews = ws.filter((i) => i.isReview);
    expect(reviews.map((i) => i.skillId).sort()).toEqual(['add5', 'count']);
    expect(ws.filter((i) => i.skillId === 'compare')).toHaveLength(1);
    expect(ws.filter((i) => ['add20', 'sub20', 'dbl'].includes(i.skillId))).toHaveLength(7);
    // Not bunched: the two reviews aren't next to each other.
    const positions = ws.flatMap((i, p) => (i.isReview ? [p] : []));
    expect(positions[1]! - positions[0]!).toBeGreaterThan(1);
    // Mastered skills get difficulty 3.
    expect(reviews.every((i) => i.difficulty === 3)).toBe(true);
  });

  it('short buckets give their slots to the frontier', () => {
    const ws = build({ count: masteredState(90, 30) }); // mastered long ago, nothing due
    expect(ws.filter((i) => i.isReview)).toHaveLength(0);
    expect(ws).toHaveLength(10);
  });

  it('a student who has mastered everything gets reviews, then warm-ups', () => {
    const all = Object.fromEntries(SKILLS.map((s, i) => [s.id, masteredState(5, i < 3 ? -1 : 10)]));
    const ws = build(all, 8);
    expect(ws).toHaveLength(10);
    expect(
      ws
        .filter((i) => i.isReview)
        .map((i) => i.skillId)
        .sort(),
    ).toEqual(['add5', 'add10', 'count'].sort());
    expect(ws.every((i) => all[i.skillId]?.status === 'mastered')).toBe(true);
  });

  it('nothing at all to practice gives an empty worksheet', () => {
    expect(
      buildAdaptiveWorksheet({
        skills: [],
        states: new Map(),
        gradeLevel: 0,
        now: NOW,
        dueBefore: END_OF_DAY,
        seed: 1,
      }),
    ).toEqual([]);
  });
});

describe('difficulty (T7.8)', () => {
  it('follows the mastery score', () => {
    expect(difficultyForState(undefined)).toBe(1);
    expect(difficultyForState({ ...initialSkillState(), masteryScore: 0.5 })).toBe(2);
    expect(difficultyForState({ ...initialSkillState(), masteryScore: 0.8 })).toBe(3);
  });
});

describe('placement worksheet (T6.8)', () => {
  it('samples the grade below through the student’s grade, easiest first, about 16 problems', () => {
    const ws = buildPlacementWorksheet({ skills: SKILLS, gradeLevel: 1, seed: 3 });
    expect(ws).toHaveLength(16); // 8 skills × 2
    expect([...new Set(ws.map((i) => i.skillId))]).toEqual([
      'count',
      'add5',
      'add10',
      'compare',
      'add20',
      'sub20',
      'dbl',
      'half',
    ]);
    expect(ws.every((i) => i.difficulty === 2)).toBe(true);
  });

  it('few skills get up to 3 problems each; no skills gives nothing', () => {
    const k = SKILLS.filter((s) => s.grade === 0);
    expect(buildPlacementWorksheet({ skills: k, gradeLevel: 0, seed: 3 })).toHaveLength(12);
    expect(buildPlacementWorksheet({ skills: SKILLS, gradeLevel: 5, seed: 3 })).toEqual([]);
  });

  it('a skill counts as known when more answers were right than wrong', () => {
    const r = placementResults([
      { skillId: 'a', isCorrect: true },
      { skillId: 'a', isCorrect: true },
      { skillId: 'b', isCorrect: true },
      { skillId: 'b', isCorrect: false },
      { skillId: 'c', isCorrect: false },
    ]);
    expect(Object.fromEntries(r)).toEqual({ a: true, b: false, c: false });
  });
});

describe('createWorksheetSchema', () => {
  const classId = '01a239c1-5c73-7535-ae7d-66d142d28065';
  it('needs skills for skill mode and fills defaults', () => {
    expect(
      createWorksheetSchema.safeParse({ classId, mode: 'paper', source: 'skill' }).success,
    ).toBe(false);
    expect(
      createWorksheetSchema.parse({ classId, mode: 'paper', source: 'adaptive' }),
    ).toMatchObject({ count: 10, difficulty: 'auto' });
    expect(
      createWorksheetSchema.safeParse({ classId, mode: 'paper', source: 'adaptive', count: 31 })
        .success,
    ).toBe(false);
  });
});
