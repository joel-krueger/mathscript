import { describe, expect, it } from 'vitest';
import { loadCatalog, parseCatalog, type Catalog, type CatalogFile } from '@mathscript/curriculum';
import { syncCatalog, totalChanges } from '../../src/catalog/sync.js';
import { testDb } from '../helpers/db.js';

const db = testDb();

const STANDARDS: CatalogFile = {
  name: 'standards.yaml',
  text: `
- domain: Counting and Cardinality
  code: K.CC
  clusters:
    - code: K.CC.A
      name: Count
      standards:
        - code: K.CC.A.1
          description: Count to 100.
        - code: K.CC.A.2
          description: Count on.
`,
};

const skill = (slug: string, sortOrder: number, extra = '  status: pending\n') =>
  `- slug: ${slug}\n  standard: K.CC.A.1\n  name: ${slug}\n  sortOrder: ${sortOrder}\n${extra}`;

const catalogOf = (...skills: string[]): Catalog =>
  parseCatalog([STANDARDS, { name: 'grade-k.yaml', text: skills.join('\n') }]);

describe('syncCatalog (T4.3)', () => {
  it('syncs the real catalog, and a second run changes nothing', async () => {
    const catalog = loadCatalog();
    const first = await syncCatalog(db, catalog);
    expect(first.skills.created).toBe(catalog.skills.length);
    expect(first.standards.created).toBe(catalog.standards.length);
    expect(first.lessons.created).toBe(catalog.lessons?.length);

    const before = await db.skill.findMany({ orderBy: { slug: 'asc' } });
    const second = await syncCatalog(db, catalog);
    expect(totalChanges(second)).toBe(0);
    const after = await db.skill.findMany({ orderBy: { slug: 'asc' } });
    expect(after).toEqual(before); // updated_at untouched too

    const addWithin10 = await db.skill.findUniqueOrThrow({
      where: { slug: 'add-within-10' },
      include: { prerequisites: { include: { prereqSkill: true } }, standard: true },
    });
    expect(addWithin10).toMatchObject({
      status: 'active',
      generatorKey: 'add-within-10',
      grade: 0,
      standard: { code: 'K.OA.A.2', domain: 'Operations and Algebraic Thinking' },
    });
    expect(addWithin10.prerequisites.map((p) => p.prereqSkill.slug)).toEqual(['add-within-5']);
  });

  it('applies edits: renames, new prerequisites, removed prerequisites', async () => {
    await syncCatalog(
      db,
      catalogOf(skill('a', 10), skill('b', 20, '  status: pending\n  prerequisites: [a]\n')),
    );
    const report = await syncCatalog(
      db,
      catalogOf(
        skill('a', 10, '  generator: a\n'),
        skill('b', 20),
        skill('c', 30, '  status: pending\n  prerequisites: [a, b]\n'),
      ),
    );
    expect(report).toEqual({
      standards: { created: 0, updated: 0 },
      skills: { created: 1, updated: 1, deactivated: 0 },
      prerequisites: { added: 2, removed: 1 },
      lessons: { created: 0, updated: 0, deactivated: 0 },
    });
    const a = await db.skill.findUniqueOrThrow({ where: { slug: 'a' } });
    expect(a).toMatchObject({ status: 'active', generatorKey: 'a' });
    expect(await db.skillPrereq.count()).toBe(2);
  });

  it('marks removed skills inactive instead of deleting them, and revives them if they return', async () => {
    await syncCatalog(
      db,
      catalogOf(skill('a', 10), skill('b', 20, '  status: pending\n  prerequisites: [a]\n')),
    );
    const report = await syncCatalog(db, catalogOf(skill('a', 10)));
    expect(report.skills.deactivated).toBe(1);
    expect(report.prerequisites.removed).toBe(1);
    const b = await db.skill.findUniqueOrThrow({ where: { slug: 'b' } });
    expect(b.status).toBe('inactive');

    expect(totalChanges(await syncCatalog(db, catalogOf(skill('a', 10))))).toBe(0);

    await syncCatalog(db, catalogOf(skill('a', 10), skill('b', 20)));
    expect((await db.skill.findUniqueOrThrow({ where: { slug: 'b' } })).status).toBe('pending');
  });

  it('updates a standard’s description and leaves removed standards alone', async () => {
    await syncCatalog(db, catalogOf(skill('a', 10)));
    const edited = parseCatalog([
      {
        name: 'standards.yaml',
        text: STANDARDS.text
          .replace('Count to 100.', 'Count to 100 by ones and tens.')
          .replace(/\n {8}- code: K\.CC\.A\.2\n {10}description: Count on\.\n/, '\n'),
      },
      { name: 'grade-k.yaml', text: skill('a', 10) },
    ]);
    const report = await syncCatalog(db, edited);
    expect(report.standards).toEqual({ created: 0, updated: 1 });
    expect(await db.standard.count()).toBe(2);
  });
});

describe('lesson sync (T10.1)', () => {
  const lesson = (version: number, body = 'Hello.') => ({
    skill: 'a',
    title: `Lesson v${version}`,
    version,
    exampleSeed: 7,
    body,
    blocks: [],
    file: 'a.md',
  });
  const withLessons = (...lessons: ReturnType<typeof lesson>[]): Catalog => ({
    ...catalogOf(skill('a', 10)),
    lessons,
  });
  const active = () => db.lesson.findMany({ where: { isActive: true }, select: { title: true } });

  it('a new version becomes active and the old one is kept, switched off', async () => {
    expect((await syncCatalog(db, withLessons(lesson(1)))).lessons).toEqual({
      created: 1,
      updated: 0,
      deactivated: 0,
    });
    expect(totalChanges(await syncCatalog(db, withLessons(lesson(1))))).toBe(0);
    expect((await syncCatalog(db, withLessons(lesson(2)))).lessons).toEqual({
      created: 1,
      updated: 0,
      deactivated: 1,
    });
    expect(await active()).toEqual([{ title: 'Lesson v2' }]);
    expect(await db.lesson.count()).toBe(2);
  });

  it('edits without a version bump rewrite the row; going back re-activates the old version', async () => {
    await syncCatalog(db, withLessons(lesson(1)));
    await syncCatalog(db, withLessons(lesson(2)));
    expect((await syncCatalog(db, withLessons(lesson(2, 'Changed.')))).lessons.updated).toBe(1);
    expect((await syncCatalog(db, withLessons(lesson(1)))).lessons).toEqual({
      created: 0,
      updated: 1,
      deactivated: 1,
    });
    expect(await active()).toEqual([{ title: 'Lesson v1' }]);
  });

  it('a deleted lesson file leaves the skill with no active lesson', async () => {
    await syncCatalog(db, withLessons(lesson(1)));
    expect((await syncCatalog(db, withLessons())).lessons.deactivated).toBe(1);
    expect(await active()).toEqual([]);
  });
});
