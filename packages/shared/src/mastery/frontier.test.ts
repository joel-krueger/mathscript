import { describe, expect, it } from 'vitest';
import {
  ancestorsOf,
  getFrontierSkills,
  inferPlacementMastery,
  pickPlacementSkills,
  type FrontierSkill,
} from './frontier.js';
import type { MasteryStatus } from './state.js';

// Fixture graph (grade, sortOrder):
//   K: count(1) → add5(2) → add10(3);  compare(4) [no prereqs]
//   1: add20(1) needs add10;  place(2) is PENDING and needs count;  tens(3) needs place
//   2: add100(1) needs add20 and tens
const sk = (
  id: string,
  grade: number,
  sortOrder: number,
  prerequisiteIds: string[] = [],
  status: FrontierSkill['status'] = 'active',
): FrontierSkill => ({ id, grade, sortOrder, prerequisiteIds, status });

const SKILLS = [
  sk('add100', 2, 1, ['add20', 'tens']),
  sk('count', 0, 1),
  sk('add5', 0, 2, ['count']),
  sk('add10', 0, 3, ['add5']),
  sk('compare', 0, 4),
  sk('add20', 1, 1, ['add10']),
  sk('place', 1, 2, ['count'], 'pending'),
  sk('tens', 1, 3, ['place']),
  sk('old', 0, 5, [], 'inactive'),
];

const statuses = (entries: Record<string, MasteryStatus>) => new Map(Object.entries(entries));
const ids = (skills: FrontierSkill[]) => skills.map((s) => s.id);

describe('getFrontierSkills (T6.6)', () => {
  it('a new Kindergartner starts at the skills with no prerequisites', () => {
    expect(ids(getFrontierSkills(SKILLS, statuses({}), 0))).toEqual(['count', 'compare']);
  });

  it('mastering a skill opens the ones after it; learning skills stay on the frontier', () => {
    expect(
      ids(getFrontierSkills(SKILLS, statuses({ count: 'mastered', add5: 'learning' }), 0)),
    ).toEqual(['add5', 'compare']);
  });

  it('a pending skill counts as satisfied once its own prerequisites are', () => {
    // place is pending; tens needs place, which needs count.
    expect(ids(getFrontierSkills(SKILLS, statuses({}), 1))).toEqual(['count', 'compare']);
    expect(ids(getFrontierSkills(SKILLS, statuses({ count: 'mastered' }), 1))).toEqual([
      'add5',
      'compare',
      'tens',
    ]);
  });

  it('needs_review is on the frontier but still satisfies later skills', () => {
    const s = statuses({ count: 'mastered', add5: 'needs_review', compare: 'mastered' });
    expect(ids(getFrontierSkills(SKILLS, s, 0))).toEqual(['add5', 'add10']);
  });

  it('when everything up to the grade is mastered, returns the next grade up', () => {
    const s = statuses({
      count: 'mastered',
      add5: 'mastered',
      add10: 'mastered',
      compare: 'mastered',
    });
    expect(ids(getFrontierSkills(SKILLS, s, 0))).toEqual(['add20', 'tens']);
    const all = statuses({
      count: 'mastered',
      add5: 'mastered',
      add10: 'mastered',
      compare: 'mastered',
      add20: 'mastered',
      tens: 'mastered',
    });
    expect(ids(getFrontierSkills(SKILLS, all, 0))).toEqual(['add100']);
    expect(
      getFrontierSkills(
        SKILLS,
        statuses({ ...Object.fromEntries([...all]), add100: 'mastered' }),
        2,
      ),
    ).toEqual([]);
  });

  it('never includes pending or inactive skills', () => {
    const f = ids(getFrontierSkills(SKILLS, statuses({ count: 'mastered' }), 8));
    expect(f).not.toContain('place');
    expect(f).not.toContain('old');
  });
});

describe('placement (T6.8, pure part)', () => {
  it('ancestorsOf walks through pending skills', () => {
    expect([...ancestorsOf(SKILLS, 'add100')].sort()).toEqual([
      'add10',
      'add20',
      'add5',
      'count',
      'place',
      'tens',
    ]);
  });

  it('a correct answer infers its prerequisites; pending skills are left out', () => {
    const m = inferPlacementMastery(SKILLS, new Map([['tens', true]]));
    expect([...m].sort()).toEqual(['count', 'tens']);
  });

  it('a wrong answer blocks that skill and everything after it', () => {
    const m = inferPlacementMastery(
      SKILLS,
      new Map([
        ['add5', false],
        ['add100', true],
      ]),
    );
    // add100 was right, but it depends on add5, so add5, add10, add20 and add100 stay unmastered.
    expect([...m].sort()).toEqual(['count', 'tens']);
  });

  // Low, on-grade and high performers on a grade-1 placement.
  it.each([
    // tens was wrong but is still what they learn next (its pending prerequisite only needs count).
    [
      'low',
      { count: true, add5: false, add10: false, add20: false, tens: false },
      ['add5', 'compare', 'tens'],
    ],
    [
      'on grade',
      { count: true, add5: true, add10: true, compare: true, add20: false, tens: true },
      ['add20'],
    ],
    ['high', { add20: true, tens: true, compare: true }, ['add100']],
  ] as const)('%s performer: frontier after placement', (_, answers, frontier) => {
    const mastered = inferPlacementMastery(SKILLS, new Map(Object.entries(answers)));
    const s = new Map([...mastered].map((id) => [id, 'mastered' as const]));
    expect(ids(getFrontierSkills(SKILLS, s, 1))).toEqual(frontier);
  });

  it('samples active skills from the grade below through the student’s grade, spread out', () => {
    expect(ids(pickPlacementSkills(SKILLS, 1, 10))).toEqual([
      'count',
      'add5',
      'add10',
      'compare',
      'add20',
      'tens',
    ]);
    expect(ids(pickPlacementSkills(SKILLS, 1, 3))).toEqual(['add5', 'compare', 'tens']);
  });
});
