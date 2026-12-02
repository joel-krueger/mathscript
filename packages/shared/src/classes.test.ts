import { describe, expect, it } from 'vitest';
import {
  addStudentSchema,
  createClassSchema,
  gradeLabel,
  parseRosterLines,
  redeemInviteSchema,
} from './classes.js';

describe('parseRosterLines', () => {
  it('keeps only the last initial and handles common formats', () => {
    const { names, errors } = parseRosterLines(
      ['Amara Okafor', '  ben   k. ', 'Mary Ann Smith', 'Wong, Chen', '', 'Zoë Ångström'].join(
        '\n',
      ),
    );
    expect(errors).toEqual([]);
    expect(names).toEqual([
      { firstName: 'Amara', lastInitial: 'O' },
      { firstName: 'ben', lastInitial: 'K' },
      { firstName: 'Mary Ann', lastInitial: 'S' },
      { firstName: 'Chen', lastInitial: 'W' },
      { firstName: 'Zoë', lastInitial: 'Å' },
    ]);
  });

  it('reports bad lines with their line numbers', () => {
    const { errors } = parseRosterLines('Ben\r\nAmara O\n, Smith\nJo 42');
    expect(errors).toEqual([
      { line: 1, text: 'Ben', message: 'Add a last name or initial' },
      { line: 3, text: ', Smith', message: 'Add a last name or initial' },
      { line: 4, text: 'Jo 42', message: 'The last name should start with a letter' },
    ]);
  });
});

describe('class and student schemas', () => {
  it('validates time zones and grades', () => {
    expect(
      createClassSchema.safeParse({ name: 'A', gradeLevel: 0, timezone: 'America/Denver' }).success,
    ).toBe(true);
    expect(
      createClassSchema.safeParse({ name: 'A', gradeLevel: 0, timezone: 'Not/AZone' }).success,
    ).toBe(false);
    expect(createClassSchema.safeParse({ name: 'A', gradeLevel: 9, timezone: 'UTC' }).success).toBe(
      false,
    );
  });

  it('normalizes the last initial', () => {
    expect(addStudentSchema.parse({ firstName: ' Amara ', lastInitial: 'o.' })).toEqual({
      firstName: 'Amara',
      lastInitial: 'O',
    });
    expect(addStudentSchema.safeParse({ firstName: 'A', lastInitial: 'Ok' }).success).toBe(false);
  });

  it('normalizes typed codes', () => {
    expect(redeemInviteSchema.parse({ code: ' abcd-efgh ' })).toEqual({ code: 'ABCDEFGH' });
    expect(redeemInviteSchema.safeParse({ code: 'ABCDEFG0' }).success).toBe(false);
  });

  it('labels kindergarten', () => {
    expect(gradeLabel(0)).toBe('Kindergarten');
    expect(gradeLabel(3)).toBe('Grade 3');
  });
});
