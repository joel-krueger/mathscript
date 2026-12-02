import { AppError } from '../errors.js';

// Shared checks for single-use codes (parent invites, transfer codes). Each failure has its own
// message so a parent or teacher knows what to do next. Codes are 8 characters from a 31-letter
// alphabet and redemption is rate-limited, so distinguishing "expired" from "unknown" doesn't
// make guessing practical.

type OneTimeCode = { expiresAt: Date; redeemedAt: Date | null };

const WORDING = {
  invite: { name: 'invite code', prefix: 'INVITE' },
  transfer: { name: 'transfer code', prefix: 'TRANSFER' },
} as const;

/** Throws unless the code exists, is unused, and hasn't expired. */
export function checkOneTimeCode<T extends OneTimeCode>(
  row: T | null,
  kind: keyof typeof WORDING,
  now = new Date(),
): asserts row is T {
  const { name, prefix } = WORDING[kind];
  if (!row) {
    throw new AppError(
      400,
      `${prefix}_CODE_INVALID`,
      `That ${name} doesn’t work. Check it and try again.`,
      {
        field: 'code',
      },
    );
  }
  if (row.redeemedAt) {
    throw new AppError(
      400,
      `${prefix}_CODE_USED`,
      `That ${name} has already been used. Ask the teacher for a new one.`,
      {
        field: 'code',
      },
    );
  }
  if (row.expiresAt <= now) {
    throw new AppError(
      400,
      `${prefix}_CODE_EXPIRED`,
      `That ${name} has expired. Ask the teacher for a new one.`,
      {
        field: 'code',
      },
    );
  }
}
