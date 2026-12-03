import { createRng, deriveSeed } from '../rng.js';
import { getFrontierSkills, pickPlacementSkills, type FrontierSkill } from '../mastery/frontier.js';
import { difficultyForScore, type SkillState } from '../mastery/state.js';

// Worksheet builders (T7.1, T7.2, T7.8, and T6.8's worksheet). Pure: they return item specs; the
// API turns each spec into a problem with the skill's generator and stores the snapshot.

export type Difficulty = 1 | 2 | 3;

export interface ItemSpec {
  skillId: string;
  /** deriveSeed(worksheet seed, position − 1): the problem is rebuilt from this. */
  seed: number;
  difficulty: Difficulty;
  /** A scheduled review (moves the review schedule when answered). */
  isReview: boolean;
}

/** Every item's seed comes from the worksheet seed and its position, so a worksheet is reproducible. */
const withSeeds = (seed: number, items: Omit<ItemSpec, 'seed'>[]): ItemSpec[] =>
  items.map((item, i) => ({ ...item, seed: deriveSeed(seed, i) }));

/** Splits `count` as evenly as possible across `n` buckets; earlier buckets get the remainder. */
export function evenSplit(count: number, n: number): number[] {
  if (n <= 0) return [];
  return Array.from({ length: n }, (_, i) => Math.floor(count / n) + (i < count % n ? 1 : 0));
}

/**
 * T7.1: problems for the chosen skills, spread evenly across them (the extra ones go to skills
 * picked at random), then shuffled. `difficulty` is fixed or decided per skill ("auto").
 */
export function buildSkillWorksheet(opts: {
  skillIds: readonly string[];
  count: number;
  difficulty: Difficulty | ((skillId: string) => Difficulty);
  seed: number;
}): ItemSpec[] {
  const { skillIds, count, seed } = opts;
  if (skillIds.length === 0 || count <= 0) return [];
  const rng = createRng(seed);
  const difficultyOf = (id: string) =>
    typeof opts.difficulty === 'function' ? opts.difficulty(id) : opts.difficulty;
  const order = rng.shuffle(skillIds);
  const counts = evenSplit(count, order.length);
  const items = order.flatMap((skillId, i) =>
    Array.from({ length: counts[i]! }, () => ({
      skillId,
      difficulty: difficultyOf(skillId),
      isReview: false,
    })),
  );
  return withSeeds(seed, rng.shuffle(items));
}

/** Section 3: the adaptive mix. */
export const ADAPTIVE_MIX = {
  defaultCount: 10,
  reviewShare: 0.2,
  warmupShare: 0.1,
  /** At most this many different frontier skills in one worksheet. */
  maxFrontierSkills: 3,
  /** A warm-up comes from a skill mastered within this many days. */
  warmupRecentDays: 30,
} as const;

/** T7.8: difficulty from the skill's mastery score (1 for a skill not started). */
export const difficultyForState = (state: SkillState | undefined): Difficulty =>
  difficultyForScore(state?.masteryScore ?? 0);

/**
 * T7.2: an adaptive worksheet. 70% frontier skills (at most 3, lowest grade and sort order
 * first), 20% due reviews (most overdue first, one problem each), 10% warm-ups from recently
 * mastered skills. Short buckets give their slots to the frontier. With no frontier at all
 * (everything mastered), the slots go to reviews and then any mastered skills. Reviews and
 * warm-ups are spread out among the frontier problems instead of bunched together.
 */
