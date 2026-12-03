import { MAX_SEED, createRng } from '@mathscript/shared';
import { text, visual } from '../prompt.js';
import { defineGenerator, type Problem } from '../types.js';
import { PICTURE_NOUNS } from '../words.js';

// K.CC.B.5: count objects to answer "how many?".
//   1 — 1 to 5 objects in a line
//   2 — 6 to 10 objects in a line or rows of 5
//   3 — 6 to 10 scattered objects (harder: no order to follow)

export const countObjectsTo10 = defineGenerator({
  key: 'count-objects-to-10',
  version: 1,
  description: 'Count up to 10 pictured objects.',
  generate({ seed, difficulty }): Problem {
    const rng = createRng(seed);
    const n = difficulty === 1 ? rng.int(1, 5) : rng.int(6, 10);
    const noun = rng.pick(PICTURE_NOUNS);
    const arrangement =
      difficulty === 1
        ? 'line'
        : difficulty === 2
          ? rng.pick(['line', 'array'] as const)
          : 'scattered';
    const layoutSeed = arrangement === 'scattered' ? rng.int(0, MAX_SEED) : undefined;
    return {
      prompt: [
        text(`How many ${noun.plural}?`),
        visual({
          kind: 'objects',
          groups: [{ icon: noun.icon, count: n }],
          arrangement,
          ...(layoutSeed === undefined ? {} : { layoutSeed }),
        }),
      ],
      answer: { type: 'integer', value: n },
      explanation: [
        text(
          arrangement === 'scattered'
            ? `Touch each one as you count, so you don't count any twice. There are ${n}.`
            : `Count each one once, from left to right. There ${n === 1 ? 'is' : 'are'} ${n}.`,
        ),
      ],
    };
  },
});
