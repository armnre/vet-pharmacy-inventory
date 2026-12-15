#!/usr/bin/env bash
# Restore the database from a dump (run as root). The app is stopped during the restore.
#   sudo bash deploy/restore.sh /var/backups/vet-pharmacy/vetpharm-daily-20260101-031500.dump
#   sudo bash deploy/restore.sh --latest                 # newest daily dump
#   sudo bash deploy/restore.sh --latest-tag pre-update-abcd1234
# A safety dump of the current database is taken first.
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/vet-pharmacy}"
DB_NAME="${DB_NAME:-vetpharm}"
DB_USER="${DB_USER:-vetpharm}"
TARGET_DB="${TARGET_DB:-$DB_NAME}"
SERVICE="${SERVICE:-vet-pharmacy}"
FILE=""
YES=0

# shellcheck disable=SC2012 # our own fixed-pattern dump names; ls -t sorts by age
while [ $# -gt 0 ]; do
  case "$1" in
    --latest) FILE=$(ls -1t "$BACKUP_DIR/${DB_NAME}-daily-"*.dump 2>/dev/null | head -1); shift ;;
    --latest-tag) FILE=$(ls -1t "$BACKUP_DIR/${DB_NAME}-$2-"*.dump 2>/dev/null | head -1); shift 2 ;;
    --target-db) TARGET_DB="$2"; shift 2 ;;
    -y|--yes) YES=1; shift ;;
    *) FILE="$1"; shift ;;
  esac
done
if [ -z "$FILE" ] || [ ! -f "$FILE" ]; then
  echo "backup file not found: ${FILE:-<none>}" >&2
  exit 1
fi
sudo -u postgres pg_restore --list "$FILE" >/dev/null

if [ "$YES" -ne 1 ]; then
  read -r -p "Replace database '$TARGET_DB' with $FILE ? type yes: " answer
  [ "$answer" = yes ] || { echo "cancelled"; exit 1; }
fi

live=0
[ "$TARGET_DB" = "$DB_NAME" ] && live=1
if [ "$live" -eq 1 ]; then
  bash "$(dirname "$0")/backup.sh" --tag pre-restore
  systemctl stop "$SERVICE" || true
fi

sudo -u postgres psql -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$TARGET_DB\" WITH (FORCE)"
sudo -u postgres createdb -O "$DB_USER" "$TARGET_DB"
sudo -u postgres pg_restore --no-owner --role="$DB_USER" --dbname="$TARGET_DB" --exit-on-error "$FILE"
echo "restored $FILE into $TARGET_DB"

if [ "$live" -eq 1 ]; then
  systemctl start "$SERVICE"
  echo "service restarted"
fi
