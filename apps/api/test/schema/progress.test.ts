import { describe, expect, it } from 'vitest';
import { testDb } from '../helpers/db.js';
import { expectConstraintViolation } from '../helpers/constraints.js';
import {
  createClass,
  createItem,
  createSkill,
  createStudent,
  createUser,
  createWorksheet,
} from '../helpers/factories.js';

const db = testDb();

describe('student skill state (T1.6)', () => {
  it('defaults to not started with zero counts, one row per student and skill', async () => {
    const [student, skill] = [await createStudent(), await createSkill()];
    const state = await db.studentSkillState.create({
      data: { studentId: student.id, skillId: skill.id },
    });

    expect(state).toMatchObject({
      status: 'not_started',
      masteryScore: 0,
      attempts: 0,
      correct: 0,
    });
    await expectConstraintViolation(
      db.studentSkillState.create({ data: { studentId: student.id, skillId: skill.id } }),
      'student_skill_state_pkey',
    );
  });

  it.each([
    ['score above 1', { masteryScore: 1.01 }, 'student_skill_state_score_range'],
    ['negative score', { masteryScore: -0.1 }, 'student_skill_state_score_range'],
    [
      'negative review misses',
      { reviewMisses: -1 },
      'student_skill_state_review_misses_nonnegative',
    ],
    ['more correct than attempts', { attempts: 2, correct: 3 }, 'student_skill_state_counts_valid'],
    [
      'streak longer than attempts',
      { attempts: 1, wrongStreak: 2 },
      'student_skill_state_counts_valid',
    ],
    [
      'zero review interval',
      { reviewIntervalDays: 0 },
      'student_skill_state_review_interval_positive',
    ],
  ])('rejects %s', async (_label, data, constraint) => {
    const [student, skill] = [await createStudent(), await createSkill()];
    await expectConstraintViolation(
      db.studentSkillState.create({ data: { studentId: student.id, skillId: skill.id, ...data } }),
      constraint,
    );
  });

  it('finds due reviews with the (student, next_review_at) index columns', async () => {
    const student = await createStudent();
    const now = new Date();
    for (const [offsetDays, slug] of [
      [-2, 'overdue'],
      [3, 'later'],
    ] as const) {
      const skill = await createSkill({ slug });
      await db.studentSkillState.create({
        data: {
          studentId: student.id,
          skillId: skill.id,
          status: 'mastered',
          nextReviewAt: new Date(now.getTime() + offsetDays * 86_400_000),
        },
      });
    }

    const due = await db.studentSkillState.findMany({
      where: { studentId: student.id, nextReviewAt: { lte: now } },
      include: { skill: true },
    });
    expect(due.map((d) => d.skill.slug)).toEqual(['overdue']);
  });
});

