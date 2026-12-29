#!/usr/bin/env bash
# Release-based deploy with instant rollback.
#   ./scripts/deploy.sh deploy            build a new release from this checkout, switch `current`, restart, smoke-test (auto-rollback on failure)
#   ./scripts/deploy.sh rollback          point `current` back to the previous release and restart
#   ENV=staging ./scripts/deploy.sh deploy   uses .env.staging and a separate releases dir
set -euo pipefail
ENV_NAME="${ENV:-production}"
ROOT="${DEPLOY_ROOT:-$HOME/jerry-$ENV_NAME}"
RESTART="${RESTART_CMD:-pm2 restart jerry-$ENV_NAME}"
SMOKE_URL="${SMOKE_URL:-http://localhost:${HEALTH_PORT:-8080}}"
mkdir -p "$ROOT/releases" "$ROOT/shared/data"

switch_to() { ln -sfn "$1" "$ROOT/current"; ln -sfn "$ROOT/shared/data" "$1/data" 2>/dev/null || true; eval "$RESTART"; }

case "${1:-}" in
  deploy)
    REL="$ROOT/releases/$(date +%Y%m%d-%H%M%S)"
    mkdir -p "$REL"; rsync -a --exclude node_modules --exclude data --exclude backups --exclude .git ./ "$REL/"
    [ -f ".env.${ENV_NAME}" ] && cp ".env.${ENV_NAME}" "$REL/.env"
    (cd "$REL" && npm ci --omit=dev && npm run lint && npm test)
    PREV="$(readlink -f "$ROOT/current" 2>/dev/null || true)"
    (cd "$ROOT/current" 2>/dev/null && node ops/backup.js) || true   # backup data before switching
    switch_to "$REL"; sleep 5
    if node "$REL/scripts/smoke.js" "$SMOKE_URL"; then echo "✔ deployed $REL"; ls -1dt "$ROOT"/releases/* | tail -n +6 | xargs -r rm -rf
    else echo "✖ smoke failed — rolling back"; [ -n "$PREV" ] && switch_to "$PREV"; exit 1; fi ;;
  rollback)
    PREV="$(ls -1dt "$ROOT"/releases/* | sed -n 2p)"; [ -n "$PREV" ] || { echo "no previous release"; exit 1; }
    switch_to "$PREV"; echo "✔ rolled back to $PREV" ;;
  *) echo "usage: $0 deploy|rollback"; exit 2 ;;
esac
