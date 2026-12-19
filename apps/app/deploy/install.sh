#!/usr/bin/env bash
# Fresh install on Ubuntu 22.04 / 24.04 (run as root):
#   sudo bash deploy/install.sh --domain inv.example.ir --email admin@example.ir \
#        --repo https://github.com/armnre/vet-pharmacy-inventory.git --admin-phone 09121234567
# Installs Node LTS, PostgreSQL 16, Nginx, certbot, ufw; creates the service user, database,
# /etc/vet-pharmacy/env, the systemd service, the Nginx site, TLS and the daily backup cron.
# Re-running is safe: existing database, secrets and checkout are kept.
set -euo pipefail

DOMAIN=""
EMAIL=""
REPO="https://github.com/armnre/vet-pharmacy-inventory.git"
BRANCH="main"
ADMIN_PHONE=""
ADMIN_NAME="مدیر سیستم"
NODE_MAJOR="${NODE_MAJOR:-22}"
NPM_REGISTRY="${NPM_REGISTRY:-}"
NODE_MIRROR="${NODE_MIRROR:-}"   # e.g. https://npmmirror.com/mirrors/node — install Node from a tarball mirror
SKIP_TLS=0

usage() {
  sed -n '2,8p' "$0"
  echo "Options: --domain D --email E --repo URL --branch B --admin-phone 09.. --admin-name N --npm-registry URL --node-mirror URL --skip-tls"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2 ;;
    --email) EMAIL="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    --branch) BRANCH="$2"; shift 2 ;;
    --admin-phone) ADMIN_PHONE="$2"; shift 2 ;;
    --admin-name) ADMIN_NAME="$2"; shift 2 ;;
    --npm-registry) NPM_REGISTRY="$2"; shift 2 ;;
    --node-mirror) NODE_MIRROR="$2"; shift 2 ;;
    --skip-tls) SKIP_TLS=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown option: $1" >&2; usage; exit 2 ;;
  esac
done

[ "$(id -u)" -eq 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
[ -n "$DOMAIN" ] || { echo "--domain is required" >&2; exit 2; }
# shellcheck source=/dev/null
. /etc/os-release
case "${VERSION_ID:-}" in 22.04|24.04) ;; *) echo "warning: tested targets are Ubuntu 22.04/24.04 (found ${VERSION_ID:-unknown})" >&2 ;; esac

APP_USER=vetpharm
BASE=/opt/vet-pharmacy
SRC=$BASE/src
APP_DIR=$BASE/app
APP_SUBDIR="${APP_SUBDIR:-apps/app}"   # where the app lives inside the repo
ETC=/etc/vet-pharmacy
ENV_FILE=$ETC/env
BACKUP_DIR=/var/backups/vet-pharmacy
DB_NAME=vetpharm
DB_USER=vetpharm

log() { printf '\n==> %s\n' "$*"; }
export DEBIAN_FRONTEND=noninteractive

log "Base packages"
apt-get update -y
apt-get install -y curl ca-certificates gnupg git ufw nginx certbot python3-certbot-nginx openssl rsync postgresql-common
# Brotli module ships in Ubuntu 24.04; on 22.04 it is skipped and gzip is used.
apt-get install -y libnginx-mod-http-brotli-filter libnginx-mod-http-brotli-static 2>/dev/null || echo "brotli module not available; using gzip only"

log "Node.js ${NODE_MAJOR} LTS"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_MAJOR" ]; then
  if [ -n "$NODE_MIRROR" ]; then
    arch=$(dpkg --print-architecture); [ "$arch" = amd64 ] && arch=x64
    ver=$(curl -fsSL "$NODE_MIRROR/index.json" | grep -o "\"version\":\"v${NODE_MAJOR}\.[0-9.]*\"" | head -1 | cut -d'"' -f4)
    curl -fsSL "$NODE_MIRROR/$ver/node-$ver-linux-$arch.tar.xz" | tar -xJ -C /usr/local --strip-components=1
  else
    curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
    apt-get install -y nodejs
  fi
fi
node --version

log "PostgreSQL 16"
if ! dpkg -l postgresql-16 >/dev/null 2>&1; then
  if ! apt-cache policy postgresql-16 | grep -q Candidate: || apt-cache policy postgresql-16 | grep -q 'Candidate: (none)'; then
    /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
  fi
  apt-get install -y postgresql-16 postgresql-client-16
fi
systemctl enable --now postgresql

log "Service user and folders"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$BASE" --shell /usr/sbin/nologin "$APP_USER"
install -d -o "$APP_USER" -g "$APP_USER" -m 750 "$BASE"
install -d -o root -g "$APP_USER" -m 750 "$ETC"
install -d -o postgres -g postgres -m 750 "$BACKUP_DIR"

log "Database"
if [ ! -f "$ENV_FILE" ]; then
  DB_PASS=$(openssl rand -hex 24)
  QR_SECRET=$(openssl rand -hex 32)
  if sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'" | grep -q 1; then
    sudo -u postgres psql -c "ALTER ROLE $DB_USER WITH LOGIN PASSWORD '$DB_PASS'"
  else
    sudo -u postgres psql -c "CREATE ROLE $DB_USER WITH LOGIN PASSWORD '$DB_PASS'"
  fi
  sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" | grep -q 1 ||
    sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"
