import { describe, expect, it } from 'vitest';
import { CatalogError, parseCatalog, type CatalogFile } from './catalog.js';
import { loadCatalog } from './load.js';

const STANDARDS = `
- domain: Counting and Cardinality
  code: K.CC
  clusters:
    - code: K.CC.A
      name: Know number names
      standards:
        - code: K.CC.A.1
          description: Count to 100.
- domain: Operations and Algebraic Thinking
  code: 1.OA
  clusters:
    - code: 1.OA.A
      name: Add and subtract
      standards:
        - code: 1.OA.A.1
          description: Word problems within 20.
`;

const standards: CatalogFile = { name: 'standards.yaml', text: STANDARDS };
const gradeK = (text: string): CatalogFile => ({ name: 'grade-k.yaml', text });
const grade1 = (text: string): CatalogFile => ({ name: 'grade-1.yaml', text });

/** The issues parseCatalog reports, or [] if it succeeds. */
function issues(files: CatalogFile[]): string[] {
  try {
    parseCatalog(files);
    return [];
  } catch (err) {
    if (err instanceof CatalogError) return err.issues;
    throw err;
  }
}

const skill = (slug: string, extra = '', sortOrder = 10, standard = 'K.CC.A.1') =>
  `- slug: ${slug}\n  standard: ${standard}\n  name: ${slug}\n  sortOrder: ${sortOrder}\n${extra}`;

describe('parseCatalog', () => {
  it('parses a valid catalog into typed objects in prerequisite order', () => {
    const catalog = parseCatalog([
      standards,
      gradeK(
        [
          skill('count-on', '  status: pending\n  prerequisites: [count-to-10]\n', 20),
          skill('count-to-10', '  generator: count-to-10\n', 10),
        ].join('\n'),
      ),
      grade1(
        skill(
          'add-within-20',
          '  generator: add-within-20\n  prerequisites: [count-on]\n',
          10,
          '1.OA.A.1',
        ),
      ),
    ]);
    expect(catalog.standards.map((s) => [s.code, s.grade, s.clusterCode])).toEqual([
      ['K.CC.A.1', 0, 'K.CC.A'],
      ['1.OA.A.1', 1, '1.OA.A'],
    ]);
    expect(catalog.skills.map((s) => s.slug)).toEqual(['count-to-10', 'count-on', 'add-within-20']);
    expect(catalog.skills[0]).toMatchObject({
      status: 'active',
      generator: 'count-to-10',
      grade: 0,
    });
    expect(catalog.skills[1]).toMatchObject({ status: 'pending', generator: null });
  });

  it('a skill with a generator can still be held back as pending', () => {
    const { skills } = parseCatalog([
      standards,
      gradeK(skill('count', '  generator: count\n  status: pending\n')),
    ]);
    expect(skills[0]?.status).toBe('pending');
  });

  it('rejects duplicate slugs, even across files', () => {
    expect(
      issues([
        standards,
        gradeK(skill('count', '  status: pending\n')),
        grade1(skill('count', '  status: pending\n', 10, '1.OA.A.1')),
      ]),
    ).toEqual(['grade-1.yaml: skill "count": slug is already used in grade-k.yaml']);
  });

  it('rejects unknown prerequisites and standards', () => {
    expect(
      issues([
        standards,
        gradeK(skill('count', '  status: pending\n  prerequisites: [nope]\n', 10, 'K.CC.Z.9')),
      ]),
    ).toEqual([
      'grade-k.yaml: skill "count": standard K.CC.Z.9 isn\'t in standards.yaml',
      'grade-k.yaml: skill "count": prerequisite "nope" doesn\'t exist',
    ]);
  });

  it('rejects a prerequisite cycle and names it', () => {
    expect(
      issues([
        standards,
        gradeK(
          [
            skill('a', '  status: pending\n  prerequisites: [c]\n', 10),
            skill('b', '  status: pending\n  prerequisites: [a]\n', 20),
            skill('c', '  status: pending\n  prerequisites: [b]\n', 30),
          ].join('\n'),
        ),
      ]),
    ).toEqual(['prerequisites form a cycle: a → c → b → a']);
  });

  it('rejects self-prerequisites, later-grade prerequisites, and skills with no generator or status', () => {
    expect(
      issues([
        standards,
        gradeK(
          [
            skill('a', '  status: pending\n  prerequisites: [a]\n', 10),
            skill('b', '  prerequisites: [later]\n', 20),
          ].join('\n'),
        ),
        grade1(skill('later', '  status: pending\n', 10, '1.OA.A.1')),
      ]),
    ).toEqual([
      'grade-k.yaml: skill "a": can\'t be its own prerequisite',
      'grade-k.yaml: skill "b": name a generator, or mark it "status: pending"',
      'grade-k.yaml: skill "b": prerequisite "later" is from a later grade',
    ]);
  });

  it('rejects a standard from another grade and clashing sort orders', () => {
    expect(
      issues([
        standards,
        gradeK(
          [
            skill('a', '  status: pending\n', 10, '1.OA.A.1'),
            skill('b', '  status: pending\n', 10),
          ].join('\n'),
        ),
      ]),
    ).toEqual([
      'grade-k.yaml: skill "a": standard 1.OA.A.1 is for another grade than grade-k.yaml',
      'grade-k.yaml: skill "b": sortOrder 10 is also used by "a"',
    ]);
  });

  it('reports typos in field names and bad formats with the skill’s slug', () => {
    const found = issues([
      standards,
      gradeK('- slug: Bad_Slug\n  standard: K.CC.A.1\n  name: x\n  sortOrder: 10\n  prereqs: []\n'),
    ]);
    expect(found).toHaveLength(2);
    expect(found[0]).toMatch(/^grade-k\.yaml: skill "Bad_Slug"/);
    expect(found.join('\n')).toMatch(/prereqs/);
  });

  it('reports invalid YAML, misplaced standards, and stray files', () => {
    const found = issues([
      {
        name: 'standards.yaml',
        text: STANDARDS.replace('code: 1.OA.A.1', 'code: 1.OA.B.1'),
      },
      gradeK('- slug: [unclosed'),
      { name: 'notes.yaml', text: '' },
    ]);
    expect(found).toEqual([
      'notes.yaml: unexpected file; skill files are named grade-k.yaml, grade-1.yaml … grade-8.yaml',
      'standards.yaml: standard 1.OA.B.1 is listed under cluster 1.OA.A',
      expect.stringMatching(/^grade-k\.yaml: invalid YAML/),
    ]);
  });

  it('requires standards.yaml', () => {
    expect(issues([])).toEqual(['standards.yaml is missing']);
  });

  it('collects every problem into one readable message', () => {
    try {
      parseCatalog([]);
    } catch (err) {
      expect((err as Error).message).toBe(
        'The skill catalog has 1 problem(s):\n  - standards.yaml is missing',
      );
    }
  });
});

