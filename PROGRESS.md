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

## Phase 5 — Generator framework ✅ complete (2026-12-03)

| Task | Description | Status | Notes |
|---|---|---|---|
| T5.1 | Seeded RNG | ✅ | `packages/shared/src/rng.ts`: mulberry32 `createRng`, `deriveSeed` (stays in 0…2^31−1), `randomSeed`; a pinned-sequence test guards against drift |
| T5.2 | Generator interface and registry | ✅ | `defineGenerator`, `problemSchema`; registry rejects duplicate keys; generators listed in `src/generators/index.ts` |
| T5.3 | Answer checking (K–5) | ✅ | `checkAnswer` → `correct` / `incorrect` (optional hint, e.g. simplest form) / `invalid` (unreadable; doesn't count as wrong). Multiple-choice responses are the option text. `formatAnswer` gives the typed form |
| T5.3b | Answer checking (6–8) | ✅ | Mixed numbers, ratios, percents, coordinates, expressions (equivalence by evaluating at fixed sample points), equation solutions, inequalities (either side). ~100 table cases |
| T5.4 | Prompt and visual schemas | ✅ | Zod discriminated unions; visuals are data. Scattered objects carry a `layoutSeed` so the picture is fixed |
| T5.5 | Test kit | ✅ | `checkGenerator`: 500 seeds × 3 difficulties for determinism, schema, JSON round-trip, own answer accepted, ≤10% repeats in 10-problem sets (`generateSet` rerolls repeats), plus per-generator constraints |
| T5.6 | Reference generator | ✅ | `add-within-10`, heavily commented; pinned-seed snapshot |
| T5.7 | Catalog ↔ registry check | ✅ | `loadCatalog` fails when an active skill's generator isn't registered (CI via `catalog:check`) |
| T5.8 | Distractors | ✅ | `makeDistractors` with off-by-one/ten, reversed digits, operation swap, forgot-to-regroup |
| T5.9 | Word templates | ✅ | Varied names, nouns with real plurals, `fill()` that throws on a missing variable |
| T5.10 | `<ProblemView>` | ✅ | Text, KaTeX (`throwOnError: false`, `trust: false`), visuals; placeholder for unknown kinds |
| T5.11a–c | Visuals | ✅ | Countable objects (line, rows of 5, scattered, crossed out), number line, ten-frame, base-ten blocks; SVG with dark outlines for print and aria-labels |
| T5.11d–l | Visuals | ⏳ backlog | Built with the generators that need them |
| T5.12 | Dev playground | ✅ | `/dev/generators`: generator, seed, difficulty, next/random seed, answer, explanation, try-an-answer, JSON. Lazy and only in dev builds (not in the production bundle) |
| M3 gens | Kindergarten generators | ✅ | `count-objects-to-10`, `compare-numbers-to-10`, `add-within-5`, `subtract-within-5`, `add-within-10`; all pass the kit |

Notes: generator backlog G1–G34 (other than the five M3 generators) and visuals d–l remain in the backlog. See `docs/writing-a-generator.md`.

## Phase 6 — Mastery engine ✅ complete (2026-12-03)

| Task | Description | Status | Notes |
|---|---|---|---|
| T6.1 | Mastery config | ✅ | `packages/shared/src/mastery/mastery-config.ts`, every threshold documented |
| T6.2 | `updateSkillState` | ✅ | Pure; table-driven tests for every transition, the first answer, and exactly-at-threshold |
| T6.3 | Spaced review | ✅ | Only review items move the schedule: correct doubles (max 60 days); a wrong review restarts at 2 days, and a second wrong review in a row means `needs_review` (`review_misses` column). 3-month fake-clock simulation |
| T6.4 | Struggle detection | ✅ | Lesson once per run of 3 wrong; flag after the lesson (3 wrong of the next 5, or <50% of the last 10 over 2+ days in the class's time zone); never while a flag is unresolved or from answers before the last flag; parent-graded paper ignored |
| T6.5 | `recordAttempt` | ✅ | `apps/api/src/mastery/`: check → insert attempt → lock and update state → struggle → flag, in one transaction. Unreadable answers aren't stored; a second answer to an item is a 409; concurrent answers are serialized per skill |
| T6.6 | Frontier | ✅ | Pending/inactive prerequisites count as satisfied when their own prerequisites are; `needs_review` stays on the frontier but satisfies later skills; next grade up when all is mastered |
| T6.7 | Due reviews | ✅ | Due by the end of today in the class's time zone, most overdue first |
| T6.8 | Placement | ✅ | Pure parts (`pickPlacementSkills`, `inferPlacementMastery`) plus, with Phase 7: the placement worksheet (up to 20 items, 3 per skill when few, difficulty 2), mastery written on completion (score 0.85, review in 2 days; already-mastered skills untouched), and a teacher re-run. Placement answers never trigger lessons or flags |

Notes:
- Review rule changed (decided 2026-12-03): with the 0.3 score weight, one wrong review took almost any score below 0.70, so a single slip sent a mastered skill back. Now it takes two wrong reviews in a row; warm-ups never change a mastered skill's status. PLAN section 3 is updated.
- Lessons are shown only for interactive answers; paper answers entered by a teacher count toward flags but don't record `lesson_viewed_at`.

## Phase 7 — Worksheet engine ✅ complete (2026-12-03)

| Task | Description | Status | Notes |
|---|---|---|---|
| T7.1 | Skill-mode builder | ✅ | `packages/shared/src/worksheets/builders.ts`: even split across skills, shuffled, `deriveSeed(seed, i)` per item |
| T7.2 | Adaptive builder | ✅ | 70/20/10 mix (frontier max 3 skills, due reviews marked `is_review`, warm-ups from skills mastered in the last 30 days); short buckets fall back to the frontier, then reviews, then warm-ups; extras spread evenly |
| T7.3a | Create skill worksheets | ✅ | `POST /api/worksheets`: one worksheet per current student, own seed each, shared `batch_id`, unique 8-character `short_code`, problems snapshotted |
| T7.3b | Adaptive + practice | ✅ | `source: 'adaptive'` for teachers; `POST /api/me/practice`: placement first, then resume, then a new adaptive worksheet (409 `NOTHING_TO_PRACTICE`) |
| T7.4 | Student view | ✅ | `GET /api/me/worksheets/:id`: no answers or explanations (test checks for any `answer` key); multiple-choice options included |
| T7.5 | Submit answer | ✅ | Calls `recordAttempt`; 409 for paper, completed, or already answered; returns how many items remain |
| T7.6 | Complete + summary | ✅ | Every item must be answered; score, per-skill results, newly mastered skills; idempotent |
| T7.7 | Assignment lists | ✅ | `GET /api/me/worksheets` (teacher-assigned, open) and `GET /api/classes/:id/worksheets` (per batch, per student) |
| T7.8 | Adaptive difficulty | ✅ | `difficulty: 'auto'` uses each skill's mastery score |
| T7.9 | Create worksheet page | ✅ | `/teacher/classes/:classId/worksheets/new`: whole class or some students, on screen or paper, chosen skills (SkillBrowser) or adaptive, count, difficulty, due date |
| T7.10 | Cancel | ✅ | One worksheet or a whole assignment; completed worksheets are kept |
| T7.11 | Worksheet review | ✅ | `/teacher/worksheets/:id`: each problem, the student's answer, the right answer, time |

Notes:
- Student home lists assigned worksheets; answering them on screen is Phase 8.
- Due dates are the end of the chosen day in the teacher's browser time zone.
- Small skills (e.g. add within 5) can repeat a problem within one worksheet; `generateSet` only rerolls exact repeats within a set, and per-student items are generated one by one.

## Phase 8 — Interactive student UI ✅ complete (2026-12-03)

| Task | Description | Status | Notes |
|---|---|---|---|
| T8.1 | Student home | ✅ | First name, a big Practice button (placement first, then resume, then new adaptive), big cards for assigned worksheets, "I’m done" sign-out |
| T8.2 | Answer inputs | ✅ | `apps/web/src/answers/AnswerInput.tsx`: on-screen number pad (integers, decimals, percents), fraction and mixed-number boxes sharing the pad, multiple-choice and `<` `=` `>` buttons, a text box with a format hint for the other types. Keyboard and touch; the tablet keyboard stays hidden. Demo at `/dev/inputs` (dev builds only) |
| T8.3 | Worksheet player | ✅ | `/student/worksheets/:id`: one problem at a time, progress bar, Check → "Great job!" or "Not quite" with the right answer and explanation, Next. Unreadable answers get a hint and no attempt. Resumes at the first unanswered problem after a reload. Paper worksheets aren't answered on screen |
| T8.4 | Completion screen | ✅ | Celebration, score, per-skill results, newly mastered skills, "Keep practicing" |
| T8.5 | Accessibility pass | ✅ | Touch targets ≥ 56px, read-aloud button (Web Speech API; reads text, picture labels, and math as words), no timer shown. axe-core (WCAG 2.1 AA + best practices): 0 violations on home, problem, feedback, completion, phone practice, and the inputs demo. The site header is now the page's `<h1>` |

Notes:
- End-to-end check: a student answered a 10-problem worksheet on an iPad viewport, including a reload mid-way and a wrong answer.
- Lighthouse wasn't run; the axe rules are the ones Lighthouse's accessibility score is built on.
- `showLesson` from the answer API isn't used yet; lessons arrive in Phase 10.

## Phase 9 — Paper worksheets ✅ complete (2026-12-03; T9.5 optional, not built)

| Task | Description | Status | Notes |
|---|---|---|---|
| T9.1 | Printable worksheet | ✅ | `/print/worksheets/:id` and `/print/batch/:batchId` (every student in an assignment, one per page). Name and date lines, two-column numbered grid with answer lines, the short code in the header and footer. Letter and A4 both print cleanly (checked as PDFs; 12 Kindergarten problems with pictures take 1–2 pages) |
| T9.2 | Answer key | ✅ | `/key` on both routes fills in the answers. The data comes from the adult-only review API; students get 403 |
| T9.3 | Parent paper practice | ✅ | `POST/GET /api/students/:id/worksheets` (parents of linked children). Adaptive or chosen skills; opens straight to printing. Parent worksheets have no class or batch, so they stay out of the teacher's lists and the child's screen |
| T9.4 | Paper results | ✅ | `/results` (find by code) and `/results/:id`: ✓/✗ per problem, "Mark the rest right", partial saves. Each mark goes through `recordAttempt` with `source = paper` and the adult's id; the worksheet completes when every problem is marked. Parents enter results only for worksheets a parent made; those never raise flags (tested with 20 wrong answers) |
| T9.5 | Server-side PDF | ⏳ optional | Not built; browsers' "Save as PDF" covers it for now |

Notes:
- The student's list (`GET /api/me/worksheets`) now shows only teacher-assigned work.
- The site background prints white.

## Phase 10 — Lessons and intervention ✅ complete (2026-12-03)

| Task | Description | Status | Notes |
|---|---|---|---|
| T10.1 | Lesson format | ✅ | One Markdown file per skill in `packages/curriculum/lessons/` with front matter (skill, title, version, exampleSeed) and a small body syntax: headings, paragraphs, lists, `**bold**`, `$math$`, ```` ```visual ```` blocks (the generators' own visual JSON) and `::example N`. Documented in `docs/lessons.md`; `catalog:check` validates them. Lessons for the five active Kindergarten skills. `catalog:sync` stores versions (new version → active, older kept and switched off); new `lessons.title` column |
| T10.2 | Lesson API and viewer | ✅ | `GET /api/skills/:id/lesson` (anyone signed in). Worked examples come from the skill's generator with `deriveSeed(exampleSeed, n)`, so they match the practice problems and are the same every time. `<LessonView>` reveals each example step by step, then the answer. Adults preview lessons from the skill catalog (`/skills/:id/lesson`) |
| T10.3 | Lesson in the player | ✅ | When an answer comes back with `showLesson`, Next becomes "Let's review!" and opens the lesson in a dialog (focus kept inside, Escape closes, read-aloud); closing goes on to the next problem. A Help button opens the lesson at any time. Checked in the browser: the 3rd wrong answer in a row opens it |
| T10.4 | Teacher flags API | ✅ | `GET /api/flags` (all of a teacher's classes) and `GET /api/classes/:id/flags`, `?status=open/acknowledged/resolved/unresolved` (default unresolved). `POST /api/flags/:id/acknowledge` (idempotent) and `/resolve` with an optional note; 409 once resolved. Each flag has the student's last 5 wrong answers on the skill with the right answers. Only teachers of a class the student is in now (and admins) |
| T10.5 | Flag inbox | ✅ | `/teacher/flags`: needs attention / resolved, wrong answers next to the right ones, "Assign easier practice" (10 interactive problems at difficulty 1, then the flag is marked seen), "Mark as seen", resolve with a note. A badge in the header counts new flags |

Notes:
- Student items now carry `skillId`, and the skill tree has `hasLesson`.
- The class flag list (`/api/classes/:id/flags`) isn't shown in the web app yet; the inbox uses the teacher-wide list.

## Phase 11 — Reports and dashboards ✅ complete (2026-12-03)

| Task | Description | Status | Notes |
|------|-------------|--------|-------|
| T11.1 | Student progress API | ✅ | `GET /api/students/:id/progress` for teachers, parents and the student. By default: the skills of the student's grade plus every skill they've practiced; `?grade=` lists that grade's skills. An unresolved flag shows a skill as `flagged`. Summary counts cover the listed skills |
| T11.2 | Activity history API | ✅ | `GET /api/students/:id/activity`: completed worksheets newest first (cursor paging) with `assignedBy` (teacher, parent = "home practice", or self), plus weekly problems/correct for the last `weeks` (default 12) in the time zone of the student's current class (UTC otherwise) |
| T11.3 | Class overview API | ✅ | `GET /api/classes/:id/overview?grade=&domain=`: students × active skills, statuses from one SQL query. 30 × 100 in under 200 ms in the test (about 20 ms on seeded data) |
| T11.4 | Student report page | ✅ | `/students/:id/report`: summary tiles, a weekly stacked bar chart (right/missed, tooltip, "Show as table"), skills by domain, finished worksheets with "Show more". Linked from the roster and the parent home |
| T11.5 | Skill map | ✅ | The skill browser on the report, each skill with a status badge (icon + label, never colour alone) and a legend; opens on the grade the student has practiced |
| T11.6 | Class heatmap | ✅ | `/teacher/classes/:id/progress`: grade and domain filters, sticky student column and skill headers, cells link to the report at that skill (highlighted). Active skills only |
| T11.7 | Teacher dashboard | ✅ | `/teacher/classes/:id/dashboard`: flags, worksheets due or in progress, students with no practice in 7 days (class time zone), hardest skills (last 30 days, ≥2 students, ≥5 answers). New `GET /api/classes/:id/dashboard` |
| T11.8 | Parent dashboard | ✅ | Each child's card: this week's problems and accuracy, recently mastered (14 days), skills to work on, and Progress report / Print practice links |
| T11.9 | Printable report | ✅ | "Print report" with print CSS; the seeded report prints on one page on Letter and A4 |

Notes:
- Status colours follow the dataviz palette and always come with an icon and a label; the chart's orange is below 3:1 contrast, so the table view is there for it.
- The heatmap defaults to the class grade; in the seed that's Grade 3, which has no active skills yet, so it shows an empty state until the teacher picks Kindergarten.

## Phase 12 — Hardening and deploy 🟡 built; staging and monitoring wait for the VMs (2026-12-03)

| Task | Description | Status | Notes |
|------|-------------|--------|-------|
| T12.1 | Playwright e2e | ✅ | `e2e/`: the full teacher → student → teacher → parent flow and the struggle → lesson → flag flow, against the built app; a CI step runs them |
| T12.2 | Security pass | ✅ | `@fastify/helmet` (CSP, HSTS, nosniff, no-referrer); a route × role test covering all 63 routes × 7 roles; CSRF, answer-leak, header and student-PII tests; `docs/security.md` |
| T12.3 | Password reset | ✅ | Pluggable email (console, memory for tests, SMTP via nodemailer); single-use 30-minute links, hashed; reset signs out everywhere |
| T12.4 | Load test | ✅ | k6, 100 × 30 students: p95 45 ms with 2 API processes. Queries per answer 24 → 9 (`relationJoins`, one-statement state lock, leaner answer route); `WEB_CONCURRENCY` (node:cluster). No indexes were missing. `load/README.md` |
| T12.5 | Docker images | ✅ | Multi-stage `Dockerfile` (`api`, `migrate` targets), bundled API, web app served by the API; `docker-compose.prod.yml` runs db, migrate, api, jobs, backup |
| T12.6 | Staging + backups | 🟡 | Self-hosted (`docs/deploy.md`): Proxmox VM script, Ansible roles (hardening, firewall, Docker, app, monitoring), GHCR images from CI, `deploy.sh` with health-checked deploys, staging auto-follows `main`, offsite rsync, weekly automated restore drill. Rehearsed in one container. **Done when it runs on the real VMs** |
| T12.8 | Monitoring | 🟡 | GlitchTip error tracking (API 5xx + browser errors via `/api/client-errors`, scrubbed), Prometheus + blackbox uptime/TLS, Loki logs (30 days) with 5xx-rate and p95 alerts, backup/disk/Postgres alerts, Grafana dashboard, email + optional chat alerts. Rehearsal: a deliberate error reached GlitchTip and fired an emailed alert. **Repeat on staging** |
| T12.9 | Scheduled jobs | ✅ | `jobs` service runs cleanup every 60 min (expired sessions, invites, transfer codes, spent verification codes); integration tested |
| T12.10 | Data deletion | ✅ | Parent deletes a child's data, adults delete their own account, admin support tool; 6-digit emailed code; `deletion_log` with hashed ids |

Notes:
- A teacher can't delete their account while they are the only teacher of a class with students. Deleting a parent account keeps the child's data.
- Rate limits are counted per API process, so with 2 processes a client gets up to twice the limit (`docs/security.md`).
- Email addresses still aren't verified at sign-up; reset and deletion prove control of the address when used.

## Next up: create the VMs and run `deploy/ansible/site.yml` (docs/deploy.md), then the T12.8 check on staging

## Self-hosted deploy (2026-12-03)
Hosting decided: self-hosted on Proxmox (PLAN section 7, decision 5). Built `deploy/` (Ansible, host scripts, monitoring stack, proxy examples, VM script), `.github/workflows/images.yml`, app error reporting and `/health` version. A full rehearsal in one container found and fixed: an empty `SENTRY_DSN` stopping the API, the deploy health check ignoring `API_BIND`, browser errors reaching the tracker as "Non-error thrown", and `docker exec` backups being world-readable.

## Plan revision (2026-12-02)
`PLAN.md` reviewed and updated: section 7 now records the product decisions (schools-only, K–8, one attempt, placement in M4, history follows the student, hosting deferred). Fixed the M3/M4 dependency mix-up (T7.3 split into T7.3a/T7.3b) and added T1.10–T1.11, T2.11, T3.10–T3.11, T5.3b, T7.10–T7.11, T12.8–T12.10. **T1.11 (privacy decisions) must be settled before Phase 2.**

## Privacy decisions (2026-12-02)
T1.11 decided and recorded in `docs/privacy.md`: keep all data indefinitely, deletion removes everything after a second-factor check with the parent, one policy for all ages, teacher sign-up terms written with T2.3. Open follow-ups are listed there, including a flagged legal risk in indefinite retention.
