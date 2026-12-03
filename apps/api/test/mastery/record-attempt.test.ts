import { beforeEach, describe, expect, it } from 'vitest';
import { addDays } from '@mathscript/shared';
import { recordAttempt } from '../../src/mastery/record-attempt.js';
import { getDueReviews } from '../../src/mastery/due-reviews.js';
import { testDb } from '../helpers/db.js';
import {
  createClass,
  createItem,
  createSkill,
  createStudent,
  createUser,
  createWorksheet,
  enroll,
} from '../helpers/factories.js';

const db = testDb();
const T0 = new Date('2026-09-01T15:00:00Z');
const minutes = (n: number, from = T0) => new Date(from.getTime() + n * 60_000);

let studentId: string;
let skillId: string;
let classId: string;
let position = 0;

beforeEach(async () => {
  position = 0;
  const cls = await createClass({ timezone: 'America/Chicago' });
  classId = cls.id;
  studentId = (await createStudent()).id;
  await enroll(classId, studentId);
  skillId = (await createSkill()).id;
});

/** A fresh one-problem item whose answer is 7. */
async function newItem(
  opts: {
    createdByRole?: 'teacher' | 'parent' | 'student';
    mode?: 'interactive' | 'paper';
    isReview?: boolean;
  } = {},
) {
  const ws = await createWorksheet(studentId, {
    classId,
    createdByRole: opts.createdByRole ?? 'student',
    mode: opts.mode ?? 'interactive',
  });
  const item = await createItem(ws.id, skillId, { position: ++position });
  if (opts.isReview)
    await db.worksheetItem.update({ where: { id: item.id }, data: { isReview: true } });
  return item.id;
}

/** Records a typed answer on a new item; fails the test if the answer couldn't be read. */
const answer = async (value: string, now: Date, opts: Parameters<typeof newItem>[0] = {}) => {
  const res = await recordAttempt(
    db,
    {
      itemId: await newItem(opts),
      response: { kind: 'typed', value },
      source: 'interactive',
      timeMs: 4000,
    },
    now,
  );
  if (res.result !== 'recorded') throw new Error(`unreadable answer: ${res.message}`);
  return res;
};

const stateRow = () =>
  db.studentSkillState.findUniqueOrThrow({ where: { studentId_skillId: { studentId, skillId } } });

