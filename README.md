# MathScript

An adaptive math practice platform for children, built around the Common Core skill hierarchy.
See [PLAN.md](./PLAN.md) for the full implementation plan.

## Prerequisites

- Node.js 22 (see `.nvmrc`; `nvm use`)
- pnpm 10 (`corepack enable` picks up the version pinned in `package.json`)
- Docker (for local Postgres)

## Setup

```sh
pnpm install
```

## Scripts

| Command              | Description                                              |
| -------------------- | -------------------------------------------------------- |
| `pnpm typecheck`     | Type-check every workspace package                       |
| `pnpm lint`          | Lint the whole repo with ESLint                          |
| `pnpm lint:fix`      | Lint and auto-fix what ESLint can                        |
| `pnpm format`        | Format the whole repo with Prettier                      |
| `pnpm format:check`  | Check formatting without writing (used in CI)            |
| `pnpm test`          | Run all Vitest projects once                             |
| `pnpm test:watch`    | Run Vitest in watch mode                                 |
| `pnpm catalog:check` | Validate the skill catalog YAML and lessons (used in CI) |
| `pnpm catalog:sync`  | Copy the skill catalog into `DATABASE_URL` (idempotent)  |

## Local database

Postgres 16 runs in Docker via `docker-compose.yml` (service `db`, data in the `pgdata` volume).

```sh
cp .env.example .env   # first time only
pnpm db:up             # start and wait until healthy
pnpm db:logs           # follow logs
pnpm db:down           # stop (data is kept in the volume)
```

Connection URLs (also in `.env.example`):

- App: `postgresql://mathscript:mathscript@localhost:5432/mathscript`
- Integration tests: `postgresql://mathscript:mathscript@localhost:5432/mathscript_test`

The test database is created by `docker/postgres/init/01-create-test-db.sql`, which only runs when the volume is first
initialized. To recreate from scratch: `docker compose down -v && pnpm db:up`.

Connect with psql:

```sh
docker compose exec db psql -U mathscript                   # inside the container
psql postgresql://mathscript:mathscript@localhost:5432/mathscript   # from the host, if psql is installed
```

## Running the API

The Fastify API lives in `apps/api`. It reads the repo-root `.env` (real environment variables take precedence) and
validates it with Zod at startup; a missing or invalid variable prints the issues and exits with code 1.

```sh
pnpm dev:api                          # watch mode (tsx), same as: pnpm --filter @mathscript/api dev
pnpm --filter @mathscript/api start   # run without watch
curl localhost:3000/health            # {"ok":true}
```

| Variable          | Default                           | Notes                                                                                                     |
| ----------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`    | (required)                        | Postgres connection URL                                                                                   |
| `NODE_ENV`        | `development`                     | `development` \| `test` \| `production`                                                                   |
| `PORT`            | `3000`                            |                                                                                                           |
| `HOST`            | `127.0.0.1`                       |                                                                                                           |
| `LOG_LEVEL`       | `info`                            | pino level; logs are pretty-printed in `development` only                                                 |
| `SESSION_SECRET`  | dev-only value                    | Signs the session cookie; at least 32 characters. **Required in production**                              |
| `APP_ORIGIN`      | `http://localhost:5173`           | Comma-separated browser origins allowed to send non-GET requests (CSRF check). **Required in production** |
| `TRUST_PROXY`     | off                               | `true`, or a list of proxy addresses/CIDRs, when behind a reverse proxy (so rate limits see client IPs)   |
| `EMAIL_TRANSPORT` | `console`                         | `console` (logs emails; refused in production) or `smtp`                                                  |
| `SMTP_URL`        | —                                 | e.g. `smtps://user:pass@smtp.example.com:465`. Required with `smtp`                                       |
| `EMAIL_FROM`      | `MathScript <no-reply@localhost>` | Sender of reset and deletion emails                                                                       |
| `WEB_DIST_DIR`    | off                               | Serve the built web app (`apps/web/dist`) from the API, one origin (production)                           |
| `WEB_CONCURRENCY` | `1`                               | API processes (`node:cluster`); production uses 2. See `load/README.md`                                   |

Routes are mounted under `/api` (the web dev proxy forwards `/api`). The health check is served at both `/health` and
`/api/health`.

