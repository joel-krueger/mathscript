import { describe, expect, it } from 'vitest';
import { MAX_SEED, createRng, deriveSeed, randomSeed } from './rng.js';

const take = (seed: number, n = 20) => {
  const rng = createRng(seed);
  return Array.from({ length: n }, () => rng.next());
};

describe('createRng', () => {
  it('the same seed always gives the same sequence', () => {
    expect(take(42)).toEqual(take(42));
    expect(take(0)).toEqual(take(0));
    expect(take(MAX_SEED)).toEqual(take(MAX_SEED));
  });

  it('pins the sequence so stored problems can be rebuilt after refactors', () => {
    const rng = createRng(12345);
    expect([rng.int(1, 100), rng.int(1, 100), rng.int(1, 100), rng.int(1, 100)]).toEqual(
      SNAPSHOT_12345,
    );
  });

  it('different seeds give different sequences', () => {
    expect(take(1)).not.toEqual(take(2));
  });

  it('next() is in [0, 1)', () => {
    for (const x of take(7, 5000)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('int() covers its inclusive range roughly evenly', () => {
    const rng = createRng(99);
    const counts = new Map<number, number>();
    for (let i = 0; i < 6000; i++) {
      const v = rng.int(1, 6);
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    for (const c of counts.values()) expect(c).toBeGreaterThan(800);
    expect(createRng(1).int(5, 5)).toBe(5);
    expect(() => createRng(1).int(3, 2)).toThrow(RangeError);
  });

  it('pick, shuffle, and bool', () => {
    const rng = createRng(5);
    expect(['a', 'b', 'c']).toContain(rng.pick(['a', 'b', 'c']));
    expect(() => rng.pick([])).toThrow(RangeError);
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const shuffled = rng.shuffle(input);
    expect(shuffled.sort()).toEqual(input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(createRng(5).shuffle(input)).toEqual(createRng(5).shuffle(input));
    expect(rng.bool(0)).toBe(false);
    expect(rng.bool(1)).toBe(true);
  });

  it('rejects seeds outside 0…2^31−1', () => {
    for (const bad of [-1, MAX_SEED + 1, 1.5, Number.NaN]) {
      expect(() => createRng(bad)).toThrow(RangeError);
    }
  });
});

describe('deriveSeed', () => {
  it('is deterministic, stays in range, and spreads nearby inputs', () => {
    expect(deriveSeed(42, 3)).toBe(deriveSeed(42, 3));
    const seeds = new Set<number>();
    for (const parent of [0, 1, 2, MAX_SEED]) {
      for (let i = 0; i < 500; i++) {
        const s = deriveSeed(parent, i);
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(MAX_SEED);
        seeds.add(s);
      }
    }
    expect(seeds.size).toBe(2000);
  });

  it('rejects bad input', () => {
    expect(() => deriveSeed(-1, 0)).toThrow(RangeError);
    expect(() => deriveSeed(1, -1)).toThrow(RangeError);
  });
});

it('randomSeed is a valid seed', () => {
  for (let i = 0; i < 100; i++) {
    const s = randomSeed();
    expect(Number.isInteger(s) && s >= 0 && s <= MAX_SEED).toBe(true);
  }
});

// Captured from this implementation. If it changes, every stored problem changes: don't.
const SNAPSHOT_12345 = [98, 31, 49, 82];
