# Load test (T12.4)

`answer-submit.js` is a [k6](https://k6.io) script: 100 classes × 30 students open an interactive worksheet of 20
problems at once (spread over 20 seconds) and answer them one at a time, 5–15 seconds apart, about four in five right.
It then completes each worksheet. It passes when the p95 of answer submits is under 150 ms and under 1% of requests
fail.

## Running it

It needs a database of its own: the seed adds 100 teachers, classes, 3,000 students and their worksheets.

```bash
createdb mathscript_load
DATABASE_URL=postgresql://mathscript:mathscript@localhost:5432/mathscript_load pnpm --filter @mathscript/api exec prisma migrate deploy
DATABASE_URL=postgresql://mathscript:mathscript@localhost:5432/mathscript_load pnpm catalog:sync
```

Seed (again before every run: a run answers every worksheet). `LOAD_SESSION_SECRET` must be the server's
`SESSION_SECRET`, because the seed signs the students' session cookies. It writes `load/.data/students.json`
(gitignored). `CLASSES`, `STUDENTS` and `ITEMS` change the size.

```bash
DATABASE_URL=postgresql://mathscript:mathscript@localhost:5432/mathscript_load LOAD_SESSION_SECRET=<secret> pnpm --filter @mathscript/api load:seed
```

Start the built API the way production runs it, then run k6 (installed, or its Docker image):

```bash
pnpm --filter @mathscript/api build
cd apps/api && WEB_CONCURRENCY=2 NODE_ENV=production PORT=3100 DATABASE_URL=postgresql://mathscript:mathscript@localhost:5432/mathscript_load SESSION_SECRET=<secret> APP_ORIGIN=http://localhost:5173 EMAIL_TRANSPORT=smtp SMTP_URL=smtp://localhost:1025 node dist/server.js
```

```bash
docker run --rm --network host -v "$PWD/load:/load" -w /load grafana/k6:1.4.2 run -e BASE_URL=http://localhost:3100 answer-submit.js
```

Options (`-e NAME=value`): `BASE_URL`, `ORIGIN` (must match the server's `APP_ORIGIN`), `VUS` (fewer students), `THINK_MIN` and
`THINK_MAX` (seconds between answers).

## Results

All runs on one 4-core development container that also ran Postgres 16 and k6. 3,000 students, 62,000 answers.

| Date       | API processes | Seconds between answers | Answer p50 | Answer p95 | Requests/s | Failed | Result |
| ---------- | ------------- | ----------------------- | ---------- | ---------- | ---------- | ------ | ------ |
| 2026-12-03 | 2             | 5–15                    | 10 ms      | 45 ms      | 272        | 0%     | Pass   |
| 2026-12-03 | 1             | 5–15                    | 16 ms      | 266 ms     | 266        | 0%     | Fail   |
| 2026-12-03 | 3             | 2–6 (stress)            | 1.37 s     | 2.28 s     | 493        | 0%     | Fail   |

What it took to get there:

- **Fewer queries per answer: 24 → 9.** Prisma's `relationJoins` loads a record and its relations in one query;
  the student session check loads the enrollment with the session; the answer route loads only what it needs in one
  query and hands it to `recordAttemptIn`; the skill state row is created-or-locked and read in one statement; flags
  are read once.
- **More than one process.** The API is CPU-bound in Node (Prisma's query building most of all), at about 3.5 ms of
  CPU per answer, so one process tops out near 300 answers a second. `WEB_CONCURRENCY` starts that many processes
  (`node:cluster`); production defaults to 2.
- **Indexes.** No query on the answer path does a sequential scan (checked with `pg_stat_user_tables`); none were
  added.

The 2–6 second run asks for about 750 answers a second, more than this container can serve alongside Postgres and k6.
At that pace, give the API more cores and raise `WEB_CONCURRENCY`.