Every error response (validation failures, `AppError`s thrown from routes, unknown routes, unexpected errors) has the
same shape. `details` is present for validation errors (a list of `{ path, message }`); unexpected errors return
`500 INTERNAL_ERROR` with a generic message and are logged with their stack.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request",
    "details": [],
    "requestId": "…"
  }
}
```

Each request gets an ID (a well-formed incoming `x-request-id` header is reused, otherwise a UUID), which appears as
`reqId` in the logs and is echoed in the `x-request-id` response header.

### Authentication

Sessions are a signed, httpOnly cookie (`ms_session`, `SameSite=Lax`, `Secure` in production). The database stores
only a SHA-256 hash of the token (`sessions` table). Adult sessions last 7 days; student sessions last 1 day and stop
working as soon as the class is archived or the student's enrollment ends. Every non-GET request under `/api` must
come from an allowed `APP_ORIGIN` (checked via `Origin`/`Referer`), otherwise `403 CSRF_ORIGIN_MISMATCH`.

| Route                          | Notes                                                                     |
| ------------------------------ | ------------------------------------------------------------------------- |
| `POST /api/auth/register`      | Teacher or parent sign-up; teachers must accept the current terms version |
| `POST /api/auth/login`         | Email + password (adults); `401 INVALID_CREDENTIALS`                      |
| `POST /api/auth/student-login` | Class code + student code; `401 INVALID_STUDENT_CODES`                    |
| `POST /api/auth/logout`        | `204`; ends the session                                                   |
| `GET /api/auth/me`             | `{ auth: … }`, or `{ auth: null }` when signed out                        |

Rate limits (per IP): 10 requests/min on adult login and register, 60/min on student login (a whole classroom
shares one IP). On top of that, failed attempts are limited to 10 per 5 minutes per class code and 10 per 15 minutes
per email (`429 TOO_MANY_ATTEMPTS`). The failure counters are in memory, so they apply per API instance.

Route guards live in `apps/api/src/auth/permissions.ts` (`requireRole`, `requireStudentAccess`,
`requireClassManager`, …): `401` when signed out, `403` when signed in without access. Admins pass every check, and
admin access to someone else's data is logged.

Admin accounts can't be registered through the API. Create one from the command line (prints a generated password
once):

```sh
pnpm --filter @mathscript/api admin:create --email ops@example.com --name "Ops Admin"
```

### Classes, rosters, and parents

All routes below are under `/api`. `/classes/:classId/...` routes require a teacher of that class (or an admin);
other teachers get `403`.

| Route                                                                                    | Notes                                                                                             |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `GET/POST /classes`, `GET/PATCH /classes/:classId`                                       | The teacher's classes; new classes get a 6-character code                                         |
| `POST /classes/:classId/archive`                                                         | Locks the roster and signs students out; history stays readable                                   |
| `POST /classes/:classId/regenerate-code`                                                 | New class code; every student session for the class ends                                          |
| `GET/POST /classes/:classId/students`, `POST .../students/bulk`                          | Roster; 4-digit codes generated or chosen; bulk paste is all-or-nothing                           |
| `PATCH/DELETE /classes/:classId/students/:studentId`                                     | Edit; remove ends the enrollment (the student and history stay)                                   |
| `POST .../students/:studentId/regenerate-code`                                           | New student code; that student's sessions end                                                     |
| `POST .../students/:studentId/parent-invites`                                            | 8-character, 14-day, single-use invite code                                                       |
| `POST .../students/:studentId/move`                                                      | Move to another of the teacher's classes                                                          |
| `POST .../students/:studentId/transfer-codes`, `POST /classes/:classId/transfers/redeem` | Transfer to another teacher                                                                       |
| `POST /classes/:classId/new-year`                                                        | New class (grade + 1, same students and codes); the old class is archived and its enrollments end |
| `GET /parent/children`, `POST /parent/invites/redeem`                                    | Parent's linked children; redeem an invite                                                        |

Code redemption routes are limited to 10 requests per minute per IP.

## Database migrations & tests

The API uses Prisma 7 (`apps/api/prisma/schema.prisma`, config in `apps/api/prisma.config.ts`, which loads the
repo-root `.env`). The client is generated into `apps/api/src/generated/prisma` (gitignored; regenerated on
`pnpm install` and by `pnpm --filter @mathscript/api db:generate`) and connects through `@prisma/adapter-pg`. Routes
use it as `app.db`.

```sh
pnpm db:migrate                                      # create/apply migrations on DATABASE_URL (prisma migrate dev)
pnpm db:migrate --name add_users                     # name a new migration
pnpm db:reset                                        # drop, re-apply all migrations, and seed (dev DB only)
pnpm db:seed                                         # run apps/api/prisma/seed.ts (idempotent)
pnpm --filter @mathscript/api db:deploy              # apply pending migrations without prompts (CI/prod)
```

Prisma 7's `migrate dev` no longer regenerates the client; run `pnpm --filter @mathscript/api db:generate` after a
schema change.

### Schema conventions

- Tables and columns are snake_case; IDs are UUIDv7; timestamps are `timestamptz`.
- Grade levels are integers: `0` is kindergarten, `1`–`8` are grades 1–8.
- **CHECK constraints** (formats, ranges, consistency rules) can't be written in `schema.prisma`. Create the migration
  with `pnpm --filter @mathscript/api exec prisma migrate dev --create-only --name <name>`, append the
  `ALTER TABLE ... ADD CONSTRAINT ... CHECK (...)` statements to its `migration.sql`, then run `pnpm db:migrate` to
  apply it. List each CHECK in the model's `///` comment so readers of the schema know it exists.
