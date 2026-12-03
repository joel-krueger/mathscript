#!/usr/bin/env bash
# Publishes backup facts for Prometheus (node_exporter's textfile collector), so a missing or
# stale backup raises an alert. Run by mathscript-backup-metrics.timer.
set -euo pipefail
BACKUP_DIR="${1:?usage: backup-metrics.sh <backup dir> <textfile dir>}"
OUT_DIR="${2:?}"
newest="$(find "$BACKUP_DIR" -maxdepth 1 -name 'mathscript-*.dump' -printf '%T@ %s\n' | sort -n | tail -1)"
count="$(find "$BACKUP_DIR" -maxdepth 1 -name 'mathscript-*.dump' | wc -l)"
tmp="$(mktemp "$OUT_DIR/.backup.XXXXXX")"
{
  echo "# HELP mathscript_backup_last_timestamp_seconds When the newest backup was written."
  echo "# TYPE mathscript_backup_last_timestamp_seconds gauge"
  echo "mathscript_backup_last_timestamp_seconds ${newest%% *}"
  echo "# HELP mathscript_backup_last_size_bytes Size of the newest backup."
  echo "# TYPE mathscript_backup_last_size_bytes gauge"
  echo "mathscript_backup_last_size_bytes ${newest##* }"
  echo "# HELP mathscript_backup_count Backups kept on this machine."
  echo "# TYPE mathscript_backup_count gauge"
  echo "mathscript_backup_count $count"
} > "$tmp"
[[ -n "$newest" ]] || sed -i '/_last_/d' "$tmp"
chmod 644 "$tmp"
mv "$tmp" "$OUT_DIR/mathscript_backup.prom"
