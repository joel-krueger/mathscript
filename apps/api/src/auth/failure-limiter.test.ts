import { describe, expect, it } from 'vitest';
import { FailureLimiter } from './failure-limiter.js';

describe('FailureLimiter', () => {
  function limiter(max = 3, windowMs = 60_000) {
    let now = 1_000_000;
    const l = new FailureLimiter({ max, windowMs, maxKeys: 5 }, () => now);
    return { l, advance: (ms: number) => (now += ms) };
  }

  it('locks a key after max failures within the window, per key', () => {
    const { l } = limiter(3);
    l.recordFailure('MATH23');
    l.recordFailure('MATH23');
    expect(l.lockedForSeconds('MATH23')).toBe(0);
    l.recordFailure('MATH23');
    expect(l.lockedForSeconds('MATH23')).toBe(60);
    expect(l.lockedForSeconds('OTHER2')).toBe(0);
  });

  it('unlocks once the counted failures age out of the window', () => {
    const { l, advance } = limiter(2, 60_000);
    l.recordFailure('k');
    advance(30_000);
    l.recordFailure('k');
    expect(l.lockedForSeconds('k')).toBe(30);
    advance(30_001);
    expect(l.lockedForSeconds('k')).toBe(0);
  });

  it('bounds memory by evicting the least recently failed keys', () => {
    const { l } = limiter(1);
    for (const k of ['a', 'b', 'c', 'd', 'e', 'f']) l.recordFailure(k);
    expect(l.lockedForSeconds('a')).toBe(0); // evicted
    expect(l.lockedForSeconds('f')).toBeGreaterThan(0);
  });
});
