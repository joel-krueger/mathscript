import { isApiError } from './api';

/** Field name -> first error message, for showing next to inputs. */
export type FieldErrors = Record<string, string>;

type Issue = { path: PropertyKey[]; message: string };

/** First message per top-level field from a Zod (or API validation) issue list. */
export function fieldErrorsFromIssues(issues: readonly Issue[]): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of issues) {
    const field = String(issue.path[0] ?? '');
    if (field && !(field in errors)) errors[field] = issue.message;
  }
  return errors;
}

/**
 * Splits an API error into field errors (validation details, or `{ field }` details such as
 * EMAIL_TAKEN) and a form-level message for everything else.
 */
export function errorsFromApi(err: unknown): { fields: FieldErrors; form?: string } {
  if (!isApiError(err)) return { fields: {}, form: 'Something went wrong. Please try again.' };
  if (err.code === 'VALIDATION_ERROR' && Array.isArray(err.details)) {
    return { fields: fieldErrorsFromIssues(err.details as Issue[]) };
  }
  const field = (err.details as { field?: unknown } | undefined)?.field;
  if (typeof field === 'string') return { fields: { [field]: err.message } };
  return { fields: {}, form: err.message };
}
