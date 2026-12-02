import { z } from 'zod';

// Request schemas and response types for /api/auth, shared by the API (validation) and the web
// app (form validation and typing). Error messages are written to be shown to users as-is.

/** Class codes: 6 characters from an alphabet without look-alikes (no 0/O/1/I/L). */
export const CLASS_CODE_PATTERN = /^[2-9ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;
export const STUDENT_CODE_PATTERN = /^[0-9]{4}$/;

export const PASSWORD_MIN_LENGTH = 10;
/** Upper bound so a huge "password" can't tie up the server hashing it. */
export const PASSWORD_MAX_LENGTH = 200;

/**
 * Teacher sign-up terms. PLACEHOLDER wording: the final text needs legal review before launch
 * (docs/privacy.md). Bump `version` whenever the text changes; the accepted version is stored on
 * the user.
 */
export const TEACHER_TERMS = {
  version: 'draft-2026-12-02',
  text:
    'I confirm that my school has authorized me to use MathScript with my students, and that I ' +
    'will add only students I teach.',
} as const;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'That email address is too long')
  .pipe(z.email('Enter a valid email address'));

export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters`);

export const registerSchema = z
  .object({
    email: emailSchema,
    password: newPasswordSchema,
    displayName: z.string().trim().min(1, 'Enter your name').max(80, 'Use at most 80 characters'),
    role: z.enum(['teacher', 'parent'], { error: 'Choose teacher or parent' }),
    /** Required (true) for teachers: they confirm TEACHER_TERMS. */
    acceptedTerms: z.boolean().optional(),
  })
  .refine((v) => v.role !== 'teacher' || v.acceptedTerms === true, {
    path: ['acceptedTerms'],
    message: 'Please confirm your school has authorized you',
  });
export type RegisterInput = z.input<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  // No length rules on login: just non-empty and bounded.
  password: z
    .string()
    .min(1, 'Enter your password')
    .max(PASSWORD_MAX_LENGTH, 'Password is too long'),
});
export type LoginInput = z.input<typeof loginSchema>;

export const studentLoginSchema = z.object({
  classCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(CLASS_CODE_PATTERN, 'Class codes have 6 letters and numbers'),
  studentCode: z.string().trim().regex(STUDENT_CODE_PATTERN, 'Your code has 4 numbers'),
});
export type StudentLoginInput = z.input<typeof studentLoginSchema>;

export type AdultRole = 'teacher' | 'parent' | 'admin';

/** Who is signed in, as returned by the API (no session ids or hashes). */
export type PublicAuth =
  | {
      kind: 'user';
      user: { id: string; email: string; role: AdultRole; displayName: string };
    }
  | {
      kind: 'student';
      student: { id: string; firstName: string; lastInitial: string; gradeLevel: number };
      classId: string;
      className: string;
    };

/** Response of GET /api/auth/me and of the login/register routes. `auth` is null when signed out. */
export interface AuthResponse {
  auth: PublicAuth | null;
}
