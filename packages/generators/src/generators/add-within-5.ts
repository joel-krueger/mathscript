import { createRng } from '@mathscript/shared';
import { math, text, visual } from '../prompt.js';
import { defineGenerator, type Problem } from '../types.js';
import { PICTURE_NOUNS, fill, pickName } from '../words.js';

// K.OA.A.5: fluently add within 5.
//   1 — a picture of two groups and the equation
//   2 — an equation (0 + b allowed)
//   3 — a word problem or a missing addend

export const addWithin5 = defineGenerator({
  key: 'add-within-5',
  version: 1,
  description: 'Addition with sums to 5.',
  generate({ seed, difficulty }): Problem {
    const rng = createRng(seed);
    const explanation = (a: number, b: number) => [
      text(`${a} and ${b} more make ${a + b}.`),
      math(`${a} + ${b} = ${a + b}`),
    ];

    if (difficulty === 1) {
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
        explanation: explanation(a, b),
      };
    }

    if (difficulty === 2) {
      const a = rng.int(0, 5);
      const b = rng.int(0, 5 - a);
      return {
        prompt: [math(`${a} + ${b} = \\, ?`)],
        answer: { type: 'integer', value: a + b },
        explanation: explanation(a, b),
      };
    }

    const a = rng.int(1, 4);
    const b = rng.int(1, 5 - a);
    const asWords = rng.bool();
    const name = pickName(rng);
    const noun = rng.pick(PICTURE_NOUNS);
    if (asWords) {
      return {
        prompt: [
          text(
            fill('{name} sees {a} and {b}. How many {things} in all?', {
              name,
              a: [a, noun],
              b: [b, noun],
              things: noun.plural,
            }),
          ),
        ],
        answer: { type: 'integer', value: a + b },
        explanation: explanation(a, b),
      };
    }
    return {
      prompt: [text('What number is missing?'), math(`${a} + \\square = ${a + b}`)],
      answer: { type: 'integer', value: b },
      explanation: [
        text(`Count up from ${a} to ${a + b}: that's ${b} more.`),
        math(`${a} + ${b} = ${a + b}`),
      ],
    };
  },
});
