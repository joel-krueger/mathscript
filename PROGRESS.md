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

## Next up: Phase 1 — Database schema
Ready to start: T1.1 (users), T1.4 (standards/skills). Also unblocked: P5 generator framework (T5.1), P4 catalog format (T4.1).

## Plan revision (2026-12-02)
`PLAN.md` reviewed and updated: section 7 now records the product decisions (schools-only, K–8, one attempt, placement in M4, history follows the student, hosting deferred). Fixed the M3/M4 dependency mix-up (T7.3 split into T7.3a/T7.3b) and added T1.10–T1.11, T2.11, T3.10–T3.11, T5.3b, T7.10–T7.11, T12.8–T12.10. **T1.11 (privacy decisions) must be settled before Phase 2.**

## Privacy decisions (2026-12-02)
T1.11 decided and recorded in `docs/privacy.md`: keep all data indefinitely, deletion removes everything after a second-factor check with the parent, one policy for all ages, teacher sign-up terms written with T2.3. Open follow-ups are listed there, including a flagged legal risk in indefinite retention.
