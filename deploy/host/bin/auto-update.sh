#!/usr/bin/env bash
# Staging: deploys :main again when CI has published a newer image. Run by
# mathscript-auto-update.timer every few minutes.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
TRACK="${1:-main}"
prefix="$(grep -E '^IMAGE_PREFIX=' .env.prod | cut -d= -f2)"
image="${prefix:?IMAGE_PREFIX missing in .env.prod}-api:$TRACK"

before="$(docker image inspect -f '{{.Id}}' "$image" 2>/dev/null || true)"
docker pull -q "$image" >/dev/null
after="$(docker image inspect -f '{{.Id}}' "$image")"
deployed="$(cat .deployed-tag 2>/dev/null || true)"

if [[ "$before" != "$after" || "$deployed" != "$TRACK" ]]; then
  echo "new $image ($after), deploying"
  exec "$ROOT/bin/deploy.sh" "$TRACK"
fi