- **Partial unique indexes** (for example "one active enrollment per student code") use Prisma's `partialIndexes`
  preview feature: `@@unique([...], where: raw("ended_at IS NULL"))`.
- Schema tests live in `apps/api/test/schema/`. `expectConstraintViolation(write, 'constraint_name')` asserts that a
  specific constraint rejected a write; row factories are in `apps/api/test/helpers/factories.ts`.

### Dev logins

`pnpm db:seed` (also run by `pnpm db:reset`) syncs the skill catalog and creates these **development-only** accounts. It refuses to run when
`NODE_ENV=production`.

| Who     | Login                                            | Notes                                          |
| ------- | ------------------------------------------------ | ---------------------------------------------- |
| Teacher | `teacher@example.com` / `dev-teacher-pass`       | Teaches "Room 12 Math" (grade 3)               |
| Parent  | `parent@example.com` / `dev-parent-pass`         | Linked to Amara O. and Ben O.                  |
| Student | class code `MATH23` + student code `1001`–`1005` | Amara O., Ben O., Chen W., Diego R., Fatima S. |

API tests (`apps/api/test`) run against `TEST_DATABASE_URL`, never the dev database. Vitest's global setup runs
`prisma migrate deploy` on the test database once per run, every test starts with all tables truncated (`resetDb()`
in `apps/api/test/helpers/db.ts`), and test files run one at a time. Run them with `pnpm test` or
`pnpm --filter @mathscript/api test`.

## Running the web app

The React app (Vite, React Router, TanStack Query, Tailwind CSS v4) lives in `apps/web`. The Vite dev server runs on
port 5173 and proxies `/api` to the API on `http://127.0.0.1:3000`, so start the API too.

```sh
pnpm dev:web                          # Vite dev server on http://localhost:5173
pnpm dev                              # API and web together
pnpm --filter @mathscript/web build   # type-check and build to apps/web/dist
pnpm --filter @mathscript/web preview # serve the production build
```

The home page calls `/api/health` and shows "API OK" when the API is reachable.

| Path                                        | Page                                                                      |
| ------------------------------------------- | ------------------------------------------------------------------------- |
| `/login`                                    | Adult sign-in (teacher, parent, admin)                                    |
| `/register`                                 | Teacher or parent sign-up                                                 |
| `/student/login`                            | Student sign-in (the class code is remembered on the device)              |
| `/teacher`, `/parent`, `/admin`, `/student` | Role home pages; signed-out visitors are sent to the right login page     |
| `/teacher/classes/:classId`                 | Class roster: add/edit/remove, parent invites, moves, transfers, new year |
| `/teacher/classes/:classId/cards`           | Printable login cards                                                     |
| `/teacher/classes/:classId/worksheets/new`  | Assign a worksheet (chosen skills or adaptive, on screen or paper)        |
| `/teacher/worksheets/:worksheetId`          | One student's worksheet: answers, right answers, times                    |
| `/teacher/flags`                            | Flag inbox: students struggling after a lesson                            |
| `/teacher/classes/:classId/dashboard`       | Class dashboard: flags, assignments, inactive students, hardest skills    |
| `/teacher/classes/:classId/progress`        | Progress grid: students × skills, by grade and domain                     |
| `/students/:studentId/report`               | Student report (teacher, parent): skills, weekly chart, printable         |
| `/skills/:skillId/lesson`                   | Preview a skill's lesson                                                  |
| `/parent/add-child`                         | Redeem a parent invite code                                               |
| `/student/worksheets/:worksheetId`          | Worksheet player: one problem at a time, feedback, completion summary     |
| `/print/worksheets/:id`, `/print/batch/:id` | Printable worksheets (add `/key` for the answer key)                      |
| `/results`, `/results/:worksheetId`         | Enter paper results (find a worksheet by its printed code)                |
| `/parent/children/:studentId`               | A child's paper practice: make, print, and enter results                  |
| `/dev/generators`                           | Generator playground (development builds only)                            |
| `/dev/inputs`                               | Every answer input (development builds only)                              |

