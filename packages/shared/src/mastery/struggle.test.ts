import { describe, expect, it } from 'vitest';
import { detectStruggle, type StruggleAttempt, type StruggleContext } from './struggle.js';

const DAY1 = Date.parse('2026-09-01T15:00:00Z');
const at = (min: number, day = 0) => new Date(DAY1 + day * 86_400_000 + min * 60_000);

/** "xx✓x" → attempts a minute apart; x = wrong, ✓ = right, p = wrong paper work graded by a parent. */
function seq(pattern: string, { day = 0, start = 0 } = {}): StruggleAttempt[] {
  return [...pattern].map((ch, i) => ({
    isCorrect: ch === '✓',
    countsForFlags: ch !== 'p',
    createdAt: at(start + i, day),
  }));
}

const ctx = (over: Partial<StruggleContext> = {}): StruggleContext => ({
  lessonViewedAt: null,
  hasUnresolvedFlag: false,
  lastFlagAt: null,
  timeZone: 'America/Chicago',
  ...over,
});

describe('lesson trigger (T6.4)', () => {
  it('shows the lesson on the 3rd wrong in a row', () => {
    expect(detectStruggle(seq('✓xx'), ctx()).showLesson).toBe(false);
    expect(detectStruggle(seq('✓xxx'), ctx())).toEqual({ showLesson: true, raiseFlag: false });
  });

  it('doesn’t show it twice during the same run of wrong answers', () => {
    const attempts = seq('xxxx');
    expect(detectStruggle(attempts, ctx({ lessonViewedAt: at(2) })).showLesson).toBe(false);
  });

  it('shows it again for a new run after a correct answer', () => {
    const attempts = seq('xxx✓xxx');
    expect(detectStruggle(attempts, ctx({ lessonViewedAt: at(2) })).showLesson).toBe(true);
  });

  it('parent-graded paper answers are ignored', () => {
    expect(detectStruggle(seq('ppp'), ctx()).showLesson).toBe(false);
    // They don't break a run either; the 3 counted answers here are all wrong.
    expect(detectStruggle(seq('xpxx'), ctx()).showLesson).toBe(true);
  });
});

describe('flag triggers (T6.4)', () => {
  const lessonAt = at(2); // shown on the 3rd wrong answer

  it('never flags before a lesson has been shown', () => {
    expect(detectStruggle(seq('xxxxxxxxxx'), ctx()).raiseFlag).toBe(false);
  });

  it('a) 3 wrong in the first 5 answers after the lesson', () => {
    const before = seq('xxx');
    const after = (p: string) => [...before, ...seq(p, { start: 3 })];
    expect(detectStruggle(after('x✓x'), ctx({ lessonViewedAt: lessonAt })).raiseFlag).toBe(false);
    const res = detectStruggle(after('x✓✓xx'), ctx({ lessonViewedAt: lessonAt }));
    expect(res.raiseFlag).toBe(true);
    expect(res.reason).toBe('3 of the first 5 answers after the lesson were wrong');
  });

  it('a) only decides within those 5 answers', () => {
    const attempts = [...seq('xxx'), ...seq('✓✓x✓xxx', { start: 3 })];
    expect(detectStruggle(attempts, ctx({ lessonViewedAt: lessonAt })).raiseFlag).toBe(false);
  });

  it('b) under 50% over the last 10 answers across 2 days', () => {
    const attempts = [...seq('xxx✓x'), ...seq('x✓x✓x', { day: 1 })];
    const res = detectStruggle(attempts, ctx({ lessonViewedAt: at(-10) }));
    expect(res).toMatchObject({ raiseFlag: true });
    expect(res.reason).toMatch(/3 of the last 10 answers were correct, over 2 days/);
  });

  it('b) needs 2 different days in the class’s time zone', () => {
    // 10 answers on one Chicago evening that span two UTC dates.
    const evening = new Date('2026-09-01T23:30:00Z'); // 6:30pm Sep 1 in Chicago
    const attempts = [...'xx✓xx✓xx✓x'].map((ch, i) => ({
      isCorrect: ch === '✓',
      countsForFlags: true,
      createdAt: new Date(evening.getTime() + i * 5 * 60_000),
    }));
    const lessonViewedAt = new Date(evening.getTime() - 3_600_000);
    // Avoid trigger a): treat answers before a flag as already judged.
    const flagCtx = { lessonViewedAt, lastFlagAt: new Date(evening.getTime() - 1) };
    expect(detectStruggle(attempts, ctx(flagCtx)).raiseFlag).toBe(false);
    expect(detectStruggle(attempts, ctx({ ...flagCtx, timeZone: 'UTC' })).raiseFlag).toBe(true);
  });

  it('doesn’t fire while a flag is unresolved, or again on answers before the last flag', () => {
    const attempts = [...seq('xxx'), ...seq('xxx', { start: 3 })];
    expect(
      detectStruggle(attempts, ctx({ lessonViewedAt: lessonAt, hasUnresolvedFlag: true }))
        .raiseFlag,
    ).toBe(false);
    expect(
      detectStruggle(attempts, ctx({ lessonViewedAt: lessonAt, lastFlagAt: at(5) })).raiseFlag,
    ).toBe(false);
  });

  it('parent-graded paper work never raises a flag', () => {
    const attempts = [...seq('xxx'), ...seq('ppppp', { start: 3 })];
    expect(detectStruggle(attempts, ctx({ lessonViewedAt: lessonAt }))).toEqual({
      showLesson: false,
      raiseFlag: false,
    });
    const tenPaper = seq('pppppppppp', { day: 1 });
    expect(
      detectStruggle([...seq('ppppp'), ...tenPaper], ctx({ lessonViewedAt: lessonAt })).raiseFlag,
    ).toBe(false);
  });
});
