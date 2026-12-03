import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';

export const PASSWORD = 'a good long password';
let n = 0;
export const uniqueEmail = (who: string) => `${who}-${Date.now()}-${++n}@example.test`;

/** Signs up through the register page; lands on the role's home page. */
export async function register(page: Page, role: 'teacher' | 'parent', name: string) {
  const email = uniqueEmail(role);
  await page.goto('/register');
  // The radio is visually hidden inside its label; click the label like a person would.
  await page.locator('label', { has: page.getByRole('radio', { name: role }) }).click();
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  if (role === 'teacher') await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(role === 'teacher' ? /\/teacher$/ : /\/parent/);
  return email;
}

/** Creates a Kindergarten class from the teacher home page and opens it. Returns its id and code. */
export async function createClass(page: Page, name: string) {
  await page.getByRole('button', { name: 'New class' }).click();
  await page.getByLabel('Class name').fill(name);
  await page.getByLabel('Grade', { exact: true }).selectOption('0');
  await page.getByRole('button', { name: 'Create class' }).click();
  await page
    .getByRole('list', { name: 'Your classes' })
    .getByRole('link', { name: new RegExp(name) })
    .click();
  await page.waitForURL(/\/teacher\/classes\/[0-9a-f-]+$/);
  const classId = page.url().split('/').at(-1)!;
  const classCode = (await page.getByTestId('class-code').textContent())!.trim();
  return { classId, classCode };
}

/** Pastes a roster ("First Last" per line). Returns each student's 4-digit code by "First L." name. */
export async function addStudents(page: Page, names: string[]) {
  await page.getByRole('tab', { name: 'Paste a list' }).click();
  await page.getByLabel('Names, one per line').fill(names.join('\n'));
  const students = names.length === 1 ? 'student' : 'students';
  await page.getByRole('button', { name: `Add ${names.length} ${students}` }).click();
  await expect(page.getByText(new RegExp(`Added ${names.length} ${students}`))).toBeVisible();
  const codes: Record<string, string> = {};
  for (const full of names) {
    const [first, last] = full.split(' ') as [string, string];
    const label = `${first} ${last[0]}.`;
    codes[label] = (await page.getByLabel(`Code for ${label}`).textContent())!.trim();
  }
  return codes;
}

export async function studentSignIn(browser: Browser, classCode: string, studentCode: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/student/login');
  await page.getByLabel('Class code').fill(classCode);
  await page.getByLabel(/code/i).nth(1).fill(studentCode);
  await page.getByRole('button', { name: /Sign in|Go/i }).click();
  await expect(page.getByRole('list', { name: 'Your worksheets' })).toBeVisible();
  return page;
}

/** Types an answer on the player's keypad and checks it. */
export async function answer(page: Page, value: string) {
  for (const key of value) await page.getByRole('button', { name: key, exact: true }).click();
  await page.getByRole('button', { name: 'Check' }).click();
}

/** The worksheets of a class assignment and their right answers, as the teacher sees them. */
export async function rightAnswers(request: APIRequestContext, classId: string, studentId: string) {
  const list = await (await request.get(`/api/classes/${classId}/worksheets`)).json();
  type Row = { worksheetId: string; student: { id: string } };
  const assignments: { worksheets: Row[] }[] = list.assignments;
  const ws = assignments.flatMap((a) => a.worksheets).find((w) => w.student.id === studentId)!;
  const review = await (await request.get(`/api/worksheets/${ws.worksheetId}`)).json();
  return {
    worksheetId: ws.worksheetId,
    answers: (review.worksheet.items as { correctAnswer: string }[]).map((i) => i.correctAnswer),
  };
}
