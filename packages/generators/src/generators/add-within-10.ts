import { createRng } from '@mathscript/shared';
import { math, text, visual, type PromptPart } from '../prompt.js';
import { defineGenerator, type Problem } from '../types.js';
import { PICTURE_NOUNS, fill, pickName } from '../words.js';

// The reference generator (T5.6). Copy this file to start a new one; docs/writing-a-generator.md
// walks through it.
//
// Rules every generator follows:
//   1. All randomness comes from `createRng(seed)`. Never Math.random or the clock: the problem
//      is rebuilt from the stored seed, on the server and in the browser, months later.
//   2. Draw random numbers in a fixed order. Changing what you draw (or the order) changes the
//      problem a stored seed makes, so bump `version` when you do.
//   3. Return data only: prompt parts, an answer spec, and an explanation.
//
// Difficulty for this skill (K.OA.A.2 / K.OA.A.5):
//   1 — sums up to 5, with a picture of the two groups
//   2 — sums 6 to 10, as an equation or a short word problem
//   3 — a missing addend: 3 + ? = 8

export const addWithin10 = defineGenerator({
  key: 'add-within-10',
  version: 1,
  description: 'Addition with sums to 10; level 3 asks for a missing addend.',
  generate({ seed, difficulty }): Problem {
    const rng = createRng(seed);

    if (difficulty === 1) {
      // Both groups have at least one object so the picture shows two groups.
      const a = rng.int(1, 4);
      const b = rng.int(1, 5 - a);
      const noun = rng.pick(PICTURE_NOUNS);
      return {
        prompt: [
          visual({
            kind: 'objects',
            groups: [
              { icon: noun.icon, count: a },
              { icon: noun.icon, count: b },
            ],
            arrangement: 'line',
          }),
          math(`${a} + ${b} = \\, ?`),
        ],
        answer: { type: 'integer', value: a + b },
        explanation: [text(`Count them all: ${a} and ${b} more make ${a + b}.`)],
      };
    }

    if (difficulty === 2) {
      const sum = rng.int(6, 10);
      const a = rng.int(1, sum - 1);
      const b = sum - a;
      // Half the time, a word problem. Draw the word-problem pieces either way so the numbers a
      // seed makes don't depend on which form it picked.
      const asWords = rng.bool();
      const name = pickName(rng);
      const noun = rng.pick(PICTURE_NOUNS);
      const prompt: PromptPart[] = asWords
        ? [
            text(
              fill('{name} has {a}. {name} gets {b} more {bThings}. How many {things} now?', {
                name,
                a: [a, noun],
                b,
                bThings: b === 1 ? noun.singular : noun.plural,
                things: noun.plural,
              }),
            ),
          ]
        : [math(`${a} + ${b} = \\, ?`)];
      return {
        prompt,
        answer: { type: 'integer', value: sum },
        explanation: [
          text(`Start at ${a} and count on ${b}:`),
          math(countOn(a, b)),
          text(`So ${a} + ${b} = ${sum}.`),
        ],
      };
    }

    // Difficulty 3: a missing addend. The known part can be 0, but the missing part can't, so
    // the answer is never the trivial "add nothing".
    const total = rng.int(3, 10);
    const known = rng.int(0, total - 1);
    const missing = total - known;
    return {
      prompt: [text('What number is missing?'), math(`${known} + \\square = ${total}`)],
      answer: { type: 'integer', value: missing },
      explanation: [
        text(`Start at ${known} and count up to ${total}. You count ${missing} more.`),
        math(`${known} + ${missing} = ${total}`),
      ],
    };
  },
});

/** "5, 6, 7, 8" for counting on from 5 by 3. */
function countOn(start: number, by: number): string {
  return Array.from({ length: by + 1 }, (_, i) => start + i).join(',\\ ');
}
