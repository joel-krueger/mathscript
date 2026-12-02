import type { PrismaClient } from '../db.js';
import { hashPassword } from '../auth/password.js';

/**
 * Development seed data (T1.9). Known logins, listed in the README:
 * never use these outside local development.
 */
export const DEV_LOGINS = {
  teacher: {
    email: 'teacher@example.com',
    password: 'dev-teacher-pass',
    displayName: 'Ms. Rivera',
  },
  parent: { email: 'parent@example.com', password: 'dev-parent-pass', displayName: 'Sam Okafor' },
} as const;

export const DEV_CLASS = {
  name: 'Room 12 Math',
  gradeLevel: 3,
  classCode: 'MATH23',
  timezone: 'America/Chicago',
} as const;

/** Students in the dev class. The parent is linked to the two marked `child`. */
export const DEV_STUDENTS = [
  { firstName: 'Amara', lastInitial: 'O', studentCode: '1001', child: true },
  { firstName: 'Ben', lastInitial: 'O', studentCode: '1002', child: true },
  { firstName: 'Chen', lastInitial: 'W', studentCode: '1003', child: false },
  { firstName: 'Diego', lastInitial: 'R', studentCode: '1004', child: false },
  { firstName: 'Fatima', lastInitial: 'S', studentCode: '1005', child: false },
] as const;

/**
 * Creates the dev teacher, parent, class, and students. Idempotent: running it again finds the
 * existing rows by their unique keys (email, class code, active student code) and changes nothing.
 * Existing password hashes are left alone.
 */
export async function seedDevData(db: PrismaClient): Promise<void> {
  const upsertUser = async (
    role: 'teacher' | 'parent',
    login: (typeof DEV_LOGINS)[typeof role],
  ) => {
    const existing = await db.user.findUnique({ where: { email: login.email } });
    if (existing) return existing;
    return db.user.create({
      data: {
        email: login.email,
        passwordHash: await hashPassword(login.password),
        role,
        displayName: login.displayName,
      },
    });
  };

  const teacher = await upsertUser('teacher', DEV_LOGINS.teacher);
  const parent = await upsertUser('parent', DEV_LOGINS.parent);

  await db.$transaction(async (tx) => {
    const cls = await tx.class.upsert({
      where: { classCode: DEV_CLASS.classCode },
      update: {},
      create: DEV_CLASS,
    });
    await tx.classTeacher.upsert({
      where: { classId_userId: { classId: cls.id, userId: teacher.id } },
      update: {},
      create: { classId: cls.id, userId: teacher.id },
    });

    for (const s of DEV_STUDENTS) {
      const enrollment =
        (await tx.enrollment.findFirst({
          where: { classId: cls.id, studentCode: s.studentCode, endedAt: null },
        })) ??
        (await tx.enrollment.create({
          data: {
            studentCode: s.studentCode,
            class: { connect: { id: cls.id } },
            student: {
              create: {
                firstName: s.firstName,
                lastInitial: s.lastInitial,
                gradeLevel: DEV_CLASS.gradeLevel,
              },
            },
          },
        }));

      if (s.child) {
        await tx.parentStudent.upsert({
          where: {
            parentUserId_studentId: { parentUserId: parent.id, studentId: enrollment.studentId },
          },
          update: {},
          create: { parentUserId: parent.id, studentId: enrollment.studentId },
        });
      }
    }
  });
}
