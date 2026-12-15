#!/usr/bin/env bash
# Database backup with pg_dump (custom format). Keeps the newest $KEEP daily dumps (default 14).
#   sudo bash deploy/backup.sh               # daily backup (cron runs this)
#   sudo bash deploy/backup.sh --tag NAME    # extra named dump (not rotated with the dailies)
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/vet-pharmacy}"
DB_NAME="${DB_NAME:-vetpharm}"
KEEP="${KEEP:-14}"
TAG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --tag) TAG="$2"; shift 2 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

install -d -o postgres -g postgres -m 750 "$BACKUP_DIR"
stamp=$(date +%Y%m%d-%H%M%S)
if [ -n "$TAG" ]; then
  file="$BACKUP_DIR/${DB_NAME}-${TAG}-${stamp}.dump"
else
  file="$BACKUP_DIR/${DB_NAME}-daily-${stamp}.dump"
fi

trap 'rm -f -- "$file.partial"' EXIT
sudo -u postgres pg_dump --format=custom --no-owner --file="$file.partial" "$DB_NAME"
mv "$file.partial" "$file"
# A dump that pg_restore can't list is not a backup.
sudo -u postgres pg_restore --list "$file" >/dev/null
echo "backup written: $file ($(du -h "$file" | cut -f1))"

if [ -z "$TAG" ]; then
  # shellcheck disable=SC2012 # our own fixed-pattern dump names; ls -t sorts by age
  mapfile -t old < <(ls -1t "$BACKUP_DIR/${DB_NAME}-daily-"*.dump 2>/dev/null | tail -n +"$((KEEP + 1))")
  for f in "${old[@]}"; do rm -f -- "$f"; echo "removed old backup: $f"; done
fi