describe('worksheets, items, and attempts (T1.7)', () => {
  it('inserts a worksheet with items and attempts', async () => {
    const teacher = await createUser();
    const cls = await createClass();
    const student = await createStudent();
    const skill = await createSkill();
    const worksheet = await createWorksheet(student.id, {
      classId: cls.id,
      createdByRole: 'teacher',
      createdByUserId: teacher.id,
    });
    const items = [
      await createItem(worksheet.id, skill.id, { position: 1 }),
      await createItem(worksheet.id, skill.id, { position: 2 }),
    ];
    for (const [i, item] of items.entries()) {
      await db.attempt.create({
        data: {
          worksheetItemId: item.id,
          studentId: student.id,
          skillId: skill.id,
          responseJson: { value: 7 },
          isCorrect: i === 0,
          timeMs: 4200,
          source: 'interactive',
        },
      });
    }

    const loaded = await db.worksheet.findUniqueOrThrow({
      where: { id: worksheet.id },
      include: { items: { include: { attempt: true }, orderBy: { position: 'asc' } } },
    });
    expect(loaded.items).toHaveLength(2);
    expect(loaded.items.map((i) => i.attempt?.isCorrect)).toEqual([true, false]);
    expect(loaded.items[0]?.problemJson).toMatchObject({ answer: { value: 7 } });
    expect(loaded.items[0]?.attempt?.countsForFlags).toBe(true);
  });

  it('allows one attempt per item', async () => {
    const student = await createStudent();
    const skill = await createSkill();
    const item = await createItem((await createWorksheet(student.id)).id, skill.id);
    const attempt = () =>
      db.attempt.create({
        data: {
          worksheetItemId: item.id,
          studentId: student.id,
          skillId: skill.id,
          responseJson: { value: 7 },
          isCorrect: true,
          source: 'interactive',
        },
      });

    await attempt();
    await expectConstraintViolation(attempt(), 'attempts_worksheet_item_id_key');
  });

  it('rejects two items in the same position', async () => {
    const skill = await createSkill();
    const worksheet = await createWorksheet((await createStudent()).id);
    await createItem(worksheet.id, skill.id, { position: 1 });
    await expectConstraintViolation(
      createItem(worksheet.id, skill.id, { position: 1 }),
      'worksheet_items_worksheet_id_position_key',
    );
  });

  it.each([
    ['difficulty 0', { difficulty: 0 }, 'worksheet_items_difficulty_range'],
    ['difficulty 4', { difficulty: 4 }, 'worksheet_items_difficulty_range'],
    ['position 0', { position: 0 }, 'worksheet_items_position_positive'],
    ['a negative seed', { seed: -1 }, 'worksheet_items_seed_non_negative'],
    ['generator version 0', { generatorVersion: 0 }, 'worksheet_items_generator_version_positive'],
  ])('rejects an item with %s', async (_label, overrides, constraint) => {
    const worksheet = await createWorksheet((await createStudent()).id);
    await expectConstraintViolation(
      createItem(worksheet.id, (await createSkill()).id, overrides),
      constraint,
    );
  });

  it('rejects a duplicate or malformed short code', async () => {
    const student = await createStudent();
    await createWorksheet(student.id, { shortCode: 'WKST2345' });
    await expectConstraintViolation(
      createWorksheet(student.id, { shortCode: 'WKST2345' }),
      'worksheets_short_code_key',
    );
    await expectConstraintViolation(
      createWorksheet(student.id, { shortCode: 'wkst2345' }),
      'worksheets_short_code_format',
    );
  });

  it('rejects a student-created worksheet that names a creating user', async () => {
    const user = await createUser();
    await expectConstraintViolation(
      createWorksheet((await createStudent()).id, {
        createdByRole: 'student',
        createdByUserId: user.id,
      }),
      'worksheets_student_created_has_no_user',
    );
  });

  it('requires completed_at exactly when the worksheet is completed', async () => {
    const worksheet = await createWorksheet((await createStudent()).id);
    await expectConstraintViolation(
      db.worksheet.update({ where: { id: worksheet.id }, data: { status: 'completed' } }),
      'worksheets_completed_at_matches_status',
    );
    await expectConstraintViolation(
      db.worksheet.update({ where: { id: worksheet.id }, data: { completedAt: new Date() } }),
      'worksheets_completed_at_matches_status',
    );
    await db.worksheet.update({
      where: { id: worksheet.id },
      data: { status: 'completed', completedAt: new Date() },
    });
  });

  it('keeps a worksheet when its creator account or class is deleted', async () => {
    const teacher = await createUser();
    const cls = await createClass();
    const worksheet = await createWorksheet((await createStudent()).id, {
      classId: cls.id,
      createdByRole: 'teacher',
      createdByUserId: teacher.id,
    });

    await db.user.delete({ where: { id: teacher.id } });
    await db.class.delete({ where: { id: cls.id } });

    const after = await db.worksheet.findUniqueOrThrow({ where: { id: worksheet.id } });
    expect(after).toMatchObject({ createdByUserId: null, classId: null, createdByRole: 'teacher' });
  });
});

describe('flags (T1.8)', () => {
  async function setup() {
    const [student, skill] = [await createStudent(), await createSkill()];
    const flag = (status: 'open' | 'acknowledged' | 'resolved' = 'open') =>
      db.flag.create({
        data: {
          studentId: student.id,
          skillId: skill.id,
          reason: 'wrong 3 of 5 after lesson',
          status,
          resolvedAt: status === 'resolved' ? new Date() : null,
        },
      });
    return { flag };
  }

  it('rejects a second open flag for the same student and skill', async () => {
    const { flag } = await setup();
    await flag('open');
    await expectConstraintViolation(flag('open'), 'flags_one_unresolved_per_student_skill_key');
  });

  it('treats an acknowledged flag as still unresolved', async () => {
    const { flag } = await setup();
    await flag('acknowledged');
    await expectConstraintViolation(flag('open'), 'flags_one_unresolved_per_student_skill_key');
  });

  it('allows a new flag once the earlier ones are resolved', async () => {
    const { flag } = await setup();
    await flag('resolved');
    await flag('resolved');
    await flag('open');
    expect(await db.flag.count()).toBe(3);
  });

  it('requires resolved_at exactly when the flag is resolved', async () => {
    const [student, skill] = [await createStudent(), await createSkill()];
    await expectConstraintViolation(
      db.flag.create({
        data: { studentId: student.id, skillId: skill.id, reason: 'x', status: 'resolved' },
      }),
      'flags_resolved_at_matches_status',
    );
  });
});

describe('deleting a student (T12.10 relies on this)', () => {
  it('removes all of their progress rows', async () => {
    const student = await createStudent();
    const skill = await createSkill();
    await db.studentSkillState.create({ data: { studentId: student.id, skillId: skill.id } });
    const item = await createItem((await createWorksheet(student.id)).id, skill.id);
    await db.attempt.create({
      data: {
        worksheetItemId: item.id,
        studentId: student.id,
        skillId: skill.id,
        responseJson: {},
        isCorrect: false,
        source: 'paper',
      },
    });
    await db.flag.create({ data: { studentId: student.id, skillId: skill.id, reason: 'x' } });

    await db.student.delete({ where: { id: student.id } });

    const counts = await Promise.all([
      db.studentSkillState.count(),
      db.worksheet.count(),
      db.worksheetItem.count(),
      db.attempt.count(),
      db.flag.count(),
    ]);
    expect(counts).toEqual([0, 0, 0, 0, 0]);
    expect(await db.skill.count()).toBe(1);
  });
});
