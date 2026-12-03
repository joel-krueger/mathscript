import { describe, expect, it } from 'vitest';
import { answerSpecSchema, type AnswerSpec } from './spec.js';
import { checkAnswer, formatAnswer } from './check.js';

type Verdict = 'correct' | 'incorrect' | 'invalid' | 'simplest';
type Case = [AnswerSpec, string, Verdict];

const int = (value: number): AnswerSpec => ({ type: 'integer', value });
const dec = (value: number): AnswerSpec => ({ type: 'decimal', value });
const frac = (n: number, d: number, requireSimplest?: boolean): AnswerSpec => ({
  type: 'fraction',
  numerator: n,
  denominator: d,
  ...(requireSimplest ? { requireSimplest } : {}),
});
const mc: AnswerSpec = { type: 'multipleChoice', options: ['3', '5', '7'], correctIndex: 1 };
const cmp = (value: '<' | '>' | '='): AnswerSpec => ({ type: 'comparison', value });
const list: AnswerSpec = { type: 'orderedList', values: [2, 5, 1200] };

// K–5 types (T5.3).
const basic: Case[] = [
  [int(7), '7', 'correct'],
  [int(7), ' 7 ', 'correct'],
  [int(7), '07', 'correct'],
  [int(7), '8', 'incorrect'],
  [int(7), '7.0', 'correct'],
  [int(7), 'seven', 'invalid'],
  [int(7), '', 'invalid'],
  [int(-3), '−3', 'correct'],
  [int(-3), '-3', 'correct'],
  [int(-3), '3', 'incorrect'],
  [int(1200), '1,200', 'correct'],
  [int(1200), '1200', 'correct'],
  [int(12), '7.5', 'incorrect'],
  [dec(0.5), '0.5', 'correct'],
  [dec(0.5), '.5', 'correct'],
  [dec(0.5), '0.50', 'correct'],
  [dec(0.5), '0.6', 'incorrect'],
  [dec(2.25), '2.25', 'correct'],
  [dec(0.1 + 0.2), '0.3', 'correct'],
  [dec(3), 'abc', 'invalid'],
  [frac(1, 2), '1/2', 'correct'],
  [frac(1, 2), '2/4', 'correct'],
  [frac(1, 2), ' 1 / 2 ', 'correct'],
  [frac(1, 2), '0.5', 'correct'],
  [frac(1, 2), '1/3', 'incorrect'],
  [frac(1, 2, true), '2/4', 'simplest'],
  [frac(1, 2, true), '1/2', 'correct'],
  [frac(1, 2, true), '0.5', 'simplest'],
  [frac(3, 4), '3/0', 'invalid'],
  [frac(3, 4), '3//4', 'invalid'],
  [frac(4, 2), '2', 'correct'],
  [mc, '5', 'correct'],
  [mc, ' 5 ', 'correct'],
  [mc, '3', 'incorrect'],
  [mc, '9', 'invalid'],
  [cmp('<'), '<', 'correct'],
  [cmp('<'), 'less than', 'correct'],
  [cmp('<'), '>', 'incorrect'],
  [cmp('>'), 'greater', 'correct'],
  [cmp('='), '=', 'correct'],
  [cmp('='), 'equal', 'correct'],
  [cmp('='), 'maybe', 'invalid'],
  [list, '2, 5, 1200', 'correct'],
  [list, '2 5 1,200', 'correct'],
  [list, '2; 5; 1200', 'correct'],
  [list, '5, 2, 1200', 'incorrect'],
  [list, '2, 5', 'incorrect'],
  [list, '2, five, 1200', 'invalid'],
];

const mixed = (n: number, d: number, requireSimplest?: boolean): AnswerSpec => ({
  type: 'mixedNumber',
  numerator: n,
  denominator: d,
  ...(requireSimplest ? { requireSimplest } : {}),
});
const expr = (e: string, variables: string[] = ['x']): AnswerSpec => ({
  type: 'expression',
  expr: e,
  variables,
});

