import type { Rng } from '@mathscript/shared';

// Multiple-choice distractors (T5.8): wrong answers a student might really give, so a wrong
// pick tells the teacher something.

/** Produces candidate wrong answers for `correct`. Candidates may repeat or equal `correct`. */
export type DistractorStrategy = (correct: number, rng: Rng) => number[];

export const offByOne: DistractorStrategy = (c) => [c - 1, c + 1];
export const offByTen: DistractorStrategy = (c) => [c - 10, c + 10];
/** 23 -> 32. */
export const reversedDigits: DistractorStrategy = (c) => {
  const r = Number(String(Math.abs(c)).split('').reverse().join('')) * Math.sign(c);
  return [r];
};
/** The result of the other operation: for a + b, also a − b, b − a, a × b. */
export const operationSwap =
  (a: number, b: number): DistractorStrategy =>
  () => [a + b, a - b, b - a, a * b];
/** Column addition without carrying: 27 + 15 -> 32 (7 + 5 = 12, the 1 is dropped). */
export const forgotToRegroup =
  (a: number, b: number): DistractorStrategy =>
  () => {
    let result = 0;
    let place = 1;
    let x = Math.abs(a);
    let y = Math.abs(b);
    while (x > 0 || y > 0) {
      result += (((x % 10) + (y % 10)) % 10) * place;
      x = Math.floor(x / 10);
      y = Math.floor(y / 10);
      place *= 10;
    }
    return [result];
  };

/**
 * Up to `count` unique wrong answers: from the strategies first (in order), then random nearby
 * numbers to fill up. Never includes `correct`; below `min` (default 0) is skipped.
 */
export function makeDistractors(
  correct: number,
  strategies: DistractorStrategy[],
  rng: Rng,
  { count = 3, min = 0 }: { count?: number; min?: number } = {},
): number[] {
  const out: number[] = [];
  const add = (v: number) => {
    if (out.length < count && Number.isFinite(v) && v !== correct && v >= min && !out.includes(v)) {
      out.push(v);
    }
  };
  for (const strategy of strategies) {
    for (const v of rng.shuffle(strategy(correct, rng))) add(v);
  }
  const spread = Math.max(3, Math.ceil(Math.abs(correct) * 0.2));
  for (let tries = 0; out.length < count && tries < 200; tries++) {
    add(correct + rng.int(-spread, spread));
  }
  for (let v = correct + 1; out.length < count; v++) add(v);
  return out;
}

/** Shuffles the correct answer in with the distractors. */
export function multipleChoice(correct: string, distractors: string[], rng: Rng) {
  const options = rng.shuffle([correct, ...distractors]);
  return { type: 'multipleChoice' as const, options, correctIndex: options.indexOf(correct) };
}