fi

log "Code"
if [ ! -d "$SRC/.git" ]; then
  sudo -u "$APP_USER" git clone --branch "$BRANCH" "$REPO" "$SRC"
else
  echo "checkout exists at $SRC (use deploy/update.sh to update)"
fi
SRC_APP="$SRC/$APP_SUBDIR"
[ -f "$SRC_APP/deploy/build.sh" ] || { echo "app not found at $SRC_APP (set APP_SUBDIR)" >&2; exit 1; }

log "Environment file $ENV_FILE"
if [ ! -f "$ENV_FILE" ]; then
  sed -e "s|^DATABASE_URL=.*|DATABASE_URL=postgres://$DB_USER:$DB_PASS@127.0.0.1:5432/$DB_NAME|" \
      -e "s|^QR_SECRET=.*|QR_SECRET=$QR_SECRET|" \
      -e "s|^QR_REQUIRE_SIGNED=.*|QR_REQUIRE_SIGNED=true|" \
      -e "s|^ADMIN_PHONE=.*|ADMIN_PHONE=$ADMIN_PHONE|" \
      -e "s|^ADMIN_NAME=.*|ADMIN_NAME=$ADMIN_NAME|" \
      -e "s|^NPM_REGISTRY=.*|NPM_REGISTRY=$NPM_REGISTRY|" \
      "$SRC_APP/deploy/env.production.example" > "$ENV_FILE"
  chown root:"$APP_USER" "$ENV_FILE"
  chmod 640 "$ENV_FILE"
  echo "wrote $ENV_FILE (secrets generated)"
else
  echo "keeping existing $ENV_FILE"
  grep -q "^QR_REQUIRE_SIGNED=" "$ENV_FILE" || echo "QR_REQUIRE_SIGNED=true" >> "$ENV_FILE"
fi

log "Build"
if [ ! -f "$APP_DIR/dist/server/server.js" ]; then
  rm -rf "$BASE/app.new"
  sudo -u "$APP_USER" bash "$SRC_APP/deploy/build.sh" --dest "$BASE/app.new"
  rm -rf "$APP_DIR"
  mv "$BASE/app.new" "$APP_DIR"
else
  echo "build exists at $APP_DIR (use deploy/update.sh to update)"
fi

log "Database migrations and first admin"
sudo -u "$APP_USER" bash -c "set -a; . '$ENV_FILE'; set +a; cd '$APP_DIR' && node scripts/migrate.mjs"
if grep -q '^ADMIN_PHONE=09' "$ENV_FILE"; then
  sudo -u "$APP_USER" bash -c "set -a; . '$ENV_FILE'; set +a; cd '$APP_DIR' && node scripts/seed.mjs"
else
  echo "no ADMIN_PHONE set: create the first admin later (docs/DEPLOY.md, step 6)"
fi

log "systemd service"
install -m 644 "$APP_DIR/deploy/vet-pharmacy.service" /etc/systemd/system/vet-pharmacy.service
systemctl daemon-reload
systemctl enable vet-pharmacy
systemctl restart vet-pharmacy

log "Nginx"
install -m 644 "$APP_DIR/deploy/nginx/vet-pharmacy-common.conf" /etc/nginx/snippets/vet-pharmacy-common.conf
if nginx -V 2>&1 | grep -q brotli || ls /etc/nginx/modules-enabled/*brotli* >/dev/null 2>&1; then
  install -m 644 "$APP_DIR/deploy/nginx/brotli.conf" /etc/nginx/snippets/vet-pharmacy-brotli.conf
fi
if [ ! -f /etc/nginx/sites-available/vet-pharmacy.conf ]; then
  sed "s/__DOMAIN__/$DOMAIN/g" "$APP_DIR/deploy/nginx/vet-pharmacy.conf" > /etc/nginx/sites-available/vet-pharmacy.conf
fi
ln -sf /etc/nginx/sites-available/vet-pharmacy.conf /etc/nginx/sites-enabled/vet-pharmacy.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

log "Firewall"
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

if [ "$SKIP_TLS" -eq 0 ]; then
  log "TLS certificate (Let's Encrypt)"
  if [ -z "$EMAIL" ]; then
    echo "no --email given: skipping certbot. Run later: certbot --nginx -d $DOMAIN --redirect" >&2
  else
    certbot --nginx -d "$DOMAIN" -m "$EMAIL" --agree-tos --non-interactive --redirect ||
      echo "certbot failed (DNS not pointing here yet?). Re-run: certbot --nginx -d $DOMAIN --redirect" >&2
  fi
fi

log "Daily backup (03:15, keeps 14)"
install -m 644 "$APP_DIR/deploy/cron.d/vet-pharmacy-backup" /etc/cron.d/vet-pharmacy-backup
install -m 644 "$APP_DIR/deploy/cron.d/vet-pharmacy-maintenance" /etc/cron.d/vet-pharmacy-maintenance

log "Health check"
for _ in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:3000/api/v1/health; then echo; break; fi
  sleep 1
done
echo
echo "Done. Open https://$DOMAIN — logs: journalctl -u vet-pharmacy -f"
