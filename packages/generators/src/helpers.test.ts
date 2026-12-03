import { describe, expect, it } from 'vitest';
import { createRng } from '@mathscript/shared';
import {
  forgotToRegroup,
  makeDistractors,
  multipleChoice,
  offByOne,
  operationSwap,
  reversedDigits,
} from './distractors.js';
import { NAMES, NOUNS, countNoun, fill, pickNames } from './words.js';
import { generateSet, problemKey } from './set.js';
import { checkGenerator } from './kit.js';
import { text } from './prompt.js';
import { defineGenerator } from './types.js';

describe('distractors (T5.8)', () => {
  it('uses the strategies first, is unique, and never includes the answer', () => {
    for (let seed = 0; seed < 200; seed++) {
      const d = makeDistractors(7, [offByOne, operationSwap(3, 4)], createRng(seed));
      expect(d).toHaveLength(3);
      expect(new Set(d).size).toBe(3);
      expect(d).not.toContain(7);
      expect(d.every((v) => v >= 0)).toBe(true);
      expect(d).toEqual(expect.arrayContaining([6, 8]));
    }
  });

  it('fills up with nearby numbers and respects the minimum', () => {
    const d = makeDistractors(0, [], createRng(1), { count: 4 });
    expect(d).toHaveLength(4);
    expect(d.every((v) => v > 0)).toBe(true);
  });

  it('models real mistakes', () => {
    expect(reversedDigits(23, createRng(1))).toEqual([32]);
    expect(forgotToRegroup(27, 15)(42, createRng(1))).toEqual([32]);
  });

  it('builds a multiple-choice spec with the answer at correctIndex', () => {
    const spec = multipleChoice('7', ['6', '8', '10'], createRng(3));
    expect(spec.options).toHaveLength(4);
    expect(spec.options[spec.correctIndex]).toBe('7');
  });
});

describe('word templates (T5.9)', () => {
  const apple = NOUNS.find((n) => n.singular === 'apple')!;
  const mouse = NOUNS.find((n) => n.singular === 'mouse')!;

  it('pluralizes, including irregular nouns', () => {
    expect(countNoun(1, apple)).toBe('1 apple');
    expect(countNoun(0, apple)).toBe('0 apples');
    expect(countNoun(3, mouse)).toBe('3 mice');
    expect(fill('{name} has {n}.', { name: 'Kai', n: [2, mouse] })).toBe('Kai has 2 mice.');
  });

  it('throws on a missing variable', () => {
    expect(() => fill('{name} has {n}.', { name: 'Kai' })).toThrow(/\{n\}/);
  });

  it('has a varied name list and picks distinct names', () => {
    expect(new Set(NAMES).size).toBe(NAMES.length);
    expect(NAMES.length).toBeGreaterThanOrEqual(20);
    const two = pickNames(createRng(5), 2);
    expect(two[0]).not.toBe(two[1]);
  });
});

describe('generateSet and the kit (T5.5)', () => {
  const tiny = defineGenerator({
    key: 'tiny',
    version: 1,
    description: 'Only three possible problems.',
    generate: ({ seed }) => {
      const n = seed % 3;
      return { prompt: [text(`What is ${n}?`)], answer: { type: 'integer', value: n } };
    },
  });

  it('a set is deterministic', () => {
    const a = generateSet(tiny, { seed: 9, difficulty: 1, count: 3 });
    expect(generateSet(tiny, { seed: 9, difficulty: 1, count: 3 })).toEqual(a);
  });

  it('rerolls repeats while it can', () => {
    const set = generateSet(tiny, { seed: 9, difficulty: 1, count: 3 });
    expect(new Set(set.map((x) => problemKey(x.problem))).size).toBe(3);
  });

  it('ignores names and scattered layouts when comparing problems', () => {
    expect(
      problemKey({ prompt: [text('Kai has 3.')], answer: { type: 'integer', value: 3 } }),
    ).toBe(problemKey({ prompt: [text('Nia has 3.')], answer: { type: 'integer', value: 3 } }));
  });

  it('reports broken generators', () => {
    const broken = defineGenerator({
      key: 'broken',
      version: 1,
      description: 'Wrong in several ways.',
      generate: ({ seed }) => ({
        prompt: [text(`seed ${seed}`)],
        answer: { type: 'integer', value: seed % 2 === 0 ? 1.5 : Math.random() > 2 ? 0 : 1 },
      }),
    });
    const issues = checkGenerator(broken, { seeds: 10 });
    expect(issues.some((i) => i.includes('invalid problem'))).toBe(true);
    expect(checkGenerator(tiny, { seeds: 10 }).some((i) => i.includes('repeats'))).toBe(true);
  });
});
