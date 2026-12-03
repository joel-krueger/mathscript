import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClassSummary, RosterStudent } from '@mathscript/shared';
import { apiError, renderApp, stubApi, teacherAuth } from '../../test/harness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const me = { 'GET /auth/me': { body: { auth: teacherAuth } } };

const room12: ClassSummary = {
  id: 'c1',
  name: 'Room 12 Math',
  gradeLevel: 3,
  classCode: 'MATH23',
  timezone: 'America/Chicago',
  createdAt: '2026-09-01T12:00:00.000Z',
  archivedAt: null,
  studentCount: 2,
};
const amara: RosterStudent = {
  id: 's1',
  firstName: 'Amara',
  lastInitial: 'O',
  gradeLevel: 3,
  studentCode: '1001',
  enrolledAt: '2026-09-01T12:00:00.000Z',
  parentCount: 1,
};
const ben: RosterStudent = {
  ...amara,
  id: 's2',
  firstName: 'Ben',
  studentCode: '1002',
  parentCount: 0,
};

/** The page's notice (other cards may briefly show a "Loading…" status too). */
const notice = () => findNotice();
function findNotice() {
  return waitFor(() => {
    const el = screen.getAllByRole('status').find((s) => s.textContent !== 'Loading…');
    if (!el) throw new Error('no notice yet');
    return el;
  });
}

function fill(label: string, value: string, scope: HTMLElement = document.body) {
  fireEvent.change(within(scope).getByLabelText(label), { target: { value } });
}

