import { expect } from 'vitest';

/**
 * Asserts that a database write is rejected by one specific constraint (unique index, CHECK,
 * foreign key, ...). Prisma's error messages name the constraint, so matching on the name
 * proves the right rule fired rather than some unrelated error.
 */
export async function expectConstraintViolation(
  write: Promise<unknown>,
  constraintName: string,
): Promise<void> {
  await expect(write).rejects.toThrow(constraintName);
}
