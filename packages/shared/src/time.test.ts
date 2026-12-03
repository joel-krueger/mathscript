import { describe, expect, it } from 'vitest';
import { localDateKey, startOfNextLocalDay } from './time.js';

describe('time zone days', () => {
  it('uses the class’s calendar day, not UTC', () => {
    const lateEvening = new Date('2026-12-04T03:30:00Z'); // 9:30pm Dec 3 in Chicago
    expect(localDateKey(lateEvening, 'America/Chicago')).toBe('2026-12-03');
    expect(localDateKey(lateEvening, 'UTC')).toBe('2026-12-04');
  });

  it('finds the next local midnight, including across DST changes', () => {
    expect(
      startOfNextLocalDay(new Date('2026-12-03T18:00:00Z'), 'America/Chicago').toISOString(),
    ).toBe('2026-12-04T06:00:00.000Z');
    // US DST ends 2026-11-01: midnight Nov 1 is still CDT (UTC−5).
    expect(
      startOfNextLocalDay(new Date('2026-10-31T18:00:00Z'), 'America/Chicago').toISOString(),
    ).toBe('2026-11-01T05:00:00.000Z');
    // Midnight Nov 2 is CST (UTC−6).
    expect(
      startOfNextLocalDay(new Date('2026-11-01T18:00:00Z'), 'America/Chicago').toISOString(),
    ).toBe('2026-11-02T06:00:00.000Z');
    expect(
      startOfNextLocalDay(new Date('2026-12-03T20:00:00Z'), 'Asia/Kolkata').toISOString(),
    ).toBe('2026-12-04T18:30:00.000Z');
  });
});
