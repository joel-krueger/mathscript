import { describe, expect, it } from 'vitest';
import { testDb } from '../helpers/db.js';
import { expectConstraintViolation } from '../helpers/constraints.js';
import { createClass, createStudent, createUser, enroll } from '../helpers/factories.js';

const db = testDb();

describe('classes, students, and enrollments (T1.2)', () => {
  describe('classes', () => {
    it('rejects a duplicate class code', async () => {
      await createClass({ classCode: 'MATH23' });
      await expectConstraintViolation(
        createClass({ classCode: 'MATH23' }),
        'classes_class_code_key',
      );
    });

    it.each([
      ['lowercase', 'math23'],
      ['ambiguous characters (O, 0, I, 1, L)', 'MO0I1L'],
      ['too short', 'MATH2'],
      ['too long', 'MATH234'],
    ])('rejects a class code that is %s', async (_label, classCode) => {
      await expectConstraintViolation(createClass({ classCode }), 'classes_class_code_format');
    });

    it.each([-1, 9])('rejects grade level %i', async (gradeLevel) => {
      await expectConstraintViolation(createClass({ gradeLevel }), 'classes_grade_level_range');
    });

    it('accepts kindergarten (0) through grade 8', async () => {
      await createClass({ gradeLevel: 0 });
      await createClass({ gradeLevel: 8 });
      expect(await db.class.count()).toBe(2);
    });

    it('links co-teachers, and rejects linking the same teacher twice', async () => {
      const cls = await createClass();
      const [a, b] = [await createUser(), await createUser()];
      await db.classTeacher.createMany({
        data: [
          { classId: cls.id, userId: a.id },
          { classId: cls.id, userId: b.id },
        ],
      });

      expect(await db.classTeacher.count({ where: { classId: cls.id } })).toBe(2);
      await expectConstraintViolation(
        db.classTeacher.create({ data: { classId: cls.id, userId: a.id } }),
        'class_teachers_pkey',
      );
    });
  });

  describe('students', () => {
    it('rejects a last initial longer than one character', async () => {
      await expectConstraintViolation(
        createStudent({ lastInitial: 'Ko' }),
        'students_last_initial_one_char',
      );
    });

    it('rejects a blank first name', async () => {
      await expectConstraintViolation(
        createStudent({ firstName: ' ' }),
        'students_first_name_not_blank',
      );
    });
  });

  describe('enrollments', () => {
    it('rejects a duplicate student code among active enrollments in a class', async () => {
      const cls = await createClass();
      await enroll(cls.id, (await createStudent()).id, '1234');

      await expectConstraintViolation(
        enroll(cls.id, (await createStudent()).id, '1234'),
        'enrollments_active_class_student_code_key',
      );
    });

    it('allows the same student code in different classes', async () => {
      const student = await createStudent();
      await enroll((await createClass()).id, student.id, '1234');
      await enroll((await createClass()).id, student.id, '1234');
      expect(await db.enrollment.count()).toBe(2);
    });

    it('frees a student code when the enrollment ends', async () => {
      const cls = await createClass();
      const first = await enroll(cls.id, (await createStudent()).id, '1234');
      await db.enrollment.update({ where: { id: first.id }, data: { endedAt: new Date() } });

      await enroll(cls.id, (await createStudent()).id, '1234');
      expect(await db.enrollment.count({ where: { classId: cls.id } })).toBe(2);
    });

    it('rejects enrolling a student twice in the same class at once, but allows re-enrolling', async () => {
      const cls = await createClass();
      const student = await createStudent();
      const first = await enroll(cls.id, student.id, '1111');

      await expectConstraintViolation(
        enroll(cls.id, student.id, '2222'),
        'enrollments_active_class_student_key',
      );

      await db.enrollment.update({ where: { id: first.id }, data: { endedAt: new Date() } });
      await enroll(cls.id, student.id, '2222');
    });

    it.each(['123', '12345', '12a4'])('rejects student code %s', async (code) => {
      await expectConstraintViolation(
        enroll((await createClass()).id, (await createStudent()).id, code),
        'enrollments_student_code_format',
      );
    });

    it('rejects an end date before the enrollment date', async () => {
      const e = await enroll((await createClass()).id, (await createStudent()).id);
      await expectConstraintViolation(
        db.enrollment.update({
          where: { id: e.id },
          data: { endedAt: new Date(e.enrolledAt.getTime() - 1000) },
        }),
        'enrollments_ended_after_enrolled',
      );
    });
  });

  describe('cascade rules', () => {
    it('archiving a class keeps its students and enrollments', async () => {
      const cls = await createClass();
      const student = await createStudent();
      await enroll(cls.id, student.id);

      await db.class.update({ where: { id: cls.id }, data: { archivedAt: new Date() } });

      expect(await db.student.findUnique({ where: { id: student.id } })).not.toBeNull();
      expect(await db.enrollment.count({ where: { classId: cls.id } })).toBe(1);
    });

    it('ending an enrollment keeps the student', async () => {
      const student = await createStudent();
      const e = await enroll((await createClass()).id, student.id);

      await db.enrollment.update({ where: { id: e.id }, data: { endedAt: new Date() } });

      expect(await db.student.findUnique({ where: { id: student.id } })).not.toBeNull();
    });

    it('refuses to delete a class that has enrollments', async () => {
      const cls = await createClass();
      await enroll(cls.id, (await createStudent()).id);

      await expectConstraintViolation(
        db.class.delete({ where: { id: cls.id } }),
        'enrollments_class_id_fkey',
      );
    });

    it('deleting a class removes its teacher links but not the teachers', async () => {
      const cls = await createClass();
      const teacher = await createUser();
      await db.classTeacher.create({ data: { classId: cls.id, userId: teacher.id } });

      await db.class.delete({ where: { id: cls.id } });

      expect(await db.classTeacher.count()).toBe(0);
      expect(await db.user.count()).toBe(1);
    });

    it('deleting a student removes their enrollments but not the class', async () => {
      const cls = await createClass();
      const student = await createStudent();
      await enroll(cls.id, student.id);

      await db.student.delete({ where: { id: student.id } });

      expect(await db.enrollment.count()).toBe(0);
      expect(await db.class.count()).toBe(1);
    });
  });
});
