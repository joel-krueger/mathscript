import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadCatalog } from '@mathscript/curriculum';
import type { LessonResponse, SkillDetailResponse, SkillTreeResponse } from '@mathscript/shared';
import { syncCatalog } from '../../src/catalog/sync.js';
import { testDb } from '../helpers/db.js';
import { buildTestApp, registerAndSignIn, send } from '../helpers/app.js';

const db = testDb();
let app: FastifyInstance;
let cookie: string;

beforeAll(async () => {
  app = await buildTestApp();
});
afterAll(async () => {
  await app.close();
});
beforeEach(async () => {
  await syncCatalog(db, loadCatalog());
  cookie = await registerAndSignIn(app);
});

const tree = async (grade: number | string) =>
  send(app, 'GET', `/api/skills?grade=${grade}`, { cookie });

describe('GET /api/skills (T4.4)', () => {
  it('returns Domain → Cluster → Standard → Skill in catalog order', async () => {
    const res = await tree(0);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json<SkillTreeResponse>();
    expect(body.grade).toBe(0);
    expect(body.domains.map((d) => d.name)).toEqual([
      'Counting and Cardinality',
      'Operations and Algebraic Thinking',
      'Number and Operations in Base Ten',
    ]);
    const cc = body.domains[0]!;
    expect(cc.clusters.map((c) => c.name)).toEqual([
      'Know number names and the count sequence',
      'Count to tell the number of objects',
      'Compare numbers',
    ]);
    expect(cc.clusters[1]!.standards.map((s) => s.code)).toEqual(['K.CC.B.4', 'K.CC.B.5']);
    expect(cc.clusters[1]!.standards[1]!.skills.map((s) => [s.slug, s.status])).toEqual([
      ['count-objects-to-10', 'active'],
      ['count-objects-to-20', 'pending'],
    ]);

    // Skills appear in sortOrder across the whole tree.
    const slugs = body.domains.flatMap((d) =>
      d.clusters.flatMap((c) => c.standards.flatMap((s) => s.skills.map((k) => k.slug))),
    );
    const catalogOrder = loadCatalog()
      .skills.filter((s) => s.grade === 0)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((s) => s.slug);
    expect(slugs).toEqual(catalogOrder);
  });

  it('leaves out inactive skills; an empty grade has no domains', async () => {
    await db.skill.update({ where: { slug: 'make-ten' }, data: { status: 'inactive' } });
    const body = (await tree(0)).json<SkillTreeResponse>();
    expect(JSON.stringify(body)).not.toContain('make-ten');
    expect((await tree(7)).json()).toEqual({ grade: 7, domains: [] });
  });

  it('validates the grade and requires sign-in', async () => {
    expect((await tree(9)).statusCode).toBe(400);
    expect((await tree('x')).statusCode).toBe(400);
    expect((await send(app, 'GET', '/api/skills?grade=0')).statusCode).toBe(401);
  });
});

describe('GET /api/skills/:id (T4.4)', () => {
  it('returns the skill with its standard and prerequisites', async () => {
    const skill = await db.skill.findUniqueOrThrow({ where: { slug: 'word-problems-within-10' } });
    const res = await send(app, 'GET', `/api/skills/${skill.id}`, { cookie });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json<SkillDetailResponse>().skill;
    expect(body).toMatchObject({
      slug: 'word-problems-within-10',
      grade: 0,
      status: 'pending',
      standard: { code: 'K.OA.A.2', domain: 'Operations and Algebraic Thinking' },
    });
    expect(body.prerequisites.map((p) => p.slug)).toEqual(['add-within-10', 'subtract-within-10']);
  });

  it('404s for unknown or malformed ids', async () => {
    const missing = '01900000-0000-7000-8000-000000000000';
    expect((await send(app, 'GET', `/api/skills/${missing}`, { cookie })).statusCode).toBe(404);
    expect((await send(app, 'GET', '/api/skills/nope', { cookie })).statusCode).toBe(404);
  });
});

describe('GET /api/skills/:id/lesson (T10.2)', () => {
  const lessonFor = async (slug: string, as = cookie) => {
    const skill = await db.skill.findUniqueOrThrow({ where: { slug } });
    return send(app, 'GET', `/api/skills/${skill.id}/lesson`, { cookie: as });
  };

  it('serves the active lesson with worked examples from the skill’s generator', async () => {
    const res = await lessonFor('add-within-5');
    expect(res.statusCode, res.body).toBe(200);
    const { lesson } = res.json<LessonResponse>();
    expect(lesson).toMatchObject({ title: 'Adding up to 5', version: 1 });
    expect(lesson.blocks[0]).toEqual({ type: 'heading', text: 'Putting groups together' });
    expect(lesson.blocks.some((b) => b.type === 'visual')).toBe(true);
    const examples = lesson.blocks.filter((b) => b.type === 'example');
    expect(examples).toHaveLength(2);
    for (const ex of examples) {
      expect(ex.prompt.length).toBeGreaterThan(0);
      expect(ex.answer).toMatch(/^\d+$/);
    }
    // The same every time.
    expect((await lessonFor('add-within-5')).json()).toEqual(res.json());
  });

  it('is open to any signed-in user; 404 when a skill has no lesson', async () => {
    const parent = await registerAndSignIn(app, { role: 'parent' });
    expect((await lessonFor('subtract-within-5', parent)).statusCode).toBe(200);
    expect((await lessonFor('count-to-100')).statusCode).toBe(404);
    expect((await send(app, 'GET', '/api/skills/nope/lesson', { cookie })).statusCode).toBe(404);
    expect((await lessonFor('add-within-5', '')).statusCode).toBe(401);
  });
});
