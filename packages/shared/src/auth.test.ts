import { describe, expect, it } from 'vitest';
import { loginSchema, registerSchema, studentLoginSchema } from './auth.js';

describe('auth schemas', () => {
  const teacher = {
    email: '  Ada@Example.COM ',
    password: 'long enough pw',
    displayName: ' Ada ',
    role: 'teacher' as const,
    acceptedTerms: true,
  };

  it('normalizes email (trim, lowercase) and display name', () => {
    expect(registerSchema.parse(teacher)).toMatchObject({
      email: 'ada@example.com',
      displayName: 'Ada',
    });
  });

  it('rejects a short password with a user-facing message', () => {
    const result = registerSchema.safeParse({ ...teacher, password: 'short' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({
      path: ['password'],
      message: 'Use at least 10 characters',
    });
  });

  it('requires teachers, but not parents, to accept the terms', () => {
    const noTerms = { ...teacher, acceptedTerms: undefined };
    expect(registerSchema.safeParse(noTerms).error?.issues[0]?.path).toEqual(['acceptedTerms']);
    expect(registerSchema.safeParse({ ...noTerms, role: 'parent' }).success).toBe(true);
  });

  it('rejects other roles (admins are created by CLI only)', () => {
    expect(registerSchema.safeParse({ ...teacher, role: 'admin' }).success).toBe(false);
  });

  it('accepts any non-empty password on login', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
  });

  it('normalizes student codes: trims and uppercases the class code', () => {
    expect(studentLoginSchema.parse({ classCode: ' math23 ', studentCode: ' 1001 ' })).toEqual({
      classCode: 'MATH23',
      studentCode: '1001',
    });
  });

  it.each([
    ['class code with a look-alike letter', { classCode: 'MATHO3', studentCode: '1001' }],
    ['short class code', { classCode: 'MATH2', studentCode: '1001' }],
    ['5-digit student code', { classCode: 'MATH23', studentCode: '10011' }],
  ])('rejects a %s', (_label, input) => {
    expect(studentLoginSchema.safeParse(input).success).toBe(false);
  });
});
