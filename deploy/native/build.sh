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
# NODE_ENV=production (set by sitectl) makes npm skip devDependencies, which the build needs; prune removes them after.
npm ci --no-audit --no-fund --ignore-scripts --include=optional --include=dev "${registry[@]}"
# npm sometimes skips the platform-native optional bindings (npm/cli#4828, or a mirror/omit=optional config).
# Install the ones this platform needs, pinned to the locked version, if they are missing.
ensure_native(){ # <parent-package> <binding-package>
  local parent=$1 bin=$2 ver
  [ -d "node_modules/$parent" ] || return 0
  [ -d "node_modules/$bin" ] && return 0
  ver=$(node -p "require('./node_modules/$parent/package.json').version")
  echo "installing missing native binding $bin@$ver"
  npm install --no-save --no-audit --no-fund --ignore-scripts --include=optional --include=dev "${registry[@]}" "$bin@$ver"
}
if [ "$(uname -s)-$(uname -m)" = "Linux-x86_64" ]; then
  ensure_native rolldown @rolldown/binding-linux-x64-gnu
  ensure_native lightningcss lightningcss-linux-x64-gnu
fi
# The copy in $DEST has no .git, so the commit reported by /api/health is derived from the repo here.
BUILD_COMMIT="$(git -C "$REPO" rev-parse --short=12 HEAD 2>/dev/null || true)"
export BUILD_COMMIT
npm run build:node
test -f dist/server/server.js
npm prune --omit=dev --no-audit --no-fund
echo "build ok: $DEST"
