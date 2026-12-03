import { describe, expect, it } from 'vitest';
import { checkGenerator } from '../kit.js';
import type { Problem } from '../types.js';
import { listGenerators } from '../registry.js';
import { addWithin10 } from './add-within-10.js';
import { addWithin5 } from './add-within-5.js';
import { compareNumbersTo10 } from './compare-numbers-to-10.js';
import { countObjectsTo10 } from './count-objects-to-10.js';
import { subtractWithin5 } from './subtract-within-5.js';

const intAnswer = (p: Problem) => (p.answer.type === 'integer' ? p.answer.value : NaN);
const numbersIn = (p: Problem) =>
  p.prompt.flatMap((part) =>
    part.type === 'math' ? (part.latex.match(/\d+/g) ?? []).map(Number) : [],
  );
const visualOf = (p: Problem) => p.prompt.find((x) => x.type === 'visual');

describe('every registered generator passes the kit (T5.5)', () => {
  it.each(listGenerators().map((g) => [g.key, g] as const))('%s', (_, gen) => {
    expect(checkGenerator(gen)).toEqual([]);
  });
});

describe('add-within-10 (T5.6)', () => {
  it('keeps to each level’s range', () => {
    const issues = checkGenerator(addWithin10, {
      constraints: (p, d) => {
        const ans = intAnswer(p);
        if (d === 1 && !(ans >= 2 && ans <= 5 && visualOf(p))) return `level 1 sum ${ans}`;
        if (d === 2 && !(ans >= 6 && ans <= 10)) return `level 2 sum ${ans}`;
        if (d === 3) {
          const [known, total] = numbersIn(p);
          if (!(ans >= 1 && total! <= 10 && known! + ans === total)) return 'bad missing addend';
        }
        return undefined;
      },
    });
    expect(issues).toEqual([]);
  });

  it('a pinned seed keeps making the same problem (bump version if this changes)', () => {
    expect(addWithin10.generate({ seed: 12345, difficulty: 3 })).toMatchSnapshot();
  });
});

describe('the other Kindergarten generators', () => {
  it('add-within-5 sums stay within 5', () => {
    expect(
      checkGenerator(addWithin5, {
        constraints: (p) =>
          numbersIn(p).some((n) => n > 5) || intAnswer(p) > 5 ? 'over 5' : undefined,
      }),
    ).toEqual([]);
  });

  it('subtract-within-5 never goes negative and level 1 crosses out', () => {
    expect(
      checkGenerator(subtractWithin5, {
        constraints: (p, d) => {
          const ans = intAnswer(p);
          if (ans < 0 || ans > 5) return `answer ${ans}`;
          const v = visualOf(p);
          if (
            d === 1 &&
            !(v?.type === 'visual' && v.visual.kind === 'objects' && v.visual.crossedOut)
          ) {
            return 'level 1 has no crossed-out picture';
          }
          return undefined;
        },
      }),
    ).toEqual([]);
  });

  it('count-objects-to-10 matches its picture; level 3 is scattered', () => {
    expect(
      checkGenerator(countObjectsTo10, {
        constraints: (p, d) => {
          const v = visualOf(p);
          if (v?.type !== 'visual' || v.visual.kind !== 'objects') return 'no objects';
          const count = v.visual.groups[0]!.count;
          if (count !== intAnswer(p)) return 'answer doesn’t match the picture';
          const [lo, hi] = d === 1 ? [1, 5] : [6, 10];
          if (count < lo || count > hi) return `count ${count}`;
          if ((d === 3) !== (v.visual.arrangement === 'scattered')) return 'arrangement';
          if (d === 3 && v.visual.layoutSeed === undefined) return 'no layoutSeed';
          return undefined;
        },
      }),
    ).toEqual([]);
  });

  it('compare-numbers-to-10 answers agree with the numbers and include all three signs', () => {
    const seen = new Set<string>();
    expect(
      checkGenerator(compareNumbersTo10, {
        constraints: (p) => {
          if (p.answer.type !== 'comparison') return 'not a comparison';
          seen.add(p.answer.value);
          const [a, b] = (p.explanation?.find((x) => x.type === 'math') as { latex: string }).latex
            .split(/\s+/)
            .filter((t) => /^\d+$/.test(t))
            .map(Number);
          const want = a! < b! ? '<' : a! > b! ? '>' : '=';
          return want === p.answer.value && a! <= 10 && b! <= 10
            ? undefined
            : `${a} ${p.answer.value} ${b}`;
        },
      }),
    ).toEqual([]);
    expect([...seen].sort()).toEqual(['<', '=', '>']);
  });
});
