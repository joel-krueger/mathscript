import { describe, expect, it } from 'vitest';
import { testDb } from '../helpers/db.js';
import { expectConstraintViolation } from '../helpers/constraints.js';
import { createSkill, createStandard } from '../helpers/factories.js';

const db = testDb();

describe('standards, skills, and prerequisites (T1.4)', () => {
  it('queries the display tree and the prerequisite graph', async () => {
    const standard = await createStandard({ code: 'K.OA.A.5', grade: 0 });
    const count = await createSkill({ slug: 'count-to-10', standardId: standard.id, grade: 0 });
    const add = await createSkill({ slug: 'add-within-10', standardId: standard.id, grade: 0 });
    await db.skillPrereq.create({ data: { skillId: add.id, prereqSkillId: count.id } });

    const tree = await db.standard.findUniqueOrThrow({
      where: { code: 'K.OA.A.5' },
      include: { skills: { orderBy: { sortOrder: 'asc' } } },
    });
    expect(tree.skills.map((s) => s.slug)).toEqual(['count-to-10', 'add-within-10']);

    const withPrereqs = await db.skill.findUniqueOrThrow({
      where: { slug: 'add-within-10' },
      include: { prerequisites: { include: { prereqSkill: true } } },
    });
    expect(withPrereqs.prerequisites.map((p) => p.prereqSkill.slug)).toEqual(['count-to-10']);
  });

  it('rejects duplicate standard codes and skill slugs', async () => {
    await createStandard({ code: '3.OA.A.1' });
    await expectConstraintViolation(createStandard({ code: '3.OA.A.1' }), 'standards_code_key');

    await createSkill({ slug: 'add-within-10' });
    await expectConstraintViolation(createSkill({ slug: 'add-within-10' }), 'skills_slug_key');
  });

  it.each(['Add-Within-10', 'add_within_10', 'add--within', '-add'])(
    'rejects malformed slug %s',
    async (slug) => {
      await expectConstraintViolation(createSkill({ slug }), 'skills_slug_format');
    },
  );

  it('requires a generator for an active skill but not for a pending one', async () => {
    await expectConstraintViolation(
      createSkill({ status: 'active', generatorKey: null }),
      'skills_active_has_generator',
    );
    const pending = await createSkill({ status: 'pending', generatorKey: null });
    expect(pending.status).toBe('pending');
  });

  it('rejects a skill that is its own prerequisite, and duplicate edges', async () => {
    const [a, b] = [await createSkill(), await createSkill()];
    await expectConstraintViolation(
      db.skillPrereq.create({ data: { skillId: a.id, prereqSkillId: a.id } }),
      'skill_prereqs_not_self',
    );

    await db.skillPrereq.create({ data: { skillId: b.id, prereqSkillId: a.id } });
    await expectConstraintViolation(
      db.skillPrereq.create({ data: { skillId: b.id, prereqSkillId: a.id } }),
      'skill_prereqs_pkey',
    );
  });

  it('refuses to delete a standard that still has skills', async () => {
    const skill = await createSkill();
    await expectConstraintViolation(
      db.standard.delete({ where: { id: skill.standardId } }),
      'skills_standard_id_fkey',
    );
  });
});

describe('lessons (T1.5)', () => {
  it('keeps versions but allows only one active lesson per skill', async () => {
    const skill = await createSkill();
    const lesson = (version: number, isActive: boolean) =>
      db.lesson.create({
        data: { skillId: skill.id, contentMd: `# v${version}`, exampleSeed: 42, version, isActive },
      });

    await lesson(1, false);
    await lesson(2, true);
    await expectConstraintViolation(lesson(3, true), 'lessons_one_active_per_skill_key');
    await expectConstraintViolation(lesson(2, false), 'lessons_skill_id_version_key');

    await lesson(3, false);
    expect(await db.lesson.count({ where: { skillId: skill.id } })).toBe(3);
  });

  it('rejects version 0 and a negative example seed', async () => {
    const skill = await createSkill();
    const base = { skillId: skill.id, contentMd: '# Lesson', exampleSeed: 1, version: 1 };
    await expectConstraintViolation(
      db.lesson.create({ data: { ...base, version: 0 } }),
      'lessons_version_positive',
    );
    await expectConstraintViolation(
      db.lesson.create({ data: { ...base, exampleSeed: -1 } }),
      'lessons_example_seed_non_negative',
    );
  });
});
