import { randomUUID } from 'node:crypto';
import { getGenerator } from '@mathscript/generators';
import {
  addDays,
  buildAdaptiveWorksheet,
  buildPlacementWorksheet,
  buildSkillWorksheet,
  difficultyForState,
  inferPlacementMastery,
  MASTERY_CONFIG,
  placementResults,
  randomSeed,
  startOfNextLocalDay,
  type Difficulty,
  type FrontierSkill,
  type ItemSpec,
  type SkillState,
} from '@mathscript/shared';
import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaClient } from '../db.js';
import { randomCode, withFreshCode } from '../codes.js';
import { AppError } from '../errors.js';

// Worksheet creation (T7.3a, T7.3b, T6.8). The pure builders pick skills, seeds and difficulties;
// this turns each spec into a problem with the skill's generator and stores the snapshot.

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
export type Db = PrismaClient | Tx;

export interface CatalogSkill extends FrontierSkill {
  name: string;
  generatorKey: string | null;
}

/** Every skill with its prerequisites, for the frontier and builders. */
export async function loadSkillGraph(db: Db): Promise<CatalogSkill[]> {
  const rows = await db.skill.findMany({
    select: {
      id: true,
      name: true,
      grade: true,
      sortOrder: true,
      status: true,
      generatorKey: true,
      prerequisites: { select: { prereqSkillId: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    grade: r.grade,
    sortOrder: r.sortOrder,
    status: r.status,
    generatorKey: r.generatorKey,
    prerequisiteIds: r.prerequisites.map((p) => p.prereqSkillId),
  }));
}

/** A student's skill states, keyed by skill id. */
export async function loadStates(db: Db, studentId: string): Promise<Map<string, SkillState>> {
  const rows = await db.studentSkillState.findMany({ where: { studentId } });
  return new Map(
    rows.map((r) => [
      r.skillId,
      {
        status: r.status,
        masteryScore: r.masteryScore,
        attempts: r.attempts,
        correct: r.correct,
        wrongStreak: r.wrongStreak,
        lastPracticedAt: r.lastPracticedAt,
        masteredAt: r.masteredAt,
        nextReviewAt: r.nextReviewAt,
        reviewIntervalDays: r.reviewIntervalDays,
        reviewMisses: r.reviewMisses,
        lessonViewedAt: r.lessonViewedAt,
      },
    ]),
  );
}

/** Generates and snapshots each item's problem. */
function materialize(specs: ItemSpec[], skills: ReadonlyMap<string, CatalogSkill>) {
  return specs.map((spec, i) => {
    const skill = skills.get(spec.skillId);
    const generator = skill?.generatorKey ? getGenerator(skill.generatorKey) : undefined;
    if (!skill || skill.status !== 'active' || !generator) {
      throw new AppError(
        400,
        'SKILL_NOT_PRACTICABLE',
        `“${skill?.name ?? 'That skill'}” can’t be practiced yet`,
        {
          field: 'skillIds',
        },
      );
    }
    const problem = generator.generate({ seed: spec.seed, difficulty: spec.difficulty });
    return {
      position: i + 1,
      skillId: spec.skillId,
      generatorKey: generator.key,
      generatorVersion: generator.version,
      seed: spec.seed,
      difficulty: spec.difficulty,
      isReview: spec.isReview,
      problemJson: problem as unknown as Prisma.InputJsonValue,
    };
  });
}

export interface NewWorksheet {
  studentId: string;
  classId: string | null;
  mode: 'interactive' | 'paper';
  source: 'skill' | 'adaptive' | 'placement';
  createdByRole: 'teacher' | 'parent' | 'student';
  createdByUserId: string | null;
  batchId?: string | null;
  dueAt?: Date | null;
  seed: number;
  specs: ItemSpec[];
}

/** Stores one worksheet with its items, with a fresh unique short code. */
export async function insertWorksheet(
  db: Db,
  ws: NewWorksheet,
  skills: ReadonlyMap<string, CatalogSkill>,
) {
  const items = materialize(ws.specs, skills);
  return withFreshCode('worksheets_short_code_key', () =>
    db.worksheet.create({
      data: {
        studentId: ws.studentId,
        classId: ws.classId,
        mode: ws.mode,
        source: ws.source,
        createdByRole: ws.createdByRole,
        createdByUserId: ws.createdByUserId,
        batchId: ws.batchId ?? null,
        dueAt: ws.dueAt ?? null,
        seed: ws.seed,
        shortCode: randomCode(8),
        items: { create: items },
      },
      select: { id: true, studentId: true, shortCode: true, _count: { select: { items: true } } },
    }),
  );
}

export interface AssignOptions {
  /** The class the work is for (null: a parent's practice for a child in no class). */
  classId: string | null;
  timeZone: string;
  /** Teachers assign to a class as one batch; a parent's worksheet stands alone. */
  createdByRole?: 'teacher' | 'parent';
  students: { id: string; gradeLevel: number }[];
  mode: 'interactive' | 'paper';
  source: 'skill' | 'adaptive';
  skillIds: string[];
  count: number;
  difficulty: Difficulty | 'auto';
  dueAt: Date | null;
  createdByUserId: string;
  now?: Date;
}

/**
 * T7.3a/T7.3b: one worksheet per student, each with its own seed so neighbours get different
 * problems, all sharing a batch id. Adaptive worksheets are built from each student's state.
 */
export async function assignWorksheets(db: PrismaClient, opts: AssignOptions) {
  const now = opts.now ?? new Date();
  const graph = await loadSkillGraph(db);
  const skills = new Map(graph.map((s) => [s.id, s]));
  for (const id of opts.skillIds) {
    const s = skills.get(id);
    if (!s || s.status !== 'active') {
      throw new AppError(
        400,
        'SKILL_NOT_PRACTICABLE',
        `“${s?.name ?? 'That skill'}” can’t be practiced yet`,
        {
          field: 'skillIds',
        },
      );
    }
  }
  const createdByRole = opts.createdByRole ?? 'teacher';
  const batchId = createdByRole === 'teacher' ? randomUUID() : null;
  const dueBefore = startOfNextLocalDay(now, opts.timeZone);

  const planned = await Promise.all(
    opts.students.map(async (student) => {
      const states = await loadStates(db, student.id);
      const seed = randomSeed();
      const specs =
        opts.source === 'skill'
          ? buildSkillWorksheet({
              skillIds: opts.skillIds,
              count: opts.count,
              seed,
              difficulty:
                opts.difficulty === 'auto'
                  ? (id) => difficultyForState(states.get(id))
                  : opts.difficulty,
            })
          : buildAdaptiveWorksheet({
              skills: graph,
              states,
              gradeLevel: student.gradeLevel,
              now,
              dueBefore,
              count: opts.count,
              seed,
            }).map((spec) =>
              opts.difficulty === 'auto'
                ? spec
                : { ...spec, difficulty: opts.difficulty as Difficulty },
            );
      return { student, seed, specs };
    }),
  );
  const empty = planned.find((p) => p.specs.length === 0);
  if (empty) {
    throw new AppError(
      409,
      'NOTHING_TO_PRACTICE',
      'There are no skills ready to practice for every chosen student',
    );
  }

  const created = await db.$transaction(async (tx) => {
    const out = [];
    for (const p of planned) {
      out.push(
        await insertWorksheet(
          tx,
          {
            studentId: p.student.id,
            classId: opts.classId,
            mode: opts.mode,
            source: opts.source,
            createdByRole,
            createdByUserId: opts.createdByUserId,
            batchId,
            dueAt: opts.dueAt,
            seed: p.seed,
            specs: p.specs,
          },
          skills,
        ),
      );
    }
    return out;
  });
  return {
    batchId,
    worksheets: created.map((w) => ({
      id: w.id,
      studentId: w.studentId,
      shortCode: w.shortCode,
      itemCount: w._count.items,
    })),
  };
}

/** T6.8: a placement worksheet, or null when no active skills are in the placement range. */
export async function createPlacementWorksheet(
  db: PrismaClient,
  opts: {
    student: { id: string; gradeLevel: number };
    classId: string | null;
    createdByRole: 'teacher' | 'student';
    createdByUserId: string | null;
  },
) {
  const graph = await loadSkillGraph(db);
  const seed = randomSeed();
  const specs = buildPlacementWorksheet({
    skills: graph,
    gradeLevel: opts.student.gradeLevel,
    seed,
  });
  if (specs.length === 0) return null;
  return insertWorksheet(
    db,
    {
      studentId: opts.student.id,
      classId: opts.classId,
      mode: 'interactive',
      source: 'placement',
      createdByRole: opts.createdByRole,
      createdByUserId: opts.createdByUserId,
      seed,
      specs,
    },
    new Map(graph.map((s) => [s.id, s])),
  );
}

/** A student's own adaptive practice worksheet, or null when there's nothing to practice. */
export async function createPracticeWorksheet(
  db: PrismaClient,
  opts: {
    student: { id: string; gradeLevel: number };
    classId: string;
    timeZone: string;
    now?: Date;
  },
) {
  const now = opts.now ?? new Date();
  const graph = await loadSkillGraph(db);
  const states = await loadStates(db, opts.student.id);
  const seed = randomSeed();
  const specs = buildAdaptiveWorksheet({
    skills: graph,
    states,
    gradeLevel: opts.student.gradeLevel,
    now,
    dueBefore: startOfNextLocalDay(now, opts.timeZone),
    seed,
  });
  if (specs.length === 0) return null;
  return insertWorksheet(
    db,
    {
      studentId: opts.student.id,
      classId: opts.classId,
      mode: 'interactive',
      source: 'adaptive',
      createdByRole: 'student',
      createdByUserId: null,
      seed,
      specs,
    },
    new Map(graph.map((s) => [s.id, s])),
  );
}

/**
 * T6.8: after a placement worksheet is completed, mark the skills it showed the student knows
 * (and their prerequisites) as mastered, with a review in 2 days to confirm. Skills already
 * mastered are left alone. Runs inside the completion transaction.
 */
export async function applyPlacement(tx: Tx, worksheetId: string, studentId: string, now: Date) {
  const attempts = await tx.attempt.findMany({
    where: { worksheetItem: { worksheetId } },
    select: { skillId: true, isCorrect: true },
  });
  const graph = await loadSkillGraph(tx);
  const known = inferPlacementMastery(graph, placementResults(attempts));
  const nextReviewAt = addDays(now, MASTERY_CONFIG.firstReviewDays);
  for (const skillId of known) {
    const data = {
      status: 'mastered' as const,
      masteryScore: MASTERY_CONFIG.masteredScore,
      masteredAt: now,
      reviewIntervalDays: MASTERY_CONFIG.firstReviewDays,
      nextReviewAt,
      reviewMisses: 0,
    };
    await tx.studentSkillState.upsert({
      where: { studentId_skillId: { studentId, skillId } },
      create: { studentId, skillId, ...data },
      update: {},
    });
    await tx.studentSkillState.updateMany({
      where: { studentId, skillId, status: { not: 'mastered' } },
      data: { ...data, masteryScore: { set: MASTERY_CONFIG.masteredScore } },
    });
  }
  return known;
}
