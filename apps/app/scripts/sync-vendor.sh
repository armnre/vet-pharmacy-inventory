#!/usr/bin/env bash
# Refresh vendor/components from the Zite workspace's packages/components (run inside the workspace).
set -euo pipefail
cd "$(dirname "$0")/.."
src=../../packages/components
[ -d "$src" ] || { echo "not inside the Zite workspace ($src missing)" >&2; exit 1; }
grep -rhoE "@project/components/ui/[a-z-]+" src | sort -u | sed 's|@project/components/ui/||' | while read -r f; do
  [ -f "$src/ui/$f.tsx" ] || { echo "missing component: $f" >&2; exit 1; }
  cp "$src/ui/$f.tsx" vendor/components/ui/
done
cp "$src/lib/utils.ts" vendor/components/lib/
echo "vendor/components refreshed"
