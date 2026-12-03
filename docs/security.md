# Security checklist

The T12.2 security pass, kept up to date as routes change. Each item names the code that enforces it and the test that
checks it. Run the whole suite with `pnpm test`.

## Checklist

| #   | Check                                                                                                                                                                                                                                                                | Where                                                         | Test                                                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------- |
| 1   | **Every route has an explicit permission rule.** A table lists the expected result of every route for anonymous, a student, the student's teacher, another teacher, the student's parent, another parent, and an admin. A new route without an entry fails the test. | `apps/api/src/auth/permissions.ts`                            | `test/security/route-permissions.test.ts` ("route × role permissions")  |
| 2   | **CSRF.** Every state-changing request (anything but GET/HEAD/OPTIONS) under `/api` must carry an allowed `Origin` (or `Referer`). The test sends every POST/PATCH/DELETE route with no Origin and with a foreign one, as an admin.                                  | `apps/api/src/plugins/csrf.ts`                                | `route-permissions.test.ts` ("CSRF")                                    |
| 3   | **Session cookies** are `HttpOnly`, `SameSite=Lax`, signed, and `Secure` in production. Only a SHA-256 of the token is stored. Adults' sessions last 7 days, students' 1 day.                                                                                        | `apps/api/src/plugins/session.ts`, `auth/sessions.ts`         | `test/auth/sessions.test.ts`                                            |
| 4   | **Passwords** are hashed with Argon2id; unknown emails take as long as wrong passwords; sign-in is rate-limited per IP and per account.                                                                                                                              | `auth/password.ts`, `routes/auth.ts`, `auth/rate-limits.ts`   | `test/auth/routes.test.ts`, `test/auth/rate-limit.test.ts`              |
| 5   | **Password reset** links are single-use, expire in 30 minutes, are replaced by newer ones, sign the account out everywhere, and the request answers the same whether or not the email exists. Only a hash of the token is stored.                                    | `routes/account.ts`, `auth/verification.ts`                   | `test/account/account.test.ts`                                          |
| 6   | **Deletion** needs a 6-digit code emailed to the account holder (5 wrong guesses burn it, 30-minute expiry). An admin can start one but the code still goes to the account holder. Deletions are logged with a hashed id, no names.                                  | `routes/account.ts`                                           | `test/account/account.test.ts`                                          |
| 7   | **No answers reach students.** Student worksheet views carry the prompt and input kind only; the right answer and explanation come back only after an answer is submitted.                                                                                           | `apps/api/src/worksheets/views.ts` (`toStudentItem`)          | `route-permissions.test.ts` ("answers never reach students")            |
| 8   | **Student PII is a first name and a last initial.** Full last names given to bulk add are cut to the initial before saving; a longer `lastInitial` is rejected. The test scans every text column for the full names it entered.                                      | `packages/shared/src/classes.ts`, DB check constraints        | `route-permissions.test.ts` ("student PII"), `test/schema`              |
| 9   | **Security headers** (`@fastify/helmet`): a strict Content-Security-Policy (same-origin scripts only, no framing), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, HSTS, and no `X-Powered-By`.                                                   | `apps/api/src/app.ts` (`CONTENT_SECURITY_POLICY`)             | `route-permissions.test.ts` ("security headers")                        |
| 10  | **Codes are random and unguessable** (CSPRNG): class codes, student codes, invites, transfer codes, worksheet codes. Wrong student codes are rate-limited per class code. Worksheet codes that aren't yours look the same as ones that don't exist (404).            | `apps/api/src/codes.ts`                                       | `test/auth/rate-limit.test.ts`, route table (`by-code`)                 |
| 11  | **Admin access is logged.** Every admin request that touches a student or class logs the admin's id and the target; the admin support tool logs lookups and deletions.                                                                                               | `auth/permissions.ts` (`logAdminAccess`), `routes/account.ts` | (log lines)                                                             |
| 12  | **Logs don't hold student names or answers.** Request logs carry the method, URL (ids only) and status; bodies aren't logged. The console email sender, which logs reset links and codes, is refused in production.                                                  | `apps/api/src/env.ts` (`EMAIL_TRANSPORT`)                     | `apps/api/src/env.test.ts`                                              |
| 13  | **Production settings are required.** `SESSION_SECRET` (32+ characters), `APP_ORIGIN`, and SMTP email must be set when `NODE_ENV=production`, or the server refuses to start.                                                                                        | `apps/api/src/env.ts`                                         | `apps/api/src/env.test.ts`                                              |
| 14  | **SQL injection.** All queries go through Prisma or `$queryRaw` tagged templates (parameterized). No string-built SQL in app code (`$queryRawUnsafe` appears only in tests).                                                                                         | `apps/api/src`                                                | `grep -rn RawUnsafe apps/api/src --exclude-dir=generated` finds nothing |
| 15  | **Input validation.** Every body, query and route parameter is parsed with a Zod schema from `packages/shared`; errors use one shape and never echo stack traces.                                                                                                    | `packages/shared`, `plugins/error-handler.ts`                 | `test/errors.test.ts`                                                   |

## Permission summary

The route table in `route-permissions.test.ts` is the source of truth. In short:

- **Public:** health, sign-up, sign-in, sign-out, "who am I", student sign-in, password reset.
- **Any signed-in user:** the skill catalog and lessons.
- **A student:** only their own worksheets and practice.
- **A teacher:** classes they teach (any co-teacher), and the students currently in them, including those students'
  whole history. Losing the enrollment loses access.
- **A parent:** children linked to them; paper practice they made; deleting a child's data.
- **An admin:** every class and student check passes (each access is logged), plus the support tool. Admins can't
  sign in as anyone, and deletion still needs the account holder's emailed code.

## Not covered yet

- Monitoring and alerting on errors and latency (T12.8) wait for the hosting decision.
- There is no audit table for admin access yet; it is in the request log only.
- Rate limits are counted in memory in each API process. With `WEB_CONCURRENCY` processes (2 in production), a
  client can get up to that many times the limit before being slowed. Moving the counters to Postgres or Redis would
  fix it if it matters.
- Email addresses aren't verified at sign-up. Password reset and deletion prove control of the address at the time
  they're used.
