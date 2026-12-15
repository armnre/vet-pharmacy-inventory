#!/usr/bin/env bash
# sitectl contract (optional): first-time data. Creates the first admin only.
# shellcheck disable=SC2012
# Demo accounts are NEVER created in production unless SEED_DEMO=true is set explicitly.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is not set}"
for d in "${1:-}" "$PWD" "$PWD/api" "$(ls -1dt /srv/sites/vetpharm/releases/*/api 2>/dev/null | head -n1 || true)"; do
  [ -n "$d" ] || continue
  if [ -f "$d/scripts/seed.mjs" ] && [ -d "$d/node_modules/pg" ]; then
    cd "$d"
    export SEED_DEMO="${SEED_DEMO:-false}"
    exec node scripts/seed.mjs
  fi
done
echo "seed.sh: no built release found" >&2; exit 1
