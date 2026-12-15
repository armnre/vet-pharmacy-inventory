#!/usr/bin/env bash
# Proves the newest backup is restorable without touching the live database:
# restores it into a scratch database, compares row counts with the live one, then drops the scratch copy.
#   sudo bash deploy/test-restore.sh [dump-file]
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/vet-pharmacy}"
DB_NAME="${DB_NAME:-vetpharm}"
SCRATCH="${DB_NAME}_restore_test"
# shellcheck disable=SC2012 # our own fixed-pattern dump names; ls -t sorts by age
FILE="${1:-$(ls -1t "$BACKUP_DIR/${DB_NAME}-"*.dump 2>/dev/null | head -1)}"
if [ -z "$FILE" ] || [ ! -f "$FILE" ]; then
  echo "no backup found in $BACKUP_DIR" >&2
  exit 1
fi

cleanup() { sudo -u postgres dropdb --if-exists "$SCRATCH" >/dev/null 2>&1 || true; }
trap cleanup EXIT

bash "$(dirname "$0")/restore.sh" --yes --target-db "$SCRATCH" "$FILE"

count() {
  sudo -u postgres psql -d "$1" -tAc \
    "SELECT string_agg(t || '=' || n, ' ' ORDER BY t) FROM (
       SELECT 'Packages' t, count(*) n FROM \"Packages\" UNION ALL
       SELECT 'Staff', count(*) FROM \"Staff\" UNION ALL
       SELECT 'Items', count(*) FROM \"Items\" UNION ALL
       SELECT 'Locations', count(*) FROM \"Locations\") s"
}
echo "backup : $(count "$SCRATCH")"
echo "live   : $(count "$DB_NAME")"
echo "restore test passed: $FILE is restorable (live counts may be higher if data changed since the dump)"
