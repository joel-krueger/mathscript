// Seeded random numbers (T5.1). Every problem is generated from a seed so it can be rebuilt
// exactly: the seed is stored with each worksheet item, and the same seed always gives the same
// problem on the server and in the browser.

/** Seeds fit a Postgres `integer` column: 0 … 2^31 − 1. */
export const MAX_SEED = 0x7fffffff;

export const isValidSeed = (seed: number) =>
  Number.isInteger(seed) && seed >= 0 && seed <= MAX_SEED;

export interface Rng {
  /** A float in [0, 1). */
  next(): number;
  /** An integer in [min, max], inclusive. */
  int(min: number, max: number): number;
  /** A random element. Throws on an empty array. */
  pick<T>(items: readonly T[]): T;
  /** A shuffled copy (Fisher–Yates); the input is not changed. */
  shuffle<T>(items: readonly T[]): T[];
  /** true with probability `p` (default 0.5). */
  bool(p?: number): boolean;
}

/** mulberry32: small, fast, and good enough for generating practice problems. Not for secrets. */
export function createRng(seed: number): Rng {
  if (!isValidSeed(seed)) throw new RangeError(`Seed must be an integer in 0…${MAX_SEED}`);
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => {
    if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
      throw new RangeError(`int(${min}, ${max}): need integers with min ≤ max`);
    }
    return min + Math.floor(next() * (max - min + 1));
  };
  return {
    next,
    int,
    pick: <T>(items: readonly T[]): T => {
      if (items.length === 0) throw new RangeError('pick() from an empty array');
      return items[int(0, items.length - 1)] as T;
    },
    shuffle: <T>(items: readonly T[]): T[] => {
      const copy = [...items];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = int(0, i);
        [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
      }
      return copy;
    },
    bool: (p = 0.5) => next() < p,
  };
}

/**
 * A child seed for item `index` of a worksheet (or a retry of an item). Mixes the two with a
 * 32-bit hash so nearby parents and indexes give unrelated seeds, and stays in 0…MAX_SEED.
 */
export function deriveSeed(parentSeed: number, index: number): number {
  if (!isValidSeed(parentSeed)) throw new RangeError(`Seed must be an integer in 0…${MAX_SEED}`);
  if (!Number.isInteger(index) || index < 0)
    throw new RangeError('index must be a non-negative integer');
  let h = (parentSeed ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h & MAX_SEED;
}

/** A fresh random seed (crypto-quality), for new worksheets. */
export function randomSeed(): number {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return (buf[0] ?? 0) & MAX_SEED;
}
