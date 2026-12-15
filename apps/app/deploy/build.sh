#!/usr/bin/env bash
# Builds a self-contained runtime copy of the app (dependencies + dist/) in DEST.
#   bash deploy/build.sh --dest /opt/vet-pharmacy/app.new
# The app is copied out of the git checkout first: in the repo it sits inside an npm workspace,
# and building it in its own folder keeps `npm ci` on the app's own package-lock.json.
# Honors NPM_REGISTRY (environment or /etc/vet-pharmacy/env) for npm mirrors.
set -euo pipefail

SRC_APP="$(cd "$(dirname "$0")/.." && pwd)"
DEST=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dest) DEST="$2"; shift 2 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done
[ -n "$DEST" ] || { echo "--dest is required" >&2; exit 2; }

if [ -z "${NPM_REGISTRY:-}" ] && [ -r /etc/vet-pharmacy/env ]; then
  NPM_REGISTRY=$(grep -E '^NPM_REGISTRY=' /etc/vet-pharmacy/env | cut -d= -f2- || true)
fi
registry=()
if [ -n "${NPM_REGISTRY:-}" ]; then registry=(--registry "$NPM_REGISTRY"); fi

mkdir -p "$DEST"
rsync -a --delete \
  --exclude node_modules --exclude dist --exclude .zite --exclude .wrangler --exclude .tanstack \
  --exclude '.env' --exclude '.env.local' --exclude playwright-report --exclude test-results \
  "$SRC_APP/" "$DEST/"
cd "$DEST"

# devDependencies are needed to build; --ignore-scripts keeps package install hooks from running.
npm ci --no-audit --no-fund --ignore-scripts "${registry[@]}"
npm run build:node
test -f dist/server/server.js
echo "build ok: $DEST"