## Skill catalog

Standards and skills live as YAML in `packages/curriculum/catalog/`; see
[docs/curriculum.md](./docs/curriculum.md) for the format and how to add a skill. `GET /api/skills?grade=N` returns
the Domain → Cluster → Standard → Skill tree and `GET /api/skills/:id` one skill with its prerequisites (both need a
signed-in user). The web app's `/skills` page shows the catalog with the reusable `SkillBrowser` component
(`apps/web/src/skills/`), including its select mode.

## Lessons

Each skill can have a short lesson in `packages/curriculum/lessons/<skill-slug>.md`; see
[docs/lessons.md](./docs/lessons.md) for the format. `pnpm catalog:check` validates them and `catalog:sync` (or the
seed) stores them. `GET /api/skills/:id/lesson` serves the active version with worked examples generated from the
skill's own generator. Students see a lesson when they keep getting a skill wrong, or when they tap Help.

## Problem generators

`packages/generators` turns a seed and a difficulty (1–3) into a problem: prompt parts (text, KaTeX math, visuals
described as data), an answer spec, and an explanation. `checkAnswer(spec, response)` grades typed answers for every
answer type from whole numbers to algebraic expressions. The web app draws problems with `<ProblemView>`
(`apps/web/src/problems/`). Try generators at <http://localhost:5173/dev/generators> while `pnpm dev:web` runs; to
add one, see [docs/writing-a-generator.md](./docs/writing-a-generator.md).

## Mastery engine

The rules in PLAN section 3 live as pure functions in `packages/shared/src/mastery/` (all numbers in
`mastery-config.ts`): `updateSkillState` (score, status, spaced review), `detectStruggle` (lessons and teacher
flags), `getFrontierSkills`, and placement helpers. `apps/api/src/mastery/` connects them to the database:
`recordAttempt` checks an answer and updates everything in one transaction, and `getDueReviews` lists reviews due
today in the class's time zone.

## Worksheets

Builders in `packages/shared/src/worksheets/` pick each worksheet's skills and seeds (chosen skills, adaptive mix, or
placement); `apps/api/src/worksheets/` generates and stores the problems. Routes:

| Route                                                  | Who             | What                                                          |
| ------------------------------------------------------ | --------------- | ------------------------------------------------------------- |
| `POST /api/worksheets`                                 | Teacher         | One worksheet per student in a class (or `studentIds`)        |
| `GET /api/classes/:id/worksheets`                      | Teacher         | Assignments with each student's progress                      |
| `GET /api/worksheets/:id`                              | Teacher, parent | Review with answers and times                                 |
| `POST /api/worksheets/:id/cancel`                      | Teacher         | Cancel one worksheet                                          |
| `POST /api/classes/:id/assignments/:batchId/cancel`    | Teacher         | Cancel an assignment's open worksheets                        |
| `POST /api/classes/:id/students/:studentId/placement`  | Teacher         | Re-run a student's placement                                  |
| `GET /api/me/worksheets`, `GET /api/me/worksheets/:id` | Student         | Assigned worksheets; one worksheet without answers            |
| `POST /api/me/worksheets/:id/items/:itemId/answer`     | Student         | Answer one item (once)                                        |
| `POST /api/me/worksheets/:id/complete`                 | Student         | Finish and get the summary                                    |
| `POST /api/me/practice`                                | Student         | Placement first, then the current or a new adaptive worksheet |
| `GET /api/worksheets/batches/:batchId`                 | Teacher         | Every worksheet in an assignment, for printing                |
| `POST /api/students/:id/worksheets`                    | Parent          | Paper practice for a linked child                             |
| `GET /api/students/:id/worksheets`                     | Parent          | That child's paper practice                                   |
| `GET /api/worksheets/by-code/:code`                    | Teacher, parent | Find a worksheet by its printed code                          |
| `POST /api/worksheets/:id/results`                     | Teacher, parent | ✓/✗ marks for paper problems                                  |

