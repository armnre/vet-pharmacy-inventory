#!/usr/bin/env bash
# sitectl contract (optional): runs with the site env (DATABASE_URL ...) before the switch.
# shellcheck disable=SC2012
# Needs the `pg` module, so it runs from a built release: $1, $RELEASE, ./api or the newest release.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is not set}"
here="$(cd "$(dirname "$0")" && pwd)"
cands=("${1:-}" "${RELEASE:-}" "$PWD" "$PWD/api")
newest=$(ls -1dt /srv/sites/vetpharm/releases/*/api 2>/dev/null | head -n1 || true)
cands+=("$newest")
for c in "${cands[@]}"; do
  [ -n "$c" ] || continue
  for d in "$c" "$c/api"; do
    if [ -f "$d/scripts/migrate.mjs" ] && [ -d "$d/node_modules/pg" ]; then
      cd "$d" && exec node scripts/migrate.mjs
    fi
  done
done
echo "migrate.sh: no built release with node_modules/pg found (looked from $here)" >&2
exit 1
