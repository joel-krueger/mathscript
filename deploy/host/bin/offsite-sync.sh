#!/usr/bin/env bash
# Copies the backups off this VM (rsync over SSH), mirroring local retention. Run by
# mathscript-offsite.timer after the nightly backup.
#   offsite-sync.sh /srv/mathscript/backups backup@nas.lan:/volume1/mathscript/staging /var/lib/node_exporter/textfile
set -euo pipefail
SRC="${1:?usage: offsite-sync.sh <backup dir> <rsync target> <textfile dir>}"
TARGET="${2:?}"
OUT_DIR="${3:?}"
rsync -a --delete --include='mathscript-*.dump' --exclude='*' \
  -e "ssh -i /etc/mathscript/offsite_key -o StrictHostKeyChecking=accept-new -o BatchMode=yes" \
  "$SRC/" "$TARGET/"
tmp="$(mktemp "$OUT_DIR/.offsite.XXXXXX")"
printf '# HELP mathscript_offsite_sync_last_success_timestamp_seconds Last successful off-site copy.\n# TYPE mathscript_offsite_sync_last_success_timestamp_seconds gauge\nmathscript_offsite_sync_last_success_timestamp_seconds %s\n' "$(date +%s)" > "$tmp"
chmod 644 "$tmp"
mv "$tmp" "$OUT_DIR/mathscript_offsite.prom"
