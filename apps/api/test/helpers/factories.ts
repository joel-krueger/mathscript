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
  overrides: Partial<{ email: string; role: 'teacher' | 'parent' | 'admin'; displayName: string }> = {},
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
  overrides: Partial<{ name: string; gradeLevel: number; classCode: string; timezone: string }> = {},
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