export function buildAdaptiveWorksheet(opts: {
  skills: readonly FrontierSkill[];
  states: ReadonlyMap<string, SkillState>;
  gradeLevel: number;
  now: Date;
  /** Reviews due before this instant count (the end of today in the class's time zone). */
  dueBefore: Date;
  count?: number;
  seed: number;
}): ItemSpec[] {
  const { skills, states, now, dueBefore, seed } = opts;
  const count = opts.count ?? ADAPTIVE_MIX.defaultCount;
  const rng = createRng(seed);
  const active = skills.filter((s) => s.status === 'active');
  const statuses = new Map([...states].map(([id, s]) => [id, s.status]));

  const frontier = getFrontierSkills(skills, statuses, opts.gradeLevel)
    .slice(0, ADAPTIVE_MIX.maxFrontierSkills)
    .map((s) => s.id);
  const mastered = active
    .map((s) => ({ id: s.id, state: states.get(s.id) }))
    .filter((x): x is { id: string; state: SkillState } => x.state?.status === 'mastered');
  const due = mastered
    .filter((x) => x.state.nextReviewAt !== null && x.state.nextReviewAt < dueBefore)
    .sort((a, b) => a.state.nextReviewAt!.getTime() - b.state.nextReviewAt!.getTime())
    .map((x) => x.id);
  const recentCutoff = now.getTime() - ADAPTIVE_MIX.warmupRecentDays * 86_400_000;
  const warm = mastered
    .filter((x) => !due.includes(x.id) && (x.state.masteredAt?.getTime() ?? 0) >= recentCutoff)
    .sort((a, b) => (b.state.masteredAt?.getTime() ?? 0) - (a.state.masteredAt?.getTime() ?? 0))
    .map((x) => x.id);

  const reviewSlots = Math.round(count * ADAPTIVE_MIX.reviewShare);
  const warmupSlots = Math.round(count * ADAPTIVE_MIX.warmupShare);
  const item = (skillId: string, isReview: boolean) => ({
    skillId,
    difficulty: difficultyForState(states.get(skillId)),
    isReview,
  });

  let reviews = due.slice(0, reviewSlots).map((id) => item(id, true));
  let warmups = warm.slice(0, warmupSlots).map((id) => item(id, false));
  let frontierItems: ReturnType<typeof item>[];

  if (frontier.length > 0) {
    const frontierCount = count - reviews.length - warmups.length;
    const split = evenSplit(frontierCount, frontier.length);
    frontierItems = frontier.flatMap((id, i) =>
      Array.from({ length: split[i]! }, () => item(id, false)),
    );
  } else {
    // Everything is mastered: all the due reviews, then warm-ups from any mastered skill.
    frontierItems = [];
    reviews = due.slice(0, count).map((id) => item(id, true));
    const pool = rng.shuffle([
      ...warm,
      ...mastered.map((x) => x.id).filter((id) => !due.includes(id) && !warm.includes(id)),
    ]);
    const rest = count - reviews.length;
    warmups = pool.length
      ? Array.from({ length: rest }, (_, i) => item(pool[i % pool.length]!, false))
      : [];
  }

  // Spread reviews and warm-ups evenly through the shuffled frontier problems.
  const main = rng.shuffle(frontierItems);
  const extras = rng.shuffle([...reviews, ...warmups]);
  const total = main.length + extras.length;
  const out: ReturnType<typeof item>[] = [];
  const slots = new Set(extras.map((_, k) => Math.floor(((k + 0.5) * total) / extras.length)));
  let m = 0;
  let e = 0;
  for (let pos = 0; pos < total; pos++) {
    if ((slots.has(pos) && e < extras.length) || m >= main.length) out.push(extras[e++]!);
    else out.push(main[m++]!);
  }
  return withSeeds(seed, out);
}

/** T6.8: placement settings. */
export const PLACEMENT = {
  /** Target number of problems (15–20 in the plan). */
  targetCount: 16,
  maxCount: 20,
  /** Each sampled skill gets between 1 and this many problems. */
  maxPerSkill: 3,
  /** Placement problems are on-level, not the easiest. */
  difficulty: 2 as Difficulty,
} as const;

/**
 * T6.8: a placement worksheet. Samples active skills from the grade below through the student's
 * grade, gives each the same number of problems (so it adds up to about 16), and keeps them in
 * catalog order, easiest first.
 */
export function buildPlacementWorksheet(opts: {
  skills: readonly FrontierSkill[];
  gradeLevel: number;
  seed: number;
}): ItemSpec[] {
  const picked = pickPlacementSkills(opts.skills, opts.gradeLevel, PLACEMENT.maxCount);
  if (picked.length === 0) return [];
  const perSkill = Math.min(
    PLACEMENT.maxPerSkill,
    Math.max(1, Math.floor(PLACEMENT.targetCount / picked.length)),
  );
  const items = picked.flatMap((s) =>
    Array.from({ length: perSkill }, () => ({
      skillId: s.id,
      difficulty: PLACEMENT.difficulty,
      isReview: false,
    })),
  );
  return withSeeds(opts.seed, items.slice(0, PLACEMENT.maxCount));
}

/**
 * Placement results per skill: a skill counts as known when more of its problems were right
 * than wrong (a tie counts as not known).
 */
export function placementResults(
  answers: readonly { skillId: string; isCorrect: boolean }[],
): Map<string, boolean> {
  const tally = new Map<string, number>();
  for (const a of answers)
    tally.set(a.skillId, (tally.get(a.skillId) ?? 0) + (a.isCorrect ? 1 : -1));
  return new Map([...tally].map(([id, net]) => [id, net > 0]));
}
