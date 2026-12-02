import type { PrismaClient } from '../../src/db.js';
import { testDb } from './db.js';

// Minimal row factories for integration tests. Each call makes a unique row; pass overrides
// for the fields a test cares about.

let counter = 0;
const next = () => ++counter;

/** A valid 6-character class code (unambiguous alphabet) that is unique per call. */
export function makeClassCode(n = next()): string {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code = alphabet[n % alphabet.length] + code;
    n = Math.floor(n / alphabet.length);
  }
  return code;
}

export function createUser(
  overrides: Partial<{
    email: string;
    role: 'teacher' | 'parent' | 'admin';
    displayName: string;
  }> = {},
  db: PrismaClient = testDb(),
) {
  const n = next();
  return db.user.create({
    data: {
      email: `user${n}@example.test`,
      passwordHash: 'not-a-real-hash',
      role: 'teacher',
      displayName: `User ${n}`,
      ...overrides,
    },
  });
}

export function createClass(
  overrides: Partial<{
    name: string;
    gradeLevel: number;
    classCode: string;
    timezone: string;
  }> = {},
  db: PrismaClient = testDb(),
) {
  const n = next();
  return db.class.create({
    data: {
      name: `Class ${n}`,
      gradeLevel: 3,
      classCode: makeClassCode(n),
      timezone: 'America/Chicago',
      ...overrides,
    },
  });
}

export function createStudent(
  overrides: Partial<{ firstName: string; lastInitial: string; gradeLevel: number }> = {},
  db: PrismaClient = testDb(),
) {
  return db.student.create({
    data: { firstName: `Kid${next()}`, lastInitial: 'K', gradeLevel: 3, ...overrides },
  });
}

export function enroll(
  classId: string,
  studentId: string,
  studentCode = String(1000 + (next() % 9000)),
  db: PrismaClient = testDb(),
) {
  return db.enrollment.create({ data: { classId, studentId, studentCode } });
}

export function createStandard(
  overrides: Partial<{ code: string; grade: number }> = {},
  db: PrismaClient = testDb(),
) {
  const n = next();
  return db.standard.create({
    data: {
      code: `3.OA.A.${n}`,
      grade: 3,
      domain: 'Operations and Algebraic Thinking',
      cluster: 'Represent and solve problems involving multiplication and division',
      description: `Standard ${n}`,
      ...overrides,
    },
  });
}

export async function createSkill(
  overrides: Partial<{
    slug: string;
    standardId: string;
    grade: number;
    sortOrder: number;
    generatorKey: string | null;
    status: 'active' | 'pending' | 'inactive';
  }> = {},
  db: PrismaClient = testDb(),
) {
  const n = next();
  const standardId = overrides.standardId ?? (await createStandard({}, db)).id;
  return db.skill.create({
    data: {
      slug: `skill-${n}`,
      name: `Skill ${n}`,
      grade: 3,
      sortOrder: n,
      generatorKey: `skill-${n}`,
      status: 'active',
      ...overrides,
      standardId,
    },
  });
}

/** A valid 8-character code (unambiguous alphabet) that is unique per call. */
export function makeShortCode(n = next()): string {
  return `22${makeClassCode(n)}`;
}

export function createWorksheet(
  studentId: string,
  overrides: Partial<{
    mode: 'interactive' | 'paper';
    source: 'skill' | 'adaptive' | 'placement';
    createdByRole: 'teacher' | 'parent' | 'student';
    createdByUserId: string | null;
    classId: string | null;
    shortCode: string;
    seed: number;
  }> = {},
  db: PrismaClient = testDb(),
) {
  return db.worksheet.create({
    data: {
      mode: 'interactive',
      source: 'skill',
      seed: 12345,
      createdByRole: 'student',
      shortCode: makeShortCode(),
      ...overrides,
      studentId,
    },
  });
}

export function createItem(
  worksheetId: string,
  skillId: string,
  overrides: Partial<{
    position: number;
    difficulty: number;
    seed: number;
    generatorVersion: number;
  }> = {},
  db: PrismaClient = testDb(),
) {
  return db.worksheetItem.create({
    data: {
      worksheetId,
      skillId,
      position: 1,
      generatorKey: 'add-within-10',
      generatorVersion: 1,
      seed: 7,
      difficulty: 1,
      problemJson: {
        prompt: [{ type: 'text', value: '3 + 4 = ?' }],
        answer: { type: 'integer', value: 7 },
      },
      ...overrides,
    },
  });
}
