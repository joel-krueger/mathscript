import { z } from 'zod';
import { emailSchema, newPasswordSchema, type AdultRole } from './auth.js';

// Password reset (T12.3) and data deletion (T12.10).

/** How long a reset link or a deletion code works. */
export const VERIFICATION_TTL_MINUTES = 30;
/** Wrong guesses allowed before a deletion code stops working. */
export const VERIFICATION_MAX_ATTEMPTS = 5;
export const DELETION_CODE_PATTERN = /^[0-9]{6}$/;

export const passwordResetRequestSchema = z.object({ email: emailSchema });
export type PasswordResetRequestInput = z.input<typeof passwordResetRequestSchema>;

export const passwordResetConfirmSchema = z.object({
  token: z.string().trim().min(20).max(200),
  password: newPasswordSchema,
});
export type PasswordResetConfirmInput = z.input<typeof passwordResetConfirmSchema>;

export const deletionConfirmSchema = z.object({
  code: z.string().trim().regex(DELETION_CODE_PATTERN, 'The code has 6 numbers'),
});
export type DeletionConfirmInput = z.input<typeof deletionConfirmSchema>;

/** Returned when a deletion code has been emailed. `sentTo` is masked ("j•••@example.com"). */
export interface DeletionCodeResponse {
  requestId: string;
  sentTo: string;
  expiresAt: string;
}

// Admin support tool: find an account, then send a deletion code to the account's own email.

export const adminUserLookupSchema = z.object({ email: emailSchema });

export interface AdminUserLookupResponse {
  user: {
    id: string;
    email: string;
    role: AdultRole;
    displayName: string;
    createdAt: string;
    children: { id: string; firstName: string; lastInitial: string; gradeLevel: number }[];
  } | null;
}

export const adminDeletionRequestSchema = z.discriminatedUnion('target', [
  /** A child's data; the code goes to the linked parent. */
  z.object({ target: z.literal('student'), studentId: z.uuid(), parentUserId: z.uuid() }),
  /** An adult account; the code goes to that account's email. */
  z.object({ target: z.literal('account'), userId: z.uuid() }),
]);
export type AdminDeletionRequestInput = z.input<typeof adminDeletionRequestSchema>;

/** "jo•••@example.com": enough for support to confirm the address without reading it out. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '•••';
  const local = email.slice(0, at);
  return `${local.slice(0, Math.min(2, local.length - 1) || 1)}•••${email.slice(at)}`;
}