// Grades 6–8 types (T5.3b).
const advanced: Case[] = [
  [mixed(7, 2), '3 1/2', 'correct'],
  [mixed(7, 2), '7/2', 'correct'],
  [mixed(7, 2), '3.5', 'correct'],
  [mixed(7, 2), '3 2/4', 'correct'],
  [mixed(7, 2, true), '3 2/4', 'simplest'],
  [mixed(7, 2), '3 1/3', 'incorrect'],
  [mixed(-7, 2), '-3 1/2', 'correct'],
  [{ type: 'ratio', a: 2, b: 3 }, '2:3', 'correct'],
  [{ type: 'ratio', a: 2, b: 3 }, '4:6', 'correct'],
  [{ type: 'ratio', a: 2, b: 3, requireSimplest: true }, '4:6', 'simplest'],
  [{ type: 'ratio', a: 2, b: 3 }, '2 to 3', 'correct'],
  [{ type: 'ratio', a: 2, b: 3 }, '3:2', 'incorrect'],
  [{ type: 'ratio', a: 2, b: 3 }, '2-3', 'invalid'],
  [{ type: 'percent', value: 25 }, '25%', 'correct'],
  [{ type: 'percent', value: 25 }, '25', 'correct'],
  [{ type: 'percent', value: 25 }, '25.0 %', 'correct'],
  [{ type: 'percent', value: 25 }, '0.25', 'incorrect'],
  [{ type: 'percent', value: 12.5 }, '12.5%', 'correct'],
  [{ type: 'coordinate', x: 3, y: -2 }, '(3, -2)', 'correct'],
  [{ type: 'coordinate', x: 3, y: -2 }, '3,-2', 'correct'],
  [{ type: 'coordinate', x: 3, y: -2 }, '(-2, 3)', 'incorrect'],
  [{ type: 'coordinate', x: 3, y: -2 }, '(3)', 'invalid'],
  [expr('2x + 6'), '2x+6', 'correct'],
  [expr('2x + 6'), '2(x + 3)', 'correct'],
  [expr('2x + 6'), '6 + 2*x', 'correct'],
  [expr('2x + 6'), 'x + x + 6', 'correct'],
  [expr('2x + 6'), '2x + 3', 'incorrect'],
  [expr('2x + 6'), '2(x + 3', 'invalid'],
  [expr('2x + 6'), '2y + 6', 'invalid'],
  [expr('x^2 - 9'), '(x - 3)(x + 3)', 'correct'],
  [expr('x^2 - 9'), '(x - 3)^2', 'incorrect'],
  [expr('3a + 2b', ['a', 'b']), '2b + 3a', 'correct'],
  [expr('3a + 2b', ['a', 'b']), 'a + a + a + b + b', 'correct'],
  [expr('3a + 2b', ['a', 'b']), '5ab', 'incorrect'],
  [expr('x/2'), '0.5x', 'correct'],
  [expr('x/2'), '1/2 x', 'correct'],
  [expr('4x - x'), '3x', 'correct'],
  [expr('x'), '+', 'invalid'],
  [{ type: 'equationSolution', variable: 'x', value: 4 }, 'x = 4', 'correct'],
  [{ type: 'equationSolution', variable: 'x', value: 4 }, '4', 'correct'],
  [{ type: 'equationSolution', variable: 'x', value: 4 }, '4 = x', 'correct'],
  [{ type: 'equationSolution', variable: 'x', value: 4 }, 'x=5', 'incorrect'],
  [{ type: 'equationSolution', variable: 'x', value: 4 }, 'y = 4', 'invalid'],
  [{ type: 'equationSolution', variable: 'x', value: 0.5 }, 'x = 1/2', 'correct'],
  [{ type: 'inequality', variable: 'x', op: '>', value: 3 }, 'x > 3', 'correct'],
  [{ type: 'inequality', variable: 'x', op: '>', value: 3 }, '3 < x', 'correct'],
  [{ type: 'inequality', variable: 'x', op: '>', value: 3 }, 'x >= 3', 'incorrect'],
  [{ type: 'inequality', variable: 'x', op: '<=', value: -2 }, 'x ≤ -2', 'correct'],
  [{ type: 'inequality', variable: 'x', op: '<=', value: -2 }, 'x ≤ 2', 'incorrect'],
  [{ type: 'inequality', variable: 'x', op: '>', value: 3 }, 'x is big', 'invalid'],
];

function expectVerdict([spec, raw, want]: Case) {
  const got = checkAnswer(spec, raw);
  if (want === 'simplest') {
    expect(got).toEqual({ result: 'incorrect', message: expect.stringMatching(/simplest/) });
  } else {
    expect(got.result).toBe(want);
  }
  if (got.result === 'invalid') expect(got.message).toBeTruthy();
}

describe('checkAnswer, K–5 types (T5.3)', () => {
  it('has at least 40 cases', () => expect(basic.length).toBeGreaterThanOrEqual(40));
  it.each(basic)('%o: %j → %s', (spec, raw, want) => expectVerdict([spec, raw, want]));
});

describe('checkAnswer, grades 6–8 types (T5.3b)', () => {
  it('has at least 40 cases', () => expect(advanced.length).toBeGreaterThanOrEqual(40));
  it.each(advanced)('%o: %j → %s', (spec, raw, want) => expectVerdict([spec, raw, want]));
});

describe('formatAnswer', () => {
  const specs = [...basic, ...advanced].map(([s]) => s);
  it.each(specs)('%o: its own format is correct and the spec is valid', (spec) => {
    expect(answerSpecSchema.safeParse(spec).success).toBe(true);
    expect(checkAnswer(spec, formatAnswer(spec))).toEqual({ result: 'correct' });
  });

  it('writes answers the way students would', () => {
    expect(formatAnswer(mixed(7, 2))).toBe('3 1/2');
    expect(formatAnswer(frac(2, 4, true))).toBe('1/2');
    expect(formatAnswer({ type: 'percent', value: 25 })).toBe('25%');
    expect(formatAnswer({ type: 'coordinate', x: 3, y: -2 })).toBe('(3, -2)');
    expect(formatAnswer({ type: 'inequality', variable: 'x', op: '>=', value: 3 })).toBe('x >= 3');
  });
});

describe('answerSpecSchema', () => {
  it('rejects bad specs', () => {
    const bad: unknown[] = [
      { type: 'integer', value: 1.5 },
      { type: 'fraction', numerator: 1, denominator: 0 },
      { type: 'multipleChoice', options: ['a', 'b'], correctIndex: 2 },
      { type: 'multipleChoice', options: ['a', 'a'], correctIndex: 0 },
      { type: 'expression', expr: 'x', variables: ['xy'] },
      { type: 'comparison', value: '≠' },
      { type: 'nope' },
    ];
    for (const spec of bad)
      expect(answerSpecSchema.safeParse(spec).success, JSON.stringify(spec)).toBe(false);
  });
});