describe('recordAttempt (T6.5)', () => {
  it('a correct answer: stores the attempt, creates and updates the skill state', async () => {
    const res = await answer('7', T0);
    expect(res).toMatchObject({
      result: 'recorded',
      isCorrect: true,
      correctAnswer: '7',
      explanation: null,
      showLesson: false,
      flagRaised: false,
      state: { status: 'learning', masteryScore: 0.3, attempts: 1, correct: 1 },
    });
    const attempts = await db.attempt.findMany({ where: { studentId } });
    expect(attempts).toEqual([
      expect.objectContaining({
        isCorrect: true,
        timeMs: 4000,
        source: 'interactive',
        countsForFlags: true,
        createdAt: T0,
      }),
    ]);
    expect(attempts[0]!.responseJson).toEqual({ kind: 'typed', value: '7' });
    expect(await stateRow()).toMatchObject({
      status: 'learning',
      attempts: 1,
      lastPracticedAt: T0,
    });
  });

  it('a wrong answer returns the correct answer and builds the streak', async () => {
    const res = await answer('8', T0);
    expect(res).toMatchObject({ result: 'recorded', isCorrect: false, correctAnswer: '7' });
    expect(await stateRow()).toMatchObject({ wrongStreak: 1, correct: 0, attempts: 1 });
  });

  it('an unreadable answer is not stored and can be fixed', async () => {
    const itemId = await newItem();
    const res = await recordAttempt(
      db,
      { itemId, response: { kind: 'typed', value: 'seven' }, source: 'interactive' },
      T0,
    );
    expect(res).toEqual({ result: 'invalid', message: 'Type a whole number.' });
    expect(await db.attempt.count()).toBe(0);
    const again = await recordAttempt(
      db,
      { itemId, response: { kind: 'typed', value: '7' }, source: 'interactive' },
      T0,
    );
    expect(again).toMatchObject({ isCorrect: true });
  });

  it('a problem can only be answered once', async () => {
    const itemId = await newItem();
    await recordAttempt(
      db,
      { itemId, response: { kind: 'typed', value: '7' }, source: 'interactive' },
      T0,
    );
    await expect(
      recordAttempt(
        db,
        { itemId, response: { kind: 'typed', value: '7' }, source: 'interactive' },
        T0,
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('two answers to the same problem at once: one wins, the state counts one', async () => {
    const itemId = await newItem();
    const results = await Promise.allSettled([
      recordAttempt(
        db,
        { itemId, response: { kind: 'typed', value: '7' }, source: 'interactive' },
        T0,
      ),
      recordAttempt(
        db,
        { itemId, response: { kind: 'typed', value: '7' }, source: 'interactive' },
        T0,
      ),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await stateRow()).attempts).toBe(1);
  });

  it('answers on different problems of the same skill at once all count', async () => {
    const ids = await Promise.all([newItem(), newItem(), newItem(), newItem()]);
    await Promise.all(
      ids.map((itemId, i) =>
        recordAttempt(
          db,
          { itemId, response: { kind: 'typed', value: '7' }, source: 'interactive' },
          minutes(i),
        ),
      ),
    );
    expect(await stateRow()).toMatchObject({ attempts: 4, correct: 4 });
  });

  it('three wrong in a row shows the lesson once and records lesson_viewed_at', async () => {
    expect((await answer('1', minutes(0))).showLesson).toBe(false);
    expect((await answer('1', minutes(1))).showLesson).toBe(false);
    const third = await answer('1', minutes(2));
    expect(third).toMatchObject({ showLesson: true, flagRaised: false });
    expect((await stateRow()).lessonViewedAt).toEqual(minutes(2));
    expect((await answer('1', minutes(3))).showLesson).toBe(false);
  });

  it('3 wrong of the next 5 after the lesson opens one flag', async () => {
    for (let i = 0; i < 3; i++) await answer('1', minutes(i)); // lesson shown
    await answer('7', minutes(3));
    await answer('1', minutes(4));
    await answer('1', minutes(5));
    const res = await answer('1', minutes(6));
    expect(res).toMatchObject({ flagRaised: true });
    const flags = await db.flag.findMany({ where: { studentId, skillId } });
    expect(flags).toEqual([
      expect.objectContaining({
        status: 'open',
        reason: '3 of the first 4 answers after the lesson were wrong',
      }),
    ]);
    // More wrong answers don't open a second flag.
    expect((await answer('1', minutes(7))).flagRaised).toBe(false);
    expect(await db.flag.count()).toBe(1);
  });

  it('parent-graded paper work updates mastery but never shows a lesson or flags', async () => {
    for (let i = 0; i < 10; i++) {
      const itemId = await newItem({ createdByRole: 'parent', mode: 'paper' });
      const res = await recordAttempt(
        db,
        { itemId, response: { kind: 'marked', isCorrect: false }, source: 'paper' },
        addDays(T0, i % 3),
      );
      expect(res).toMatchObject({ showLesson: false, flagRaised: false });
    }
    expect(await stateRow()).toMatchObject({ attempts: 10, wrongStreak: 10, lessonViewedAt: null });
    expect(await db.attempt.count({ where: { countsForFlags: false } })).toBe(10);
    expect(await db.flag.count()).toBe(0);
  });

  it('teacher-entered paper results count for flags but don’t show lessons', async () => {
    const itemId = await newItem({ createdByRole: 'teacher', mode: 'paper' });
    const user = await createUser();
    await recordAttempt(
      db,
      {
        itemId,
        response: { kind: 'marked', isCorrect: true },
        source: 'paper',
        recordedByUserId: user.id,
      },
      T0,
    );
    expect(await db.attempt.findFirstOrThrow()).toMatchObject({
      countsForFlags: true,
      recordedByUserId: user.id,
    });
  });

  it('mastery after 8 correct answers schedules the first review', async () => {
    let res;
    for (let i = 0; i < 8; i++) res = await answer('7', minutes(i));
    expect(res).toMatchObject({ state: { status: 'mastered', reviewIntervalDays: 2 } });
    expect((await stateRow()).nextReviewAt).toEqual(addDays(minutes(7), 2));
    // A correct review doubles the interval.
    const review = await answer('7', addDays(T0, 2), { isReview: true });
    expect(review).toMatchObject({ state: { reviewIntervalDays: 4 } });
  });
});

describe('getDueReviews (T6.7)', () => {
  it('returns mastered skills due by the end of today in the class’s time zone, most overdue first', async () => {
    const [a, b, c, d, e] = await Promise.all([1, 2, 3, 4, 5].map(() => createSkill()));
    const inactive = await createSkill({ status: 'inactive' });
    const now = new Date('2026-12-03T18:00:00Z'); // noon in Chicago
    const row = (
      skill: { id: string },
      nextReviewAt: Date | null,
      status: 'mastered' | 'learning' = 'mastered',
    ) =>
      db.studentSkillState.create({
        data: {
          studentId,
          skillId: skill.id,
          status,
          masteryScore: 0.9,
          attempts: 10,
          correct: 9,
          nextReviewAt,
          reviewIntervalDays: 2,
        },
      });
    await row(a!, new Date('2026-12-01T00:00:00Z'));
    await row(b!, new Date('2026-11-20T00:00:00Z')); // most overdue
    await row(c!, new Date('2026-12-04T05:00:00Z')); // 11pm tonight in Chicago: due today
    await row(d!, new Date('2026-12-04T07:00:00Z')); // 1am tomorrow in Chicago: not yet
    await row(e!, new Date('2026-11-01T00:00:00Z'), 'learning');
    await row(inactive, new Date('2026-11-01T00:00:00Z'));

    const due = await getDueReviews(db, studentId, now, 10, 'America/Chicago');
    expect(due.map((r) => r.skillId)).toEqual([b!.id, a!.id, c!.id]);
    expect(
      (await getDueReviews(db, studentId, now, 2, 'America/Chicago')).map((r) => r.skillId),
    ).toEqual([b!.id, a!.id]);
    // In UTC it's 6pm on Dec 3, so both reviews on Dec 4 (UTC) are tomorrow's.
    expect((await getDueReviews(db, studentId, now, 10)).map((r) => r.skillId)).toEqual([
      b!.id,
      a!.id,
    ]);
  });
});
