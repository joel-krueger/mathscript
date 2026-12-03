import { deriveSeed } from '@mathscript/shared';
import { checkAnswer, formatAnswer } from './answers/check.js';
import { generateSet, problemKey } from './set.js';
import {
  DIFFICULTIES,
  problemSchema,
  type Difficulty,
  type Generator,
  type Problem,
} from './types.js';

// The generator test kit (T5.5). Every generator gets the same checks:
//
//   it('passes the generator kit', () => expect(checkGenerator(myGenerator)).toEqual([]));
//
// It returns a list of problems (empty when all is well) rather than throwing, so a failing test
// shows every issue with the seed that caused it.

export interface KitOptions {
  /** Seeds tried per difficulty (default 500). */
  seeds?: number;
  /** Extra rules for this generator; return a message for a bad problem. */
  constraints?: (problem: Problem, difficulty: Difficulty) => string | undefined;
  /** Largest share of repeated problems allowed in a 10-problem set (default 0.1). */
  maxDuplicateShare?: number;
}

const KIT_SEED = 20261203;

export function checkGenerator(gen: Generator, options: KitOptions = {}): string[] {
  const { seeds = 500, constraints, maxDuplicateShare = 0.1 } = options;
  const issues: string[] = [];
  const report = (msg: string) => {
    if (issues.length < 20) issues.push(`${gen.key}: ${msg}`);
  };

  for (const difficulty of DIFFICULTIES) {
    for (let i = 0; i < seeds; i++) {
      const seed = deriveSeed(KIT_SEED + difficulty, i);
      const at = `seed ${seed}, difficulty ${difficulty}`;
      let problem: Problem;
      try {
        problem = gen.generate({ seed, difficulty });
      } catch (err) {
        report(`${at}: threw ${(err as Error).message}`);
        continue;
      }
      // Same inputs, same problem.
      const again = gen.generate({ seed, difficulty });
      if (JSON.stringify(again) !== JSON.stringify(problem)) report(`${at}: not deterministic`);
      // Valid against the schema, and survives being stored as JSON.
      const parsed = problemSchema.safeParse(problem);
      if (!parsed.success) {
        report(`${at}: invalid problem: ${parsed.error.issues.map((x) => x.message).join('; ')}`);
        continue;
      }
      if (JSON.stringify(JSON.parse(JSON.stringify(problem))) !== JSON.stringify(problem)) {
        report(`${at}: doesn't round-trip through JSON`);
      }
      // The formatted answer is accepted by its own checker.
      const typed = formatAnswer(problem.answer);
      const verdict = checkAnswer(problem.answer, typed);
      if (verdict.result !== 'correct') {
        report(`${at}: answer "${typed}" is marked ${verdict.result}`);
      }
      const bad = constraints?.(problem, difficulty);
      if (bad) report(`${at}: ${bad}`);
    }

    // Sets of 10 mostly don't repeat.
    let worst = 0;
    for (let s = 0; s < 20; s++) {
      const set = generateSet(gen, { seed: deriveSeed(KIT_SEED, s), difficulty, count: 10 });
      const dupes = set.length - new Set(set.map((x) => problemKey(x.problem))).size;
      worst = Math.max(worst, dupes / set.length);
    }
    if (worst > maxDuplicateShare) {
      report(`difficulty ${difficulty}: ${Math.round(worst * 100)}% repeats in a 10-problem set`);
    }
  }
  return issues;
}
