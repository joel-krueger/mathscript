#!/usr/bin/env bash
# Deploys a MathScript version on this VM: pulls the images, runs migrations, restarts the app,
# and waits until it is healthy.
#
#   /opt/mathscript/bin/deploy.sh v1.2.0       # a release (production)
#   /opt/mathscript/bin/deploy.sh main         # the latest main that passed CI (staging)
#   /opt/mathscript/bin/deploy.sh sha-abc1234  # one commit
#
# Rolling back is deploying the previous tag (see deploy.log). Migrations only move forward, so a
# rollback across a migration needs the older code to work with the newer schema (they are written
# that way: add, then remove in a later release).
set -euo pipefail

TAG="${1:?usage: deploy.sh <tag>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

exec 9>"$ROOT/.deploy.lock"
if ! flock -n 9; then
  echo "another deploy is running; the lock is held by:" >&2
  for fd in /proc/[0-9]*/fd/*; do
    [[ "$(readlink "$fd" 2>/dev/null)" == "$ROOT/.deploy.lock" ]] || continue
    pid="${fd#/proc/}"; pid="${pid%%/*}"
    [[ "$pid" == "$$" ]] || ps -o pid=,etime=,args= -p "$pid" >&2 || true
  done
  exit 1
fi

compose() { docker compose -f docker-compose.prod.yml --env-file .env.prod "$@"; }
export TAG

# SKIP_PULL=1: use images already on this machine (e.g. built locally to rehearse a deploy).
if [[ "${SKIP_PULL:-}" != 1 ]]; then
  echo "==> pulling $TAG"
  if ! compose pull --quiet migrate api jobs; then
    echo "!! could not pull :$TAG. Is there an image with that tag? Images are built by the Images" >&2
    echo "   workflow: after CI passes on main (:main, :sha-<short>) and for each pushed tag vX.Y.Z." >&2
    exit 1
  fi
fi

echo "==> migrating and starting"
if ! compose up -d --no-build --remove-orphans --wait --wait-timeout 300; then
  echo "!! deploy of $TAG failed; recent logs:" >&2
  compose logs --tail 50 migrate api >&2 || true
  echo "$(date -u +%FT%TZ) FAILED $TAG" >> deploy.log
  exit 1
fi

setting() { grep -E "^$1=" .env.prod | cut -d= -f2 | tr -d "'"; }
addr="$(setting API_BIND)"
[[ -z "$addr" || "$addr" == 0.0.0.0 ]] && addr=127.0.0.1
port="$(setting API_PORT)"
health="$(curl -fsS --retry 10 --retry-delay 3 --retry-all-errors "http://$addr:${port:-3000}/health")"
echo "==> healthy: $health"
echo "$TAG" > .deployed-tag
echo "$(date -u +%FT%TZ) OK $TAG $health" >> deploy.log
docker image prune -f --filter "until=168h" >/dev/null
