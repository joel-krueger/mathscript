import type { Catalog } from '@mathscript/curriculum';
import type { PrismaClient } from '../db.js';

// T4.3: copy the catalog files into the database. Idempotent: rows that already match are left
// alone, so a second run reports (and writes) nothing. Skills removed from the files become
// `inactive`; nothing is ever deleted, because attempts and mastery records refer to skills.
// T10.1: lessons are versioned. A lesson file's version is created once (rows for a version are
// rewritten in place if the file changed without a version bump), becomes the skill's active
// lesson, and every other version of that skill's lesson is switched off. A skill whose file is
// gone keeps no active lesson.

export interface SyncReport {
  standards: { created: number; updated: number };
  skills: { created: number; updated: number; deactivated: number };
  prerequisites: { added: number; removed: number };
  lessons: { created: number; updated: number; deactivated: number };
}

export const totalChanges = (r: SyncReport) =>
  r.standards.created +
  r.standards.updated +
  r.skills.created +
  r.skills.updated +
  r.skills.deactivated +
  r.prerequisites.added +
  r.prerequisites.removed +
  r.lessons.created +
  r.lessons.updated +
  r.lessons.deactivated;

export async function syncCatalog(db: PrismaClient, catalog: Catalog): Promise<SyncReport> {
  const report: SyncReport = {
    standards: { created: 0, updated: 0 },
    skills: { created: 0, updated: 0, deactivated: 0 },
    prerequisites: { added: 0, removed: 0 },
    lessons: { created: 0, updated: 0, deactivated: 0 },
  };

  await db.$transaction(
    async (tx) => {
      // Standards, by code.
      const existingStandards = new Map(
        (await tx.standard.findMany()).map((s) => [s.code, s] as const),
      );
      const standardIds = new Map<string, string>();
      for (const s of catalog.standards) {
        const data = {
          grade: s.grade,
          domain: s.domain,
          cluster: s.cluster,
          description: s.description,
        };
        const row = existingStandards.get(s.code);
        if (!row) {
          const created = await tx.standard.create({ data: { code: s.code, ...data } });
          standardIds.set(s.code, created.id);
          report.standards.created++;
        } else {
          standardIds.set(s.code, row.id);
          if (differs(row, data)) {
            await tx.standard.update({ where: { id: row.id }, data });
            report.standards.updated++;
          }
        }
      }

      // Skills, by slug.
      const existingSkills = new Map((await tx.skill.findMany()).map((s) => [s.slug, s] as const));
      const skillIds = new Map<string, string>();
      for (const s of catalog.skills) {
        const data = {
          standardId: standardIds.get(s.standard) ?? '',
          name: s.name,
          grade: s.grade,
          sortOrder: s.sortOrder,
          generatorKey: s.generator,
          status: s.status,
        };
        const row = existingSkills.get(s.slug);
        if (!row) {
          const created = await tx.skill.create({ data: { slug: s.slug, ...data } });
          skillIds.set(s.slug, created.id);
          report.skills.created++;
        } else {
          skillIds.set(s.slug, row.id);
          if (differs(row, data)) {
            await tx.skill.update({ where: { id: row.id }, data });
            report.skills.updated++;
          }
        }
      }
      for (const [slug, row] of existingSkills) {
        if (!skillIds.has(slug) && row.status !== 'inactive') {
          await tx.skill.update({ where: { id: row.id }, data: { status: 'inactive' } });
          report.skills.deactivated++;
        }
      }

      // Prerequisites: the whole table is made to match the files, so inactive skills drop out of
      // the graph (their attempts stay).
      const key = (skillId: string, prereqSkillId: string) => `${skillId}>${prereqSkillId}`;
      const existing = new Set(
        (await tx.skillPrereq.findMany()).map((p) => key(p.skillId, p.prereqSkillId)),
      );
      const desired = new Map<string, { skillId: string; prereqSkillId: string }>();
      for (const s of catalog.skills) {
        const skillId = skillIds.get(s.slug) ?? '';
        for (const p of s.prerequisites) {
          const prereqSkillId = skillIds.get(p) ?? '';
          desired.set(key(skillId, prereqSkillId), { skillId, prereqSkillId });
        }
      }
      const toAdd = [...desired].filter(([k]) => !existing.has(k)).map(([, v]) => v);
      const toRemove = [...existing].filter((k) => !desired.has(k));
      if (toAdd.length) await tx.skillPrereq.createMany({ data: toAdd });
      for (const k of toRemove) {
        const [skillId = '', prereqSkillId = ''] = k.split('>');
        await tx.skillPrereq.delete({
          where: { skillId_prereqSkillId: { skillId, prereqSkillId } },
        });
      }
      report.prerequisites.added = toAdd.length;
      report.prerequisites.removed = toRemove.length;

      // Lessons, by skill and version.
      const lessons = await tx.lesson.findMany();
      const wanted = new Map<string, string>(); // lesson id that should be active, by skill id
      for (const l of catalog.lessons ?? []) {
        const skillId = skillIds.get(l.skill);
        if (!skillId) continue;
        const data = { title: l.title, contentMd: l.body, exampleSeed: l.exampleSeed };
        const row = lessons.find((r) => r.skillId === skillId && r.version === l.version);
        if (!row) {
          // Switch the old one off first: only one lesson per skill may be active.
          const off = await tx.lesson.updateMany({
            where: { skillId, isActive: true },
            data: { isActive: false },
          });
          report.lessons.deactivated += off.count;
          for (const r of lessons) if (r.skillId === skillId) r.isActive = false;
          const created = await tx.lesson.create({
            data: { skillId, version: l.version, ...data },
          });
          report.lessons.created++;
          wanted.set(skillId, created.id);
        } else {
          if (differs(row, data)) {
            await tx.lesson.update({ where: { id: row.id }, data });
            report.lessons.updated++;
          }
          wanted.set(skillId, row.id);
        }
      }
      for (const r of lessons) {
        if (r.isActive && wanted.get(r.skillId) !== r.id) {
          await tx.lesson.update({ where: { id: r.id }, data: { isActive: false } });
          r.isActive = false;
          report.lessons.deactivated++;
        }
      }
      for (const id of wanted.values()) {
        const row = lessons.find((r) => r.id === id);
        if (row && !row.isActive) {
          await tx.lesson.update({ where: { id }, data: { isActive: true } });
          report.lessons.updated++;
        }
      }
    },
    { timeout: 60_000 },
  );

  return report;
}

function differs(row: Record<string, unknown>, data: Record<string, unknown>): boolean {
  return Object.entries(data).some(([k, v]) => row[k] !== v);
}
