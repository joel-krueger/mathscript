import { z } from 'zod';
import { STUDENT_CODE_PATTERN } from './auth.js';

// Request schemas and response types for classes, rosters, parent invites, and transfers
// (Phase 3). Error messages are written to be shown to users as-is.

/** Alphabet for every typed code (class codes, invites, transfers): no 0/O/1/I/L look-alikes. */
export const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const INVITE_CODE_PATTERN = /^[2-9ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;
export const INVITE_CODE_LENGTH = 8;
/** Parent invites and transfer codes expire after this many days. */
export const CODE_EXPIRY_DAYS = 14;

export const MIN_GRADE = 0;
export const MAX_GRADE = 8;
/** 0 is kindergarten. */
export const gradeLabel = (grade: number) => (grade === 0 ? 'Kindergarten' : `Grade ${grade}`);

/** The most students one bulk paste may add. */
export const BULK_MAX_STUDENTS = 60;

export function isValidTimeZone(tz: string): boolean {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const gradeSchema = z
  .number({ error: 'Choose a grade' })
  .int()
  .min(MIN_GRADE, 'Choose a grade')
  .max(MAX_GRADE, 'Choose a grade');

const classNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a class name')
  .max(80, 'Use at most 80 characters');

const timezoneSchema = z.string().trim().refine(isValidTimeZone, 'Choose a time zone');

export const createClassSchema = z.object({
  name: classNameSchema,
  gradeLevel: gradeSchema,
  timezone: timezoneSchema,
});
export type CreateClassInput = z.input<typeof createClassSchema>;

export const updateClassSchema = createClassSchema.partial();
export type UpdateClassInput = z.input<typeof updateClassSchema>;

export const newYearSchema = z.object({ name: classNameSchema.optional() });
export type NewYearInput = z.input<typeof newYearSchema>;

const firstNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a first name')
  .max(40, 'Use at most 40 characters');

/** One letter; stored uppercase. Only the initial is kept (data minimization). */
const lastInitialSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/\.$/, '').toUpperCase())
  .pipe(z.string().regex(/^\p{L}$/u, 'Enter one letter'));

const studentCodeSchema = z.string().trim().regex(STUDENT_CODE_PATTERN, 'Use 4 digits');

export const addStudentSchema = z.object({
  firstName: firstNameSchema,
  lastInitial: lastInitialSchema,
  /** Defaults to the class's grade. */
  gradeLevel: gradeSchema.optional(),
  /** Generated when omitted. */
  studentCode: studentCodeSchema.optional(),
});
export type AddStudentInput = z.input<typeof addStudentSchema>;

export const updateStudentSchema = z.object({
  firstName: firstNameSchema.optional(),
  lastInitial: lastInitialSchema.optional(),
  gradeLevel: gradeSchema.optional(),
  studentCode: studentCodeSchema.optional(),
});
export type UpdateStudentInput = z.input<typeof updateStudentSchema>;

export type ParsedName = { firstName: string; lastInitial: string };
export type RosterLineError = { line: number; text: string; message: string };

/**
 * Parses a pasted roster, one student per line. Accepts "First Last", "First L.", "First Middle
 * Last" (first name "First Middle"), and "Last, First". Only the last name's initial is kept.
 * Blank lines are skipped.
 */
export function parseRosterLines(text: string): { names: ParsedName[]; errors: RosterLineError[] } {
  const names: ParsedName[] = [];
  const errors: RosterLineError[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim().replace(/\s+/g, ' ');
    if (!line) return;
    let first: string;
    let last: string;
    const comma = line.indexOf(',');
    if (comma >= 0) {
      last = line.slice(0, comma).trim();
      first = line.slice(comma + 1).trim();
    } else {
      const parts = line.split(' ');
      last = parts.length > 1 ? (parts.pop() ?? '') : '';
      first = parts.join(' ');
    }
    const fail = (message: string) => errors.push({ line: index + 1, text: line, message });
    if (!first) return fail('Missing a first name');
    if (!last) return fail('Add a last name or initial');
    const initial = last.charAt(0).toUpperCase();
    if (!/^\p{L}$/u.test(initial)) return fail('The last name should start with a letter');
    if (first.length > 40) return fail('The first name is too long');
    names.push({ firstName: first, lastInitial: initial });
  });
  return { names, errors };
}

export const bulkAddStudentsSchema = z.object({
  /** Names, one per line (see parseRosterLines). */
  names: z.string().max(10_000, 'That list is too long'),
});
export type BulkAddStudentsInput = z.input<typeof bulkAddStudentsSchema>;

const codeSchema = (message: string) =>
  z
    .string()
    .trim()
    .toUpperCase()
    .transform((v) => v.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(INVITE_CODE_PATTERN, message));

export const redeemInviteSchema = z.object({
  code: codeSchema('Invite codes have 8 letters and numbers'),
});
export type RedeemInviteInput = z.input<typeof redeemInviteSchema>;

export const redeemTransferSchema = z.object({
  code: codeSchema('Transfer codes have 8 letters and numbers'),
});
export type RedeemTransferInput = z.input<typeof redeemTransferSchema>;

export const moveStudentSchema = z.object({ toClassId: z.uuid('Choose a class') });
export type MoveStudentInput = z.input<typeof moveStudentSchema>;

// ---------------------------------------------------------------------------------------------
// Responses. Dates are ISO strings.
// ---------------------------------------------------------------------------------------------

export interface ClassSummary {
  id: string;
  name: string;
  gradeLevel: number;
  classCode: string;
  timezone: string;
  createdAt: string;
  archivedAt: string | null;
  /** Students currently enrolled. */
  studentCount: number;
}

export interface ClassesResponse {
  classes: ClassSummary[];
}

export interface ClassResponse {
  class: ClassSummary;
}

export interface RosterStudent {
  id: string;
  firstName: string;
  lastInitial: string;
  gradeLevel: number;
  studentCode: string;
  enrolledAt: string;
  /** Parents linked to this student. */
  parentCount: number;
}

export interface RosterResponse {
  students: RosterStudent[];
}

export interface StudentResponse {
  student: RosterStudent;
}

export interface BulkAddResponse {
  students: RosterStudent[];
}

/** A one-time code (parent invite or transfer code). */
export interface IssuedCode {
  code: string;
  expiresAt: string;
}

export interface ParentChild {
  id: string;
  firstName: string;
  lastInitial: string;
  gradeLevel: number;
  /** Classes the child is currently enrolled in. */
  classes: { id: string; name: string }[];
}

export interface ParentChildrenResponse {
  children: ParentChild[];
}

export interface RedeemInviteResponse {
  child: ParentChild;
}