describe('teacher class list (T3.6)', () => {
  it('lists classes with their codes and links to each class', async () => {
    stubApi({ ...me, 'GET /classes': { body: { classes: [room12] } } });
    renderApp('/teacher');
    const list = await screen.findByRole('list', { name: 'Your classes' });
    expect(within(list).getByText('MATH23')).toBeTruthy();
    expect(within(list).getByRole('link').getAttribute('href')).toBe('/teacher/classes/c1');
    expect(within(list).getByText(/Grade 3 · 2 students/)).toBeTruthy();
  });

  it('a new teacher creates their first class and sees its code', async () => {
    let classes: ClassSummary[] = [];
    const calls = stubApi({
      ...me,
      'GET /classes': () => ({ body: { classes } }),
      'POST /classes': (body) => {
        classes = [{ ...room12, ...(body as object), studentCount: 0, classCode: 'NEWC0D' }];
        return { status: 201, body: { class: classes[0] } };
      },
    });
    renderApp('/teacher');
    expect(await screen.findByRole('heading', { name: 'Create your first class' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Create class' }));
    expect(await screen.findByText('Enter a class name')).toBeTruthy();

    fill('Class name', 'Room 12 Math');
    fill('Grade', '0');
    fill('Time zone', 'America/Denver');
    fireEvent.click(screen.getByRole('button', { name: 'Create class' }));

    expect(await screen.findByText('NEWC0D')).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Room 12 Math',
      gradeLevel: 0,
      timezone: 'America/Denver',
    });
  });
});

describe('class roster (T3.7)', () => {
  const classRoutes = (students: RosterStudent[]) => ({
    ...me,
    'GET /classes/c1': { body: { class: room12 } },
    'GET /classes/c1/students': () => ({ body: { students } }),
    'GET /classes': { body: { classes: [room12] } },
    'GET /classes/c1/worksheets': { body: { assignments: [] } },
  });

  it('shows the class code and the roster with codes', async () => {
    stubApi(classRoutes([amara, ben]));
    renderApp('/teacher/classes/c1');
    expect((await screen.findByTestId('class-code')).textContent).toBe('MATH23');
    const roster = await screen.findByRole('list', { name: 'Roster' });
    expect(within(roster).getByLabelText('Code for Amara O.').textContent).toBe('1001');
    expect(within(roster).getByText('1 parent linked')).toBeTruthy();
    expect(within(roster).getByText('No parent linked')).toBeTruthy();
  });

  it('adds one student and shows a field error for a taken code', async () => {
    const students = [amara];
    const calls = stubApi({
      ...classRoutes(students),
      'POST /classes/c1/students': (body) => {
        const { studentCode } = body as { studentCode?: string };
        if (studentCode === '1001') {
          return apiError(
            409,
            'STUDENT_CODE_TAKEN',
            'Another student in this class has that code',
            {
              field: 'studentCode',
            },
          );
        }
        const created = { ...ben, studentCode: '4321' };
        students.push(created);
        return { status: 201, body: { student: created } };
      },
    });
    renderApp('/teacher/classes/c1');
    const form = await screen.findByRole('form', { name: 'Add one student' });
    fill('First name', 'Ben', form);
    fill('Last initial', 'k.', form);
    fill('Student code', '1001', form);
    fireEvent.click(within(form).getByRole('button', { name: 'Add student' }));
    expect(
      await within(form).findByText('Another student in this class has that code'),
    ).toBeTruthy();

    fill('Student code', '', form);
    fireEvent.click(within(form).getByRole('button', { name: 'Add student' }));
    expect((await notice()).textContent).toContain('Added Ben O. with code 4321');
    expect(calls.filter((c) => c.method === 'POST').at(-1)?.body).toEqual({
      firstName: 'Ben',
      lastInitial: 'K',
    });
    expect(await screen.findByLabelText('Code for Ben O.')).toBeTruthy();
  });

  it('bulk add checks lines before sending, then adds everyone', async () => {
    const calls = stubApi({
      ...classRoutes([]),
      'POST /classes/c1/students/bulk': {
        status: 201,
        body: { students: [amara, ben] },
      },
    });
    renderApp('/teacher/classes/c1');
    fireEvent.click(await screen.findByRole('tab', { name: 'Paste a list' }));
    fill('Names, one per line', 'Amara Okafor\nBen');
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 student' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Line 2 (“Ben”): Add a last name or initial',
    );
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    fill('Names, one per line', 'Amara Okafor\nBen Okafor');
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 students' }));
    expect((await notice()).textContent).toContain('Added 2 students');
  });

  it('removing a student asks first', async () => {
    const calls = stubApi({
      ...classRoutes([amara]),
      'DELETE /classes/c1/students/s1': { status: 204 },
    });
    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    renderApp('/teacher/classes/c1');
    fireEvent.click(await screen.findByRole('button', { name: 'Manage Amara O.' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect((await notice()).textContent).toContain('Removed Amara O.');
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('a new class code after confirming (T3.11)', async () => {
    let cls = room12;
    stubApi({
      ...classRoutes([amara]),
      'GET /classes/c1': () => ({ body: { class: cls } }),
      'POST /classes/c1/regenerate-code': () => {
        cls = { ...room12, classCode: 'ZZZ999' };
        return { body: { class: cls } };
      },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderApp('/teacher/classes/c1');
    fireEvent.click(await screen.findByRole('button', { name: 'New class code' }));
    expect((await notice()).textContent).toContain('New class code: ZZZ999');
    expect((await screen.findByTestId('class-code')).textContent).toBe('ZZZ999');
  });

  it('an archived class is read-only', async () => {
    stubApi({
      ...classRoutes([amara]),
      'GET /classes/c1': { body: { class: { ...room12, archivedAt: '2027-06-01T00:00:00.000Z' } } },
    });
    renderApp('/teacher/classes/c1');
    expect(await screen.findByText(/This class is archived/)).toBeTruthy();
    expect(await screen.findByRole('list', { name: 'Roster' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Manage Amara O.' })).toBeNull();
    expect(screen.queryByRole('form', { name: 'Add one student' })).toBeNull();
  });

  it('login cards show the class code and each student code', async () => {
    stubApi(classRoutes([amara, ben]));
    renderApp('/teacher/classes/c1/cards');
    const cards = await screen.findByRole('list', { name: 'Login cards' });
    expect(within(cards).getAllByText('MATH23')).toHaveLength(2);
    expect(within(cards).getByText('1002')).toBeTruthy();
  });
});

describe('parent invites and transfers (T3.8, T3.10)', () => {
  const routes = {
    ...me,
    'GET /classes/c1': { body: { class: room12 } },
    'GET /classes/c1/students': { body: { students: [amara] } },
    'GET /classes': { body: { classes: [room12] } },
  };

  it('makes a printable parent invite code', async () => {
    stubApi({
      ...routes,
      'POST /classes/c1/students/s1/parent-invites': {
        status: 201,
        body: { code: 'ABCDEFGH', expiresAt: '2026-12-16T12:00:00.000Z' },
      },
    });
    renderApp('/teacher/classes/c1');
    fireEvent.click(await screen.findByRole('button', { name: 'Manage Amara O.' }));
    fireEvent.click(screen.getByRole('button', { name: 'Invite a parent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Make invite code' }));
    expect((await screen.findByTestId('issued-code')).textContent).toBe('ABCD-EFGH');
    expect(screen.getByText(/Expires Dec 16, 2026/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Print' })).toBeTruthy();
  });

  it('receives a transferred student, showing API errors on the field', async () => {
    stubApi({
      ...routes,
      'POST /classes/c1/transfers/redeem': (body) =>
        (body as { code: string }).code === 'USEDUSED'
          ? apiError(400, 'TRANSFER_CODE_USED', 'That transfer code has already been used.', {
              field: 'code',
            })
          : { status: 201, body: { student: { ...ben, studentCode: '7777' } } },
    });
    renderApp('/teacher/classes/c1');
    await screen.findByLabelText('Transfer code');
    fill('Transfer code', 'USEDUSED');
    fireEvent.click(screen.getByRole('button', { name: 'Add to class' }));
    expect(await screen.findByText('That transfer code has already been used.')).toBeTruthy();
    fill('Transfer code', 'GOODCODE');
    fireEvent.click(screen.getByRole('button', { name: 'Add to class' }));
    expect((await notice()).textContent).toContain('Ben O. joined this class with code 7777');
  });
});
