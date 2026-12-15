#!/usr/bin/env bash
# sitectl contract: build.sh <repo> <release>  ->  <release>/api runnable with `npm start`, GET /api/health -> 200.
# The app lives in apps/app of an npm workspace; it is built in its own folder on its own lockfile.
set -euo pipefail
REPO="${1:?usage: build.sh <repo> <release>}"
RELEASE="${2:?usage: build.sh <repo> <release>}"
APP="$REPO/apps/app"
DEST="$RELEASE/api"
[ -f "$APP/package-lock.json" ] || { echo "missing $APP/package-lock.json" >&2; exit 1; }
mkdir -p "$DEST"
rsync -a --delete \
  --exclude node_modules --exclude dist --exclude .zite --exclude .tanstack --exclude .wrangler \
  --exclude '.env' --exclude '.env.*' --exclude playwright-report --exclude test-results --exclude e2e \
  "$APP/" "$DEST/"
cd "$DEST"
registry=()
if [ -n "${NPM_REGISTRY:-}" ]; then registry=(--registry "$NPM_REGISTRY"); fi
npm ci --no-audit --no-fund --ignore-scripts "${registry[@]}"
npm run build:node
test -f dist/server/server.js
npm prune --omit=dev --no-audit --no-fund
echo "build ok: $DEST"
