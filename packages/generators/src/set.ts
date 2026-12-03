import { deriveSeed } from '@mathscript/shared';
import { formatAnswer } from './answers/check.js';
import type { Difficulty, Generator, Problem } from './types.js';

// Problem sets (T5.5). A worksheet stores one seed per item; this picks those seeds so a set
// doesn't repeat the same problem.

/**
 * What makes two problems "the same" for a student: the numbers and pictures, not the name in a
 * word problem or how scattered objects happen to be placed.
 */
export function problemKey(problem: Problem): string {
  const parts = problem.prompt.map((p) => {
    if (p.type === 'text') return (p.value.match(/\d+(?:\.\d+)?/g) ?? []).join(',');
    if (p.type === 'math') return p.latex;
    const { layoutSeed: _layout, ...rest } = p.visual as typeof p.visual & { layoutSeed?: number };
    return JSON.stringify(rest);
  });
  return `${parts.join('|')}=>${formatAnswer(problem.answer)}`;
}

export interface SetItem {
  seed: number;
  problem: Problem;
}

/**
 * `count` problems from one set seed. Item i starts at deriveSeed(setSeed, i); if that repeats an
 * earlier problem it tries deriveSeed(itemSeed, attempt) a few times. Generators with very few
 * possible problems may still repeat, which is fine.
 */
export function generateSet(
  generator: Generator,
  { seed, difficulty, count }: { seed: number; difficulty: Difficulty; count: number },
  maxAttempts = 20,
): SetItem[] {
  const seen = new Set<string>();
  const items: SetItem[] = [];
  for (let i = 0; i < count; i++) {
    const base = deriveSeed(seed, i);
    let chosen: SetItem | undefined;
    for (let attempt = 0; attempt <= maxAttempts; attempt++) {
      const itemSeed = attempt === 0 ? base : deriveSeed(base, attempt);
      const problem = generator.generate({ seed: itemSeed, difficulty });
      const key = problemKey(problem);
      chosen ??= { seed: itemSeed, problem };
      if (!seen.has(key)) {
        chosen = { seed: itemSeed, problem };
        seen.add(key);
        break;
      }
    }
    items.push(chosen as SetItem);
  }
  return items;
}
