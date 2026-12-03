import { expect, test } from '@playwright/test';
import { addStudents, answer, createClass, register, rightAnswers, studentSignIn } from './helpers';

// T12.1 flow 1: a teacher sets up a class and assigns a worksheet, a student completes it, the
// teacher sees the progress, and a parent redeems an invite and sees the same report.
test('teacher → student → teacher → parent', async ({ page: teacher, browser }) => {
  // 1. The teacher registers, creates a class, and adds students.
  await register(teacher, 'teacher', 'Ms. Rivera');
  const { classId, classCode } = await createClass(teacher, 'Room K');
  const codes = await addStudents(teacher, ['Amara Okafor', 'Ben Kim']);
  const roster = await (await teacher.request.get(`/api/classes/${classId}/students`)).json();
  const amaraId: string = roster.students.find(
    (s: { firstName: string }) => s.firstName === 'Amara',
  ).id;

  // 2. The teacher assigns a 5-problem worksheet to the class.
  await teacher.getByRole('link', { name: 'New worksheet' }).click();
  await teacher.getByRole('checkbox', { name: /Add within 5/ }).check();
  await teacher.getByRole('spinbutton', { name: 'Problems' }).fill('5');
  await teacher.getByRole('button', { name: 'Assign worksheet' }).click();
  await expect(teacher.getByText(/Assigned to 2 students/)).toBeVisible();

  // 3. Amara signs in with the class code and her code, and completes it (all right).
  const { worksheetId, answers } = await rightAnswers(teacher.request, classId, amaraId);
  const student = await studentSignIn(browser, classCode, codes['Amara O.']!);
  await student.getByRole('list', { name: 'Your worksheets' }).getByRole('link').first().click();
  await student.waitForURL(new RegExp(`/student/worksheets/${worksheetId}`));
  for (const [i, value] of answers.entries()) {
    await expect(student.getByText(`Problem ${i + 1} of 5`)).toBeVisible();
    await answer(student, value);
    await expect(student.getByText('Great job!')).toBeVisible();
    await student
      .getByRole('button', { name: i === answers.length - 1 ? 'Finish' : 'Next' })
      .click();
  }
  await expect(student.getByText('You finished!')).toBeVisible();

  // 4. The teacher sees her progress: the roster's report link, then the grid.
  await teacher.goto(`/teacher/classes/${classId}`);
  await teacher.getByRole('link', { name: 'Progress report for Amara O.' }).click();
  await expect(teacher.getByRole('heading', { name: /Amara O\./ })).toBeVisible();
  await expect(tile(teacher, 'Problems answered')).toHaveText('5');
  await expect(tile(teacher, 'Accuracy')).toHaveText('100%');
  await expect(teacher.getByRole('list', { name: 'Finished worksheets' })).toContainText('5 of 5');

  // 5. The teacher makes a parent invite; a parent signs up, redeems it, and sees the report.
  await teacher.goto(`/teacher/classes/${classId}`);
  await teacher.getByRole('button', { name: 'Manage Amara O.' }).click();
  await teacher.getByRole('button', { name: 'Invite a parent' }).click();
  await teacher.getByRole('button', { name: 'Make invite code' }).click();
  const invite = (await teacher.getByTestId('issued-code').textContent())!.trim();

  const parent = await (await browser.newContext()).newPage();
  await register(parent, 'parent', 'Sam Okafor');
  await parent.getByRole('link', { name: 'Enter an invite code' }).click();
  await parent.getByLabel('Invite code').fill(invite);
  await parent.getByRole('button', { name: 'Add child' }).click();
  const children = parent.getByRole('list', { name: 'Your children' });
  await expect(children.getByText('Amara O.')).toBeVisible();
  await children.getByRole('link', { name: 'Progress report' }).click();
  await expect(tile(parent, 'Problems answered')).toHaveText('5');
  await expect(parent.getByRole('list', { name: 'Finished worksheets' })).toContainText('5 of 5');
});

/** The value of a summary tile on the report. */
function tile(page: import('@playwright/test').Page, label: string) {
  return page
    .locator('dl > div')
    .filter({ has: page.locator('dt', { hasText: label }) })
    .locator('dd');
}