Teacher flags (a student still struggling after the lesson): `GET /api/flags` and `GET /api/classes/:id/flags`
(`?status=open|acknowledged|resolved|unresolved`, default `unresolved`), `POST /api/flags/:id/acknowledge`, and
`POST /api/flags/:id/resolve` with an optional `note`. Each flag includes the student's latest wrong answers.

Reports (T11): `GET /api/students/:id/progress` (`?grade=`; each skill's status, accuracy, attempts and last practice,
by domain, with summary counts; teachers, parents and the student), `GET /api/students/:id/activity` (completed
worksheets, `?cursor=&limit=`, plus `?weeks=` weekly totals in the class time zone), `GET /api/classes/:id/overview`
(`?grade=&domain=`; a students × skills status matrix from one query) and `GET /api/classes/:id/dashboard` (inactive
students, hardest skills, open flag count).

## Accounts, deletion and the admin tool (Phase 12)

- **Password reset:** "Forgot your password?" on the sign-in page emails a link (`/reset-password?token=…`) that works
  once, for 30 minutes, and signs the account out everywhere. `POST /api/auth/password-reset` answers the same whether
  or not the email exists.
- **Deleting data** (`docs/privacy.md`): a linked parent deletes a child's data from the parent home; teachers and
  parents delete their own account from `/account`. Each needs a 6-digit code emailed to the account holder (30
  minutes, 5 tries). A teacher who is the only teacher of a class with students must hand it over or remove them first.
  A parent's account deletion keeps the child's data (the school's record).
- **Admin support tool** (`/admin`): look up an adult by email and start a deletion for them; the code still goes to the
  account holder, who reads it to support. Create admins with `pnpm --filter @mathscript/api admin:create`.
- In development, emails are printed in the API log (`EMAIL_TRANSPORT=console`).

## Production

`Dockerfile` and `docker-compose.prod.yml` run the whole stack (Postgres, migrations, API serving the web app, cleanup
jobs, nightly backups). `docs/operations.md` covers deploy, backups, restore and jobs; `docs/security.md` is the
security checklist. Staging and production are self-hosted (Proxmox VMs, Ansible, images from GHCR, a monitoring VM
with Prometheus, Loki, Grafana and GlitchTip): `docs/deploy.md`.

- `pnpm --filter @mathscript/api build` bundles the API (esbuild) into `apps/api/dist`; `start:prod` runs it.
- `pnpm jobs:cleanup` deletes expired sessions, invites, transfer codes and spent verification codes once.

## End-to-end and load tests

- **Playwright** (`e2e/`): two flows against the production build: teacher → student → teacher → parent, and three wrong
  answers → lesson → more wrong → the teacher sees the flag. `createdb mathscript_e2e` once, then
  `pnpm -r --if-present build && pnpm e2e`. Migrations are applied, nothing is deleted; each run signs up new adults.
  `E2E_DATABASE_URL` and `PLAYWRIGHT_CHROMIUM_PATH` override the defaults.
- **k6** (`load/`): 100 classes × 30 students answering at once; see `load/README.md`.

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs on every pull request and on pushes to `main`. A single job on
`ubuntu-latest` runs `pnpm install --frozen-lockfile`, Prisma client generation (`db:generate` in `apps/api`, if
present), then `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm catalog:check`, `pnpm test`, `pnpm -r --if-present build`,
and the Playwright tests (`pnpm e2e`, on a `mathscript_e2e` database; the report is uploaded when they fail).
Superseded runs on the same ref are cancelled.

CI does not use `docker-compose.yml`. Postgres 16 runs as a GitHub Actions service container on `localhost:5432` with
the same credentials, and because service containers cannot run init scripts, a workflow step creates the
`mathscript_test` database. `DATABASE_URL`, `TEST_DATABASE_URL`, and `NODE_ENV=test` are set as job environment
variables.
