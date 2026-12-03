import { createRng } from '@mathscript/shared';
import { math, text, visual } from '../prompt.js';
import { defineGenerator, type Problem } from '../types.js';
import { PICTURE_NOUNS, fill, pickName } from '../words.js';

// K.OA.A.5: fluently subtract within 5.
//   1 — a picture with some objects crossed out
//   2 — an equation
//   3 — a word problem or a missing number: 5 − ? = 2

export const subtractWithin5 = defineGenerator({
  key: 'subtract-within-5',
  version: 1,
  description: 'Subtraction from numbers up to 5.',
  generate({ seed, difficulty }): Problem {
    const rng = createRng(seed);
    const explanation = (a: number, b: number) => [
      text(`Start with ${a} and take away ${b}. ${a - b} ${a - b === 1 ? 'is' : 'are'} left.`),
      math(`${a} - ${b} = ${a - b}`),
    ];

    if (difficulty === 1) {
      const a = rng.int(2, 5);
      const b = rng.int(1, a - 1);
      const noun = rng.pick(PICTURE_NOUNS);
      return {
        prompt: [
          visual({
            kind: 'objects',
            groups: [{ icon: noun.icon, count: a }],
            arrangement: 'line',
            crossedOut: b,
          }),
          math(`${a} - ${b} = \\, ?`),
        ],
        answer: { type: 'integer', value: a - b },
        explanation: explanation(a, b),
      };
    }

    if (difficulty === 2) {
      const a = rng.int(1, 5);
      const b = rng.int(0, a);
      return {
        prompt: [math(`${a} - ${b} = \\, ?`)],
        answer: { type: 'integer', value: a - b },
        explanation: explanation(a, b),
      };
    }

    const a = rng.int(2, 5);
    const b = rng.int(1, a - 1);
    const asWords = rng.bool();
    const name = pickName(rng);
    const noun = rng.pick(PICTURE_NOUNS);
    if (asWords) {
      return {
        prompt: [
          text(
            fill('{name} has {a}. {name} gives away {b}. How many {things} are left?', {
              name,
              a: [a, noun],
              b: [b, noun],
              things: noun.plural,
            }),
          ),
        ],
        answer: { type: 'integer', value: a - b },
        explanation: explanation(a, b),
      };
    }
    return {
      prompt: [text('What number is missing?'), math(`${a} - \\square = ${a - b}`)],
      answer: { type: 'integer', value: b },
      explanation: [
        text(`Take away enough from ${a} to leave ${a - b}: that's ${b}.`),
        math(`${a} - ${b} = ${a - b}`),
      ],
    };
  },
});
