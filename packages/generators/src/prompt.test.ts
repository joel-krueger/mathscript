import { describe, expect, it } from 'vitest';
import { promptPartSchema, visualSchema } from './prompt.js';

describe('visual schemas (T5.4)', () => {
  it.each([
    { kind: 'objects', groups: [{ icon: 'apple', count: 3 }], arrangement: 'line' },
    {
      kind: 'objects',
      groups: [{ icon: 'star', count: 9 }],
      arrangement: 'scattered',
      layoutSeed: 42,
    },
    { kind: 'objects', groups: [{ icon: 'fish', count: 5 }], arrangement: 'line', crossedOut: 2 },
    { kind: 'numberLine', min: 0, max: 10, step: 1, points: [3], jumps: [{ from: 3, to: 7 }] },
    { kind: 'numberLine', min: 0, max: 1, step: 0.25, labels: 'ends' },
    { kind: 'tenFrame', filled: 7 },
    { kind: 'tenFrame', filled: 14, frames: 2 },
    { kind: 'baseTen', hundreds: 1, tens: 2, ones: 3 },
  ])('accepts %o', (v) => expect(visualSchema.safeParse(v).success).toBe(true));

  it.each([
    { kind: 'objects', groups: [], arrangement: 'line' },
    { kind: 'objects', groups: [{ icon: 'dragon', count: 3 }], arrangement: 'line' },
    { kind: 'objects', groups: [{ icon: 'apple', count: 31 }], arrangement: 'line' },
    { kind: 'numberLine', min: 5, max: 5, step: 1 },
    { kind: 'numberLine', min: 0, max: 100, step: 1 },
    { kind: 'numberLine', min: 0, max: 10, step: 0 },
    { kind: 'tenFrame', filled: 21 },
    { kind: 'tenFrame', filled: 3, frames: 3 },
    { kind: 'baseTen', hundreds: 10, tens: 0, ones: 0 },
    { kind: 'pieChart' },
    { kind: 'tenFrame', filled: 3, extra: true },
  ])('rejects %o', (v) => expect(visualSchema.safeParse(v).success).toBe(false));
});

describe('prompt parts', () => {
  it('accepts text, math and visuals; rejects markup-ish unknown types', () => {
    expect(promptPartSchema.safeParse({ type: 'text', value: 'How many?' }).success).toBe(true);
    expect(promptPartSchema.safeParse({ type: 'math', latex: '3 + 4' }).success).toBe(true);
    expect(
      promptPartSchema.safeParse({ type: 'visual', visual: { kind: 'tenFrame', filled: 3 } })
        .success,
    ).toBe(true);
    expect(promptPartSchema.safeParse({ type: 'html', value: '<b>x</b>' }).success).toBe(false);
    expect(promptPartSchema.safeParse({ type: 'text', value: '' }).success).toBe(false);
  });
});