describe('generator keys (T5.7)', () => {
  const files = [
    standards,
    gradeK(
      [
        skill('count-to-10', '  generator: count-to-10\n', 10),
        skill('count-on', '  generator: not-written-yet\n  status: pending\n', 20),
      ].join('\n'),
    ),
  ];

  it('an active skill whose generator isn’t registered fails', () => {
    expect(() => parseCatalog(files, { generatorKeys: new Set() })).toThrow(CatalogError);
    try {
      parseCatalog(files, { generatorKeys: new Set() });
    } catch (err) {
      expect((err as CatalogError).issues).toEqual([
        expect.stringMatching(/skill "count-to-10".*generator "count-to-10" doesn't exist/),
      ]);
    }
  });

  it('passes when the generator exists; pending skills aren’t checked', () => {
    expect(() => parseCatalog(files, { generatorKeys: new Set(['count-to-10']) })).not.toThrow();
  });
});

describe('the real catalog', () => {
  const catalog = loadCatalog();

  it('is valid', () => {
    expect(catalog.skills.length).toBeGreaterThan(0);
  });

  it('every skill either names a generator or is pending', () => {
    for (const s of catalog.skills)
      expect(s.generator !== null || s.status === 'pending').toBe(true);
  });

  it('has the five M3 Kindergarten skills active', () => {
    expect(
      catalog.skills
        .filter((s) => s.status === 'active')
        .map((s) => s.slug)
        .sort(),
    ).toEqual([
      'add-within-10',
      'add-within-5',
      'compare-numbers-to-10',
      'count-objects-to-10',
      'subtract-within-5',
    ]);
  });
});
