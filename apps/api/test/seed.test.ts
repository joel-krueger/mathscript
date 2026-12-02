import { describe, expect, it } from 'vitest';
import { testDb } from './helpers/db.js';
import { DEV_CLASS, DEV_LOGINS, DEV_STUDENTS, seedDevData } from '../src/dev/seed.js';
import { verifyPassword } from '../src/auth/password.js';

const db = testDb();

async function counts() {
  return {
    users: await db.user.count(),
    classes: await db.class.count(),
    classTeachers: await db.classTeacher.count(),
    students: await db.student.count(),
    enrollments: await db.enrollment.count(),
    parentLinks: await db.parentStudent.count(),
  };
}

describe('dev seed (T1.9)', () => {
  it('creates a teacher, a parent, a class of 5, and links the parent to 2 children', async () => {
    await seedDevData(db);

    expect(await counts()).toEqual({
      users: 2,
      classes: 1,
      classTeachers: 1,
      students: 5,
      enrollments: 5,
      parentLinks: 2,
    });

    const children = await db.parentStudent.findMany({
      where: { parent: { email: DEV_LOGINS.parent.email } },
      include: { student: true },
    });
    expect(children.map((c) => c.student.firstName).sort()).toEqual(
      DEV_STUDENTS.filter((s) => s.child).map((s) => s.firstName),
    );

    const cls = await db.class.findUniqueOrThrow({
      where: { classCode: DEV_CLASS.classCode },
      include: { teachers: { include: { user: true } } },
    });
    expect(cls.teachers.map((t) => t.user.email)).toEqual([DEV_LOGINS.teacher.email]);
  });

  it('stores real hashes of the documented dev passwords', async () => {
    await seedDevData(db);

    for (const login of Object.values(DEV_LOGINS)) {
      const user = await db.user.findUniqueOrThrow({ where: { email: login.email } });
      expect(await verifyPassword(user.passwordHash, login.password)).toBe(true);
    }
  });

  it('is idempotent: a second run changes nothing', async () => {
    await seedDevData(db);
    const before = await counts();
    const hashBefore = (
      await db.user.findUniqueOrThrow({ where: { email: DEV_LOGINS.teacher.email } })
    ).passwordHash;

    await seedDevData(db);

    expect(await counts()).toEqual(before);
    const hashAfter = (
      await db.user.findUniqueOrThrow({ where: { email: DEV_LOGINS.teacher.email } })
    ).passwordHash;
    expect(hashAfter).toBe(hashBefore);
  });
});
