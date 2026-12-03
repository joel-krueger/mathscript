import { describe, expect, it } from 'vitest';
import { CLASS_CODE_PATTERN, CODE_ALPHABET, INVITE_CODE_PATTERN } from '@mathscript/shared';
import { codeExpiry, randomClassCode, randomInviteCode, randomStudentCode } from './codes.js';

describe('code generators', () => {
  it('class codes are 6 characters with no look-alikes (0/O/1/I/L)', () => {
    for (let i = 0; i < 500; i++) {
      const code = randomClassCode();
      expect(code).toMatch(CLASS_CODE_PATTERN);
      expect(code).not.toMatch(/[0O1IL]/);
    }
  });

  it('invite codes are 8 characters', () => {
    for (let i = 0; i < 200; i++) expect(randomInviteCode()).toMatch(INVITE_CODE_PATTERN);
  });

  it('uses the whole alphabet', () => {
    const seen = new Set(Array.from({ length: 300 }, randomClassCode).join(''));
    expect(seen.size).toBe(CODE_ALPHABET.length);
  });

  it('student codes are 4 digits not starting with 0, avoiding taken codes', () => {
    const taken = new Set(Array.from({ length: 8990 }, (_, i) => String(1000 + i)));
    for (let i = 0; i < 50; i++) {
      const code = randomStudentCode(taken);
      expect(code).toMatch(/^[1-9][0-9]{3}$/);
      expect(taken.has(code)).toBe(false);
    }
  });

  it('refuses when every student code is taken', () => {
    const all = new Set(Array.from({ length: 9000 }, (_, i) => String(1000 + i)));
    expect(() => randomStudentCode(all)).toThrow(/no codes left/);
  });

  it('codes expire after 14 days', () => {
    const now = new Date('2026-12-02T12:00:00Z');
    expect(codeExpiry(now).toISOString()).toBe('2026-12-16T12:00:00.000Z');
  });
});
