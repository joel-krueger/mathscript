import type { MasteryStatus } from './state.js';

// Frontier skills (T6.6) and placement inference (T6.8, pure part). Pure functions over a small
// view of the catalog, so they're easy to test with fixture graphs.

export interface FrontierSkill {
  id: string;
  grade: number;
  sortOrder: number;
  /** Catalog status: only `active` skills can be practiced. */
  status: 'active' | 'pending' | 'inactive';
  prerequisiteIds: readonly string[];
}

/** A student's status per skill id; skills without an entry are not started. */
export type StatusMap = ReadonlyMap<string, MasteryStatus>;

const bySortOrder = (a: FrontierSkill, b: FrontierSkill) =>
  a.grade - b.grade || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);

/** Has the student shown they know it? needs_review counts: they mastered it once and it's in practice again. */
const known = (status: MasteryStatus | undefined) =>
  status === 'mastered' || status === 'needs_review';

/**
 * Whether a prerequisite is satisfied. An active skill must be known. A pending or inactive skill
 * (no generator) can't be practiced, so it counts as satisfied when its own prerequisites are:
 * a missing generator never blocks the skills after it, and a chain through one still needs the
 * skills before it.
 */
function makeSatisfied(skills: readonly FrontierSkill[], statuses: StatusMap) {
  const byId = new Map(skills.map((s) => [s.id, s]));
  const memo = new Map<string, boolean>();
  const satisfied = (id: string, seen: Set<string> = new Set()): boolean => {
    const cached = memo.get(id);
    if (cached !== undefined) return cached;
    const skill = byId.get(id);
    let ok: boolean;
    if (!skill || seen.has(id))
      ok = true; // unknown id or a cycle: don't block
    else if (skill.status === 'active') ok = known(statuses.get(id));
    else {
      seen.add(id);
      ok = skill.prerequisiteIds.every((p) => satisfied(p, seen));
    }
    memo.set(id, ok);
    return ok;
  };
  return satisfied;
}

/**
 * The skills a student should learn next: active, not mastered, and every prerequisite satisfied.
 * Skills up to the student's grade come first, ordered by grade then sortOrder. If none qualify
 * (everything there is mastered), returns the qualifying skills of the next grade up that has any.
 */
export function getFrontierSkills(
  skills: readonly FrontierSkill[],
  statuses: StatusMap,
  gradeLevel: number,
): FrontierSkill[] {
  const satisfied = makeSatisfied(skills, statuses);
  const frontier = skills
    .filter(
      (s) =>
        s.status === 'active' &&
        statuses.get(s.id) !== 'mastered' &&
        s.prerequisiteIds.every((p) => satisfied(p)),
    )
    .sort(bySortOrder);
  const atOrBelow = frontier.filter((s) => s.grade <= gradeLevel);
  if (atOrBelow.length) return atOrBelow;
  const nextGrade = frontier.find((s) => s.grade > gradeLevel)?.grade;
  return nextGrade === undefined ? [] : frontier.filter((s) => s.grade === nextGrade);
}

/** Every prerequisite of `id`, transitively (not including `id`). */
export function ancestorsOf(skills: readonly FrontierSkill[], id: string): Set<string> {
  const byId = new Map(skills.map((s) => [s.id, s]));
  const out = new Set<string>();
  const stack = [...(byId.get(id)?.prerequisiteIds ?? [])];
  while (stack.length) {
    const p = stack.pop()!;
    if (out.has(p)) continue;
    out.add(p);
    stack.push(...(byId.get(p)?.prerequisiteIds ?? []));
  }
  return out;
}

/**
 * Which skills placement shows the student knows (T6.8). A correct answer on a skill infers
 * mastery of it and all its prerequisites; a wrong answer leaves that skill, and every skill that
 * depends on it, unmastered, even if a later skill was answered correctly. Only active skills are
 * returned (pending ones have no state to store).
 */
export function inferPlacementMastery(
  skills: readonly FrontierSkill[],
  results: ReadonlyMap<string, boolean>,
): Set<string> {
  const wrong = [...results].filter(([, ok]) => !ok).map(([id]) => id);
  const blocked = new Set(wrong);
  for (const s of skills) {
    if (wrong.some((w) => ancestorsOf(skills, s.id).has(w))) blocked.add(s.id);
  }
  const mastered = new Set<string>();
  for (const [id, ok] of results) {
    if (!ok) continue;
    for (const k of [id, ...ancestorsOf(skills, id)]) if (!blocked.has(k)) mastered.add(k);
  }
  const active = new Set(skills.filter((s) => s.status === 'active').map((s) => s.id));
  return new Set([...mastered].filter((id) => active.has(id)));
}

/**
 * Up to `count` active skills to sample in placement, from the grade below through the student's
 * grade, spread evenly through the catalog order so the test covers the whole range.
 */
export function pickPlacementSkills(
  skills: readonly FrontierSkill[],
  gradeLevel: number,
  count: number,
): FrontierSkill[] {
  const pool = skills
    .filter((s) => s.status === 'active' && s.grade >= gradeLevel - 1 && s.grade <= gradeLevel)
    .sort(bySortOrder);
  if (pool.length <= count) return pool;
  const step = pool.length / count;
  return Array.from({ length: count }, (_, i) => pool[Math.floor(i * step + step / 2)]!);
}
