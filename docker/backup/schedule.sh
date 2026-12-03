#!/bin/sh
# Nightly backups: once a day, at or after $BACKUP_HOUR (UTC), if today's backup doesn't exist yet.
# Checking every 10 minutes means a restart or a missed hour still gets a backup that day.
set -u
BACKUP_DIR=${BACKUP_DIR:-/backups}
BACKUP_HOUR=${BACKUP_HOUR:-2}
mkdir -p "$BACKUP_DIR"
echo "backup: nightly at ${BACKUP_HOUR}:00 UTC into $BACKUP_DIR, keeping ${BACKUP_KEEP_DAYS:-14} days"
if [ "${BACKUP_ON_START:-false}" = "true" ]; then /scripts/backup.sh || echo "backup: FAILED"; fi
while true; do
  today=$(date -u +%Y%m%d)
  hour=$(date -u +%H | sed 's/^0//')
  if [ "${hour:-0}" -ge "$BACKUP_HOUR" ] && ! ls "$BACKUP_DIR"/mathscript-"$today"T*.dump >/dev/null 2>&1; then
    /scripts/backup.sh || echo "backup: FAILED"
  fi
  sleep 600
done
