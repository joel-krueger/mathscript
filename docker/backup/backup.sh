#!/bin/sh
# One Postgres backup (custom format, compressed) into $BACKUP_DIR, then deletes backups older than
# $BACKUP_KEEP_DAYS. Connection settings come from the standard PG* variables.
set -eu
# Dumps hold every account and student: owner-only, however this script is started.
umask 077
BACKUP_DIR=${BACKUP_DIR:-/backups}
BACKUP_KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}
stamp=$(date -u +%Y%m%dT%H%M%SZ)
file="$BACKUP_DIR/mathscript-$stamp.dump"
pg_dump --format=custom --no-owner --file="$file.partial"
mv "$file.partial" "$file"
echo "backup: wrote $file ($(du -h "$file" | cut -f1))"
find "$BACKUP_DIR" -name 'mathscript-*.dump' -mtime +"$BACKUP_KEEP_DAYS" -print -delete | sed 's/^/backup: deleted /'
