#!/usr/bin/env bash
# Update to the latest code (run as root):
#   sudo bash /opt/vet-pharmacy/app/deploy/update.sh [--ref main|v1.0.0]
# Steps: pre-update backup → git fetch/checkout → npm ci + build in a new folder → migrate →
# swap folders → restart → health check. If anything fails, the previous build folder is put back
# and restarted (instant rollback, no rebuild). Database migrations only ever add, so they are not
# reverted; the pre-update dump is kept and can be restored with deploy/restore.sh if needed.
set -euo pipefail

# Run from a temporary copy: this script lives inside the folder it swaps out.
if [ -z "${VP_UPDATE_COPY:-}" ]; then
  tmp=$(mktemp /tmp/vet-pharmacy-update.XXXXXX.sh)
  cp "$0" "$tmp"
  VP_UPDATE_COPY=1 exec bash "$tmp" "$@"
fi

REF="main"
while [ $# -gt 0 ]; do
  case "$1" in
    --ref) REF="$2"; shift 2 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done
[ "$(id -u)" -eq 0 ] || { echo "run as root (sudo)" >&2; exit 1; }

APP_USER=vetpharm
BASE=/opt/vet-pharmacy
SRC=$BASE/src
APP=$BASE/app
ENV_FILE=/etc/vet-pharmacy/env
APP_SUBDIR="${APP_SUBDIR:-apps/app}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/api/v1/health}"

healthy() {
  for _ in $(seq 1 30); do
    if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  return 1
}
migrate() { sudo -u "$APP_USER" bash -c "set -a; . '$ENV_FILE'; set +a; cd '$1' && node scripts/migrate.mjs"; }

PREV=$(sudo -u "$APP_USER" git -C "$SRC" rev-parse HEAD)
echo "current commit: $PREV"

echo "==> pre-update backup"
bash "$APP/deploy/backup.sh" --tag "pre-update-${PREV:0:8}"

echo "==> fetching $REF"
sudo -u "$APP_USER" git -C "$SRC" fetch --tags --prune origin
if sudo -u "$APP_USER" git -C "$SRC" rev-parse --verify --quiet "origin/$REF" >/dev/null; then
  sudo -u "$APP_USER" git -C "$SRC" checkout --quiet -B "$REF" "origin/$REF"
else
  sudo -u "$APP_USER" git -C "$SRC" checkout --quiet "$REF"
fi
NEW=$(sudo -u "$APP_USER" git -C "$SRC" rev-parse HEAD)
echo "new commit: $NEW"

fail_before_swap() {
  echo "!!! $1 — nothing was switched; the running version is unchanged ($PREV)" >&2
  sudo -u "$APP_USER" git -C "$SRC" checkout --quiet "$PREV"
  rm -rf "$BASE/app.new"
  exit 1
}

echo "==> build"
rm -rf "$BASE/app.new"
sudo -u "$APP_USER" bash "$SRC/$APP_SUBDIR/deploy/build.sh" --dest "$BASE/app.new" || fail_before_swap "build failed"
echo "==> migrate"
migrate "$BASE/app.new" || fail_before_swap "migration failed"

echo "==> switch to new build"
rm -rf "$BASE/app.prev"
mv "$APP" "$BASE/app.prev"
mv "$BASE/app.new" "$APP"
install -m 644 "$APP/deploy/vet-pharmacy.service" /etc/systemd/system/vet-pharmacy.service
install -m 644 "$APP/deploy/nginx/vet-pharmacy-common.conf" /etc/nginx/snippets/vet-pharmacy-common.conf
install -m 644 "$APP/deploy/cron.d/vet-pharmacy-backup" /etc/cron.d/vet-pharmacy-backup
install -m 644 "$APP/deploy/cron.d/vet-pharmacy-maintenance" /etc/cron.d/vet-pharmacy-maintenance
systemctl daemon-reload
nginx -t && systemctl reload nginx
systemctl restart vet-pharmacy

if healthy; then
  echo "update ok: $PREV → $NEW (previous build kept in $BASE/app.prev)"
  exit 0
fi

echo "!!! health check failed — rolling back to $PREV" >&2
rm -rf "$BASE/app.failed"
mv "$APP" "$BASE/app.failed"
mv "$BASE/app.prev" "$APP"
sudo -u "$APP_USER" git -C "$SRC" checkout --quiet "$PREV"
install -m 644 "$APP/deploy/vet-pharmacy.service" /etc/systemd/system/vet-pharmacy.service
systemctl daemon-reload
systemctl restart vet-pharmacy
if healthy; then
  echo "rolled back to $PREV and healthy. Failed build kept in $BASE/app.failed for inspection." >&2
else
  echo "rollback done but health still failing: journalctl -u vet-pharmacy -n 100" >&2
fi
echo "If a migration caused this, restore the pre-update dump: bash $APP/deploy/restore.sh --latest-tag pre-update-${PREV:0:8}" >&2
exit 1
