import { createRng } from '@mathscript/shared';
import { math, text, visual } from '../prompt.js';
import { defineGenerator, type Problem } from '../types.js';
import { PICTURE_NOUNS } from '../words.js';

// K.CC.C.6–7: compare numbers to 10. The answer is <, >, or =.
//   1 — two groups of pictured objects (1–5)
//   2 — two numerals 0–10
//   3 — a ten-frame against a numeral, 0–10

export const compareNumbersTo10 = defineGenerator({
  key: 'compare-numbers-to-10',
  version: 1,
  description: 'Compare two numbers up to 10 with <, >, or =.',
  generate({ seed, difficulty }): Problem {
    const rng = createRng(seed);
    const [lo, hi] = difficulty === 1 ? [1, 5] : [0, 10];
    const a = rng.int(lo, hi);
    // About one in five problems are equal; otherwise pick a different number.
    const b = rng.bool(0.2) ? a : pickOther(rng.int(lo, hi - 1), a);
    const op = a < b ? '<' : a > b ? '>' : '=';
    const word = op === '<' ? 'less than' : op === '>' ? 'greater than' : 'equal to';
    const ask = text('Write <, >, or =.');
    const explanation = [text(`${a} is ${word} ${b}.`), math(`${a} ${op} ${b}`)];

    if (difficulty === 1) {
      const noun = rng.pick(PICTURE_NOUNS);
      return {
        prompt: [
          ask,
          visual({
            kind: 'objects',
            groups: [
              { icon: noun.icon, count: a },
              { icon: noun.icon, count: b },
            ],
            arrangement: 'line',
          }),
          math(`${a} \\;\\square\\; ${b}`),
        ],
        answer: { type: 'comparison', value: op },
        explanation,
      };
    }
    if (difficulty === 2) {
      return {
        prompt: [ask, math(`${a} \\;\\square\\; ${b}`)],
        answer: { type: 'comparison', value: op },
        explanation,
      };
    }
    return {
      prompt: [
        text(`Compare the ten-frame with ${b}. Write <, >, or =.`),
        visual({ kind: 'tenFrame', filled: a }),
        math(`\\text{ten-frame} \\;\\square\\; ${b}`),
      ],
      answer: { type: 'comparison', value: op },
      explanation: [
        text(`The ten-frame shows ${a}. ${a} is ${word} ${b}.`),
        math(`${a} ${op} ${b}`),
      ],
    };
  },
});

/** A number in [lo, hi] other than `a`, from a draw in [lo, hi − 1]. */
const pickOther = (draw: number, a: number) => (draw >= a ? draw + 1 : draw);
