import type { FastifyPluginAsync } from 'fastify';
import {
  skillTreeQuerySchema,
  type DomainNode,
  type LessonResponse,
  type SkillDetailResponse,
  type SkillRef,
  type SkillTreeResponse,
} from '@mathscript/shared';
import { notFound, unauthorized } from '../errors.js';
import { renderLesson } from '../lessons/render.js';

// T4.4: the skill catalog, for anyone signed in. The catalog itself is public curriculum data;
// sign-in is required only to keep the API surface closed.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SKILL_REF = { id: true, slug: true, name: true, grade: true, status: true } as const;

/** Groups skills (already in catalog order) into Domain -> Cluster -> Standard, by first appearance. */
export function buildSkillTree(
  skills: {
    id: string;
    slug: string;
    name: string;
    status: 'active' | 'pending';
    hasLesson: boolean;
    standard: { code: string; description: string; domain: string; cluster: string };
  }[],
): DomainNode[] {
  const domains: DomainNode[] = [];
  for (const { standard, ...skill } of skills) {
    let domain = domains.find((d) => d.name === standard.domain);
    if (!domain) domains.push((domain = { name: standard.domain, clusters: [] }));
    let cluster = domain.clusters.find((c) => c.name === standard.cluster);
    if (!cluster) domain.clusters.push((cluster = { name: standard.cluster, standards: [] }));
    let node = cluster.standards.find((s) => s.code === standard.code);
    if (!node) {
      cluster.standards.push(
        (node = { code: standard.code, description: standard.description, skills: [] }),
      );
    }
    node.skills.push(skill);
  }
  return domains;
}

export const skillRoutes: FastifyPluginAsync = async (app) => {
  const signedIn = async (request: { auth: unknown }) => {
    if (!request.auth) throw unauthorized();
  };

  app.get('/skills', { preHandler: signedIn }, async (request) => {
    const { grade } = skillTreeQuerySchema.parse(request.query);
    const rows = await app.db.skill.findMany({
      where: { grade, status: { in: ['active', 'pending'] } },
      orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }],
      select: {
        id: true,
        slug: true,
        name: true,
        status: true,
        standard: { select: { code: true, description: true, domain: true, cluster: true } },
        lessons: { where: { isActive: true }, select: { id: true } },
      },
    });
    const skills = rows.map(({ lessons, ...r }) => ({
      ...r,
      status: r.status as 'active' | 'pending',
      hasLesson: lessons.length > 0,
    }));
    return { grade, domains: buildSkillTree(skills) } satisfies SkillTreeResponse;
  });

  app.get('/skills/:id', { preHandler: signedIn }, async (request) => {
    const { id } = request.params as { id: string };
    const skill = UUID.test(id)
      ? await app.db.skill.findUnique({
          where: { id },
          select: {
            ...SKILL_REF,
            standard: { select: { code: true, description: true, domain: true, cluster: true } },
            prerequisites: {
              select: { prereqSkill: { select: { ...SKILL_REF, sortOrder: true } } },
            },
          },
        })
      : null;
    if (!skill) throw notFound('Skill not found');
    const prerequisites: SkillRef[] = skill.prerequisites
      .map((p) => p.prereqSkill)
      .sort((a, b) => a.grade - b.grade || a.sortOrder - b.sortOrder)
      .map(({ sortOrder: _sortOrder, ...ref }) => ref);
    return { skill: { ...skill, prerequisites } } satisfies SkillDetailResponse;
  });
  // T10.2: the skill's active lesson, for anyone signed in (students open it from the player).
  app.get('/skills/:id/lesson', { preHandler: signedIn }, async (request) => {
    const { id } = request.params as { id: string };
    const lesson = UUID.test(id)
      ? await app.db.lesson.findFirst({
          where: { skillId: id, isActive: true },
          select: {
            id: true,
            title: true,
            version: true,
            contentMd: true,
            exampleSeed: true,
            skill: { select: { id: true, name: true, generatorKey: true } },
          },
        })
      : null;
    if (!lesson) throw notFound('This skill has no lesson yet');
    const { skill } = lesson;
    return {
      lesson: {
        id: lesson.id,
        skill: { id: skill.id, name: skill.name },
        title: lesson.title,
        version: lesson.version,
        blocks: renderLesson(lesson, skill.generatorKey),
      },
    } satisfies LessonResponse;
  });
};
