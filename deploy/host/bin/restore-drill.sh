#!/usr/bin/env bash
# Restore drill: restores the newest backup into a scratch database next to the live one, checks it
# has the tables and rows it should, and drops it. Nothing live is touched. Run weekly by
# mathscript-restore-drill.timer; the result is a metric (alert if it stops succeeding).
#   restore-drill.sh [textfile dir]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
OUT_DIR="${1:-}"
compose() { docker compose -f docker-compose.prod.yml --env-file .env.prod "$@"; }

started=$(date +%s)
compose run --rm -T --no-deps --entrypoint sh backup -c '
  set -eu
  newest=$(ls -1t /backups/mathscript-*.dump | head -1)
  echo "restoring $newest into mathscript_drill"
  dropdb --if-exists mathscript_drill
  createdb mathscript_drill
  trap "dropdb --if-exists mathscript_drill" EXIT
  pg_restore --no-owner --exit-on-error -d mathscript_drill "$newest"
  q() { psql -d "$1" -tAc "$2"; }
  for t in users students skills worksheets attempts _prisma_migrations; do
    live=$(q mathscript "select count(*) from $t")
    drill=$(q mathscript_drill "select count(*) from $t")
    echo "$t: backup $drill, live now $live"
  done
  [ "$(q mathscript_drill "select count(*) from skills")" -gt 0 ] || { echo "no skills in backup" >&2; exit 1; }
  [ "$(q mathscript_drill "select count(*) from _prisma_migrations")" -gt 0 ] || { echo "no migrations in backup" >&2; exit 1; }
'
took=$(( $(date +%s) - started ))
echo "restore drill OK in ${took}s"
echo "$(date -u +%FT%TZ) restore drill OK in ${took}s" >> "$ROOT/restore-drill.log"
if [[ -n "$OUT_DIR" ]]; then
  tmp="$(mktemp "$OUT_DIR/.drill.XXXXXX")"
  printf '# HELP mathscript_restore_drill_last_success_timestamp_seconds Last successful restore drill.\n# TYPE mathscript_restore_drill_last_success_timestamp_seconds gauge\nmathscript_restore_drill_last_success_timestamp_seconds %s\n# HELP mathscript_restore_drill_duration_seconds How long the last drill took.\n# TYPE mathscript_restore_drill_duration_seconds gauge\nmathscript_restore_drill_duration_seconds %s\n' "$(date +%s)" "$took" > "$tmp"
  chmod 644 "$tmp"
  mv "$tmp" "$OUT_DIR/mathscript_restore_drill.prom"
fi
