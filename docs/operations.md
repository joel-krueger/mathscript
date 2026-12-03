# Running MathScript in production

How to build, run, back up and restore MathScript with Docker. The setup is host-agnostic: it needs a machine (or
service) that runs Docker containers, a Postgres database, outgoing SMTP, and a TLS-terminating proxy in front. Choosing
the host is still open (PLAN.md section 7, decision 5); staging (T12.6) and monitoring (T12.8) are built on it.

## The pieces

`docker-compose.prod.yml` runs everything on one machine:

| Service   | Image                                     | What it does                                                                                                                                                                          |
| --------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db`      | `postgres:16-alpine`                      | The database, in the `pgdata` volume. Not published on a host port.                                                                                                                   |
| `migrate` | `mathscript-migrate` (`--target migrate`) | Runs `prisma migrate deploy`, then syncs the skill catalog and lessons. Exits; `api` starts only if it succeeded.                                                                     |
| `api`     | `mathscript-api` (`--target api`)         | The API, also serving the built web app (one origin). Port 3000 inside, `API_PORT` on the host. Has a Docker health check on `/health`. Runs `WEB_CONCURRENCY` processes (default 2). |
| `jobs`    | `mathscript-api`                          | Scheduled cleanup every 60 minutes (T12.9): expired sessions, unused expired invites and transfer codes, spent reset/deletion codes.                                                  |
| `backup`  | `postgres:16-alpine`                      | Nightly `pg_dump` at `BACKUP_HOUR` (UTC), keeping `BACKUP_KEEP_DAYS` days, in the `backups` volume or `BACKUP_DIR`.                                                                   |
| `mailpit` | `axllent/mailpit` (profile `local-mail`)  | Local testing only: catches email at http://localhost:8025.                                                                                                                           |

The images are built from the repo's `Dockerfile`. The API image holds only the bundled API (`apps/api/dist`, made by
`pnpm --filter @mathscript/api build`), its production dependencies, the built web app, and the curriculum files. It
runs as the unprivileged `node` user.

## First deploy

1. Copy `.env.prod.example` to `.env.prod` and fill it in. Required: `POSTGRES_PASSWORD`, `SESSION_SECRET`
   (`openssl rand -hex 32`), `APP_ORIGIN` (the public `https://` URL), and `SMTP_URL`. Never commit `.env.prod`.
2. Build and start:

   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
   ```

3. Put a TLS proxy in front of `API_PORT` (Caddy, nginx, or the host's load balancer) and set `TRUST_PROXY` to its
   address range so rate limits see real client IPs. Session cookies are `Secure` in production, so the site must be
   served over HTTPS (browsers make an exception for `http://localhost`).
4. Create the first admin (prints a one-time password):

   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm api node dist/cli/create-admin.js --email ops@example.com --name "Ops Person"
   ```

Behind a TLS-inspecting proxy, the build needs the proxy's CA: pass it as a build secret
(`docker build --secret id=extra_ca,src=ca.pem ...`); it is only used while installing packages.

## Updating

```bash
git pull
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

`migrate` runs again before the new `api` starts. Migrations only add or change; they are written to run while the old
version is still serving.

## Backups

- `backup` writes `mathscript-<UTC time>.dump` (custom format, compressed) once a night and deletes dumps older than
  `BACKUP_KEEP_DAYS` (default 14). A restart or missed hour still gets that day's backup.
- Take one now: `docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm --entrypoint /scripts/backup.sh backup`
- **Copy backups off the machine.** The volume lives on the same disk as the database. Set `BACKUP_DIR` to a host path
  and sync it to object storage (how depends on the host).
- Deleted students stay in backups until those backups age out (docs/privacy.md, "Still open"): with the defaults,
  14 days.

## Restoring

1. Stop the app so nothing writes during the restore:
   `docker compose -f docker-compose.prod.yml --env-file .env.prod stop api jobs`
2. Restore (replaces the whole database, in one transaction):

   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm --entrypoint /scripts/restore.sh backup /backups/mathscript-20261203T020000Z.dump
   ```

3. Start the app again: `docker compose -f docker-compose.prod.yml --env-file .env.prod start api jobs`
4. Check: `/health` is OK, an adult can sign in, and the row counts look right.

### Restore drill log

| Date       | Where                                                 | What was done                                                                                                                                                                          | Result                                          |
| ---------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 2026-12-03 | Local `docker-compose.prod.yml` stack (dev container) | Signed up a teacher, took a backup, deleted every user and worksheet, stopped `api` and `jobs`, restored the dump, started them again. Compared users, skills and sessions; signed in. | Restored in 1 s; counts matched; sign-in worked |

Repeat the drill on staging once it exists, and after any change to the backup setup.

## Scheduled jobs

`jobs` runs `node dist/cli/jobs.js --every 60` and logs one JSON line per run with what it deleted. The same cleanup
runs once with `pnpm jobs:cleanup` (development) or `node dist/cli/jobs.js` (in the image), for a host scheduler
instead of the long-running service. Every job is idempotent.

## Logs

The API logs JSON lines (pino) to stdout: one per request with a request id, method, URL (ids only, no names) and
status. Bodies are not logged. `LOG_LEVEL` sets the level (default `info`). Keep logs per docs/privacy.md; log shipping
and alerting are T12.8.
