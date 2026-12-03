import { expect, test } from '@playwright/test';
import { addStudents, answer, createClass, register, studentSignIn } from './helpers';

// T12.1 flow 2: three wrong answers in a row open the lesson; more wrong answers after the lesson
// raise a flag, and the teacher sees it in the inbox with the wrong answers.
test('3 wrong → lesson → more wrong → teacher sees the flag', async ({
  page: teacher,
  browser,
}) => {
  await register(teacher, 'teacher', 'Mr. Chen');
  const { classId, classCode } = await createClass(teacher, 'Room Help');
  const codes = await addStudents(teacher, ['Diego Ruiz']);

  // Ten "Add within 10" problems (a skill with a lesson), the easiest kind.
  const skills = await (await teacher.request.get('/api/skills?grade=0')).json();
  type Skill = { id: string; slug: string };
  const all: Skill[] = skills.domains.flatMap(
    (d: { clusters: { standards: { skills: Skill[] }[] }[] }) =>
      d.clusters.flatMap((c) => c.standards.flatMap((s) => s.skills)),
  );
  const skill = all.find((s) => s.slug === 'add-within-10')!;
  const roster = await (await teacher.request.get(`/api/classes/${classId}/students`)).json();
  const created = await teacher.request.post('/api/worksheets', {
    headers: { origin: new URL(teacher.url()).origin },
    data: {
      classId,
      studentIds: [roster.students[0].id],
      mode: 'interactive',
      source: 'skill',
      skillIds: [skill.id],
      count: 10,
      difficulty: 1,
    },
  });
  expect(created.status()).toBe(201);

  const student = await studentSignIn(browser, classCode, codes['Diego R.']!);
  await student.getByRole('list', { name: 'Your worksheets' }).getByRole('link').first().click();
  let lessonAfter = 0;
  for (let n = 1; n <= 10; n++) {
    await expect(student.getByText(`Problem ${n} of 10`)).toBeVisible();
    await answer(student, '99');
    await expect(student.getByText('Not quite')).toBeVisible();
    const review = student.getByRole('button', { name: 'Let’s review!' });
    if (!lessonAfter && (await review.count())) {
      lessonAfter = n;
      await review.click();
      const lesson = student.getByRole('dialog', { name: /Let’s review!/ });
      await expect(lesson.getByRole('heading', { level: 2 }).first()).toBeVisible();
      await lesson.getByRole('button', { name: 'Keep going' }).click();
      await expect(lesson).toBeHidden();
    } else {
      await student.getByRole('button', { name: n === 10 ? 'Finish' : 'Next' }).click();
    }
  }
  expect(lessonAfter).toBe(3);
  await expect(student.getByText('You finished!')).toBeVisible();

  // The teacher's header badge counts the new flag; the inbox shows Diego's wrong answers.
  await teacher.goto('/teacher');
  await teacher.getByRole('link', { name: 'Flags, 1 new' }).click();
  const card = teacher.getByRole('listitem').filter({ hasText: 'Diego R.' }).first();
  await expect(card).toBeVisible();
  await expect(card).toContainText('Add within 10');
  await card.getByRole('button', { name: /Show recent wrong answers/ }).click();
  await expect(card.getByText('99').first()).toBeVisible();
});
