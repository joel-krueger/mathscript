# Progress

## Phase 0 — Foundations ✅ complete (2026-10-07)

| Task | Description | Status | Notes |
|---|---|---|---|
| T0.1 | Monorepo skeleton | ✅ | pnpm 10 workspaces, Node 22 |
| T0.2 | Lint & format | ✅ | ESLint 9 + typescript-eslint, Prettier. TypeScript pinned `~6.0.3` (typescript-eslint doesn't support TS 7 yet) |
| T0.3 | Local Postgres | ✅ | Postgres 16 in docker-compose; `mathscript` + `mathscript_test` DBs |
| T0.4 | API hello world | ✅ | Fastify 5, Zod env validation (fail fast), `/health` + `/api/health` |
| T0.5 | Web hello world | ✅ | Vite 8, React 19, react-router 7, TanStack Query 5, Tailwind 4; `/api` proxy |
| T0.6 | Test harness | ✅ | Vitest 5 projects; `pnpm test` runs all packages |
| T0.7 | CI | ✅ | GitHub Actions, checked locally with actionlint. **Not yet run on GitHub (no remote)** |
| T0.8 | Prisma + test DB helper | ✅ | Prisma 7.10 + `@prisma/adapter-pg`; test DB migrated in globalSetup, truncated before each test |
| T0.9 | Error handling & logging | ✅ | Standard `{ error: { code, message, details?, requestId } }`; `x-request-id`; web `ApiError`, ErrorBoundary, 404 page |

Final verification: install, lint, format:check, typecheck, build all pass; **33 tests in 10 files pass**; `pnpm dev` end-to-end smoke test OK.

## Phase 1 — Database schema ✅ complete (2026-12-02)

| Task | Description | Status | Notes |
|---|---|---|---|
| T1.1 | Users | ✅ | Role enum; unique email, CHECK that it is stored lowercased. UUIDv7 ids and `timestamptz` everywhere |
| T1.2 | Classes, students, enrollments | ✅ | Class `timezone`; class code CHECK (unambiguous alphabet); partial unique indexes on active enrollments (`ended_at IS NULL`); deleting a class with enrollments is refused |
| T1.3 | Parent links and invites | ✅ | Single-use redemption via conditional update, documented in the schema and tested |
| T1.4 | Standards, skills, prerequisites | ✅ | Skill status `active`/`pending`/`inactive`; active requires a generator key; no self-prerequisites |
| T1.5 | Lessons | ✅ | Versions kept; partial unique index allows one active lesson per skill |
| T1.6 | Student skill state | ✅ | CHECKs keep score in 0–1 and counts consistent; index `(student_id, next_review_at)` |
| T1.7 | Worksheets, items, attempts | ✅ | `batch_id`, `short_code`, `due_at`, `created_by_role`, `counts_for_flags`; one attempt per item (unique) |
| T1.8 | Flags | ✅ | One **unresolved** (open or acknowledged) flag per student and skill: slightly stricter than the plan's "one open", plan updated |
| T1.9 | Dev seed | ✅ | Idempotent; logins in README; refuses `NODE_ENV=production`. `db:reset` itself not run here (Prisma blocks it for AI agents); verified instead by migrating a fresh database and seeding it |
| T1.10 | Transfer codes | ✅ | Same shape as parent invites |
| T1.11 | Privacy decisions | ✅ | See `docs/privacy.md` (open follow-ups listed there) |
| T2.1 | Password hashing | ✅ (early) | argon2id via `@node-rs/argon2`; pulled forward because the seed needs real hashes |

Conventions (CHECK constraints in hand-edited migration SQL, `partialIndexes` preview feature, schema test helpers) are in the README.

## Phase 2 — Authentication ✅ complete (2026-12-02)

| Task | Description | Status | Notes |
|---|---|---|---|
| T2.1 | Password hashing | ✅ | Done early in Phase 1 |
| T2.2 | Session plugin | ✅ | Signed httpOnly cookie; the DB stores only a SHA-256 of the token. 7-day adult / 1-day student sessions. CSRF: Origin/Referer check on non-GET `/api` requests. `SESSION_SECRET`, `APP_ORIGIN` required in production |
| T2.3 | Registration | ✅ | Teachers must accept the current terms version (placeholder wording, stored on the user) |
| T2.4 | Login, logout, me | ✅ | Equal-time failure path (dummy hash). `/me` returns `{ auth: null }` when signed out instead of 401, so the web app can ask without an error |
| T2.5 | Student login | ✅ | Class code + student code; session ends when the class is archived or the enrollment ends |
| T2.6 | Authorization helpers | ✅ | `canAccessStudent`, `canManageClass`, route guards; table-driven tests across every role; admin access logged |
| T2.7 | Rate limiting | ✅ | **Deviation:** students get 60/min per IP (classroom NAT) plus a failure-only limit per class code; adults 10/min per IP plus failures per email. In-memory, single instance only |
| T2.8 | Web auth context | ✅ | `useAuth` over `/api/auth/me`; role-guarded routes redirect to the right login page |
| T2.9 | Adult login/register pages | ✅ | Field-level errors from the API (e.g. email taken) |
| T2.10 | Student login page | ✅ | Large touch targets; class code remembered on the device. Added early: an "I'm done" sign-out on the student home |
| T2.11 | Admin bootstrap | ✅ | `admin:create` CLI with a generated password |

Verification: lint, format, typecheck, build pass; all tests pass; Chromium smoke test against the real API (teacher login/reload/sign-out, register validation, student wrong code then login on iPad size, no horizontal overflow on iPad or phone).

Follow-ups recorded in `PLAN.md`: T3.10 must end old enrollments; T3.11 must delete the class's sessions.

## Phase 3 — Rosters and accounts ✅ complete (2026-12-02)

| Task | Description | Status | Notes |
|---|---|---|---|
| T3.1 | Class CRUD + archive | ✅ | CSPRNG class codes, retried on collision; archiving signs students out but keeps enrollments (teacher keeps read access) |
| T3.2 | Manage students | ✅ | Generated (1000–9999) or chosen codes; removal ends the enrollment only; changing a code ends that student's sessions |
| T3.3 | Bulk add | ✅ | Accepts "First Last", "First L.", "Last, First"; all-or-nothing with per-line errors; max 60 per paste |
| T3.4 | Parent invites | ✅ | Conditional-update redemption; distinct errors for unknown/used/expired; redeeming a child already linked leaves the code unused |
| T3.5 | List endpoints | ✅ | `GET /parent/children`, `GET /classes/:id/students` |
| T3.6 | Teacher class list | ✅ | Create-class form defaults to the browser's time zone |
| T3.7 | Roster page | ✅ | Add one / paste a list, per-student actions, printable login cards |
| T3.8 | Parent invite flow | ✅ | Printable invite slip; parent "Add a child" page |
| T3.9 | Parent home | ✅ | One card per child (class names); progress in P11 |
| T3.10 | Moves | ✅ | Move within a teacher (keeps the code if free); transfer codes end enrollments in the issuing teacher's classes; new year copies co-teachers, bumps student grades (max 8), ends old enrollments. Grade 8 can't start a new year |
| T3.11 | Regenerate codes | ✅ | Class code ends all class sessions; student code ends that student's |

Verification: lint, format, typecheck, build pass; 303 tests pass; Chromium smoke test against the real API (create class, bulk + single add, invite → parent redeems on phone, login cards incl. print view, student login then class-code regeneration signs them out, new year keeps codes; no overflow on phone).

## Phase 4 — Skill catalog ✅ complete (2026-12-03)

| Task | Description | Status | Notes |
|---|---|---|---|
| T4.1 | Catalog format and docs | ✅ | `standards.yaml` nests domain → cluster → standard (grade from the code prefix); one `grade-*.yaml` per grade; `docs/curriculum.md` |
| T4.2 | Loader and validator | ✅ | Reports every problem at once with file and slug; unknown fields, duplicate slugs/sort orders, missing standards/prerequisites, cross-grade issues, cycles (shown as a path). `pnpm catalog:check` runs in CI |
| T4.3 | Sync to database | ✅ | Idempotent (second run writes nothing); removed skills become `inactive`; the whole prerequisite table matches the files; `db:seed` runs it |
| T4.4 | Skill API | ✅ | Tree ordered by each group's first skill (`sortOrder`); inactive skills left out of the tree |
| T4.5 | Skill browser | ✅ | Collapsible tree, grade selector, select mode with tri-state group checkboxes (pending skills not selectable); shown on `/skills` |
| C1 | Kindergarten content | ✅ | 13 standards (CC, OA, NBT), 18 skills; the 5 M3 skills name generators (`count-objects-to-10`, `compare-numbers-to-10`, `add-within-5`, `subtract-within-5`, `add-within-10`), the rest pending |

Notes: generator keys are per skill (no parameters column); the validator will check them against the generator registry once it exists (Phase 5). Standard descriptions are plain-language summaries, not the official text. Content C2–C9 (grades 1–8) remains in the backlog.

## Next up: Phase 5 — Generator framework
Ready to start: T5.1. The five M3 generators must use the keys above.

## Plan revision (2026-12-02)
`PLAN.md` reviewed and updated: section 7 now records the product decisions (schools-only, K–8, one attempt, placement in M4, history follows the student, hosting deferred). Fixed the M3/M4 dependency mix-up (T7.3 split into T7.3a/T7.3b) and added T1.10–T1.11, T2.11, T3.10–T3.11, T5.3b, T7.10–T7.11, T12.8–T12.10. **T1.11 (privacy decisions) must be settled before Phase 2.**

## Privacy decisions (2026-12-02)
T1.11 decided and recorded in `docs/privacy.md`: keep all data indefinitely, deletion removes everything after a second-factor check with the parent, one policy for all ages, teacher sign-up terms written with T2.3. Open follow-ups are listed there, including a flagged legal risk in indefinite retention.
