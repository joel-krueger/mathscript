#!/bin/sh
# Restores a backup made by backup.sh into the database named by the PG* variables, replacing what
# is there. Stop the api and jobs services first.
#   docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm backup \
#     /scripts/restore.sh /backups/mathscript-20261203T020000Z.dump
set -eu
file=${1:?usage: restore.sh <backup file>}
[ -f "$file" ] || { echo "restore: no such file: $file" >&2; exit 1; }
echo "restore: replacing database ${PGDATABASE:-?} on ${PGHOST:-?} with $file"
pg_restore --clean --if-exists --no-owner --exit-on-error --single-transaction --dbname="$PGDATABASE" "$file"
echo "restore: done"
