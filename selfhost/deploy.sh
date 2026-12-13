#!/usr/bin/env bash
# =============================================================================
#  Vet Pharmacy Inventory (انبار دارویی دامپزشکی) — self-hosted installer
#  Ubuntu 22.04+ · nginx · PostgreSQL · Node.js 20.19+ · systemd
#
#  Safe on a shared server: it only creates things named "vet-anbar"/"vetanbar"
#  (its own Linux user, folder, database, systemd service, nginx site, cron job)
#  and never edits or restarts other sites. nginx is only *reloaded*, and only
#  after `nginx -t` passes; if the test fails, our site is removed again.
#
#  Usage:  sudo bash deploy.sh            (re-running it is safe = update)
# =============================================================================
set -Eeuo pipefail

APP_NAME="vet-anbar"
APP_USER="vetanbar"
BASE_DIR="/opt/${APP_NAME}"
SRC_DIR="${BASE_DIR}/app"
ENV_FILE="${BASE_DIR}/.env"
BACKUP_DIR="/var/backups/${APP_NAME}"
SERVICE="/etc/systemd/system/${APP_NAME}.service"
NGINX_SITE="/etc/nginx/sites-available/${APP_NAME}.conf"
NGINX_LINK="/etc/nginx/sites-enabled/${APP_NAME}.conf"
DEFAULT_REPO="https://github.com/armnre/vet-pharmacy-inventory.git"

c_ok=$'\e[32m'; c_warn=$'\e[33m'; c_err=$'\e[31m'; c_b=$'\e[1m'; c_0=$'\e[0m'
step() { echo; echo "${c_b}==> $*${c_0}"; }
ok()   { echo "${c_ok}✔ $*${c_0}"; }
warn() { echo "${c_warn}! $*${c_0}"; }
die()  { echo "${c_err}✘ $*${c_0}" >&2; exit 1; }
trap 'die "Failed at line $LINENO. Nothing outside ${APP_NAME} was changed."' ERR

ask() { # ask VAR "Question" "default"
  local __v="$1" __q="$2" __d="${3:-}" __a
  if [[ -n "$__d" ]]; then read -r -p "$__q [$__d]: " __a; __a="${__a:-$__d}"; else read -r -p "$__q: " __a; fi
  printf -v "$__v" '%s' "$__a"
}
ask_secret() {
  local __v="$1" __q="$2" __d="${3:-}" __a
  read -r -s -p "$__q${__d:+ [press Enter to keep the default]}: " __a; echo
  printf -v "$__v" '%s' "${__a:-$__d}"
}
port_free() { ! ss -ltnH "( sport = :$1 )" | grep -q .; }

[[ $EUID -eq 0 ]] || die "Run with sudo: sudo bash deploy.sh"

# --------------------------------------------------------------------------- #
step "Checking the server"
command -v nginx >/dev/null || die "nginx is not installed"
command -v psql  >/dev/null || die "PostgreSQL client (psql) is not installed"
command -v git   >/dev/null || apt-get install -y git
command -v node  >/dev/null || die "Node.js is not installed (need 20.19+)"
NODE_V=$(node -p 'process.versions.node')
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>20||(a===20&&b>=19)?0:1)' \
  || die "Node.js ${NODE_V} is too old; need 20.19 or newer"
ok "nginx, PostgreSQL, git and Node ${NODE_V} found"

FIRST_INSTALL=1; [[ -f "$ENV_FILE" ]] && FIRST_INSTALL=0
if [[ $FIRST_INSTALL -eq 0 ]]; then
  set -a; source "$ENV_FILE"; set +a
  ok "Existing installation found — this run will update it and keep its data"
fi

# --------------------------------------------------------------------------- #
step "Settings"
ask DOMAIN "Domain for the app (e.g. anbar.example.ir)" "${APP_DOMAIN:-}"
[[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || die "Invalid domain: $DOMAIN"
if grep -RlsE "server_name[^;]*[[:space:]]${DOMAIN//./\\.}([[:space:]]|;)" /etc/nginx/sites-enabled/ | grep -v "${APP_NAME}.conf" | grep -q .; then
  die "Another nginx site already uses ${DOMAIN}. Pick a different domain."
fi
ask ADD_WWW "Also serve www.${DOMAIN}? (y/n)" "${APP_WWW:-n}"

SUGGEST_PORT="${PORT:-3401}"
if [[ $FIRST_INSTALL -eq 1 ]]; then while ! port_free "$SUGGEST_PORT"; do SUGGEST_PORT=$((SUGGEST_PORT+1)); done; fi
ask APP_PORT "Internal port for the app (127.0.0.1 only)" "$SUGGEST_PORT"
if [[ "$APP_PORT" != "${PORT:-}" ]] && ! port_free "$APP_PORT"; then die "Port ${APP_PORT} is already in use"; fi

ask PG_PORT "PostgreSQL port to use (your main cluster)" "${PG_PORT:-5432}"
ask REPO "Git repository" "${APP_REPO:-$DEFAULT_REPO}"
ask BRANCH "Branch" "${APP_BRANCH:-main}"
ask NPM_REGISTRY "npm registry (Enter for default; set a mirror if npmjs is blocked)" "${NPM_REGISTRY:-https://registry.npmjs.org/}"

RESET_ADMIN="n"
if [[ $FIRST_INSTALL -eq 1 ]]; then
  RESET_ADMIN="y"
else
  ask RESET_ADMIN "Reset the admin username/password? (y/n)" "n"
fi
if [[ "$RESET_ADMIN" == "y" ]]; then
  ask ADMIN_USER "Admin username" "admin"
  ask_secret ADMIN_PASS "Admin password (min 8 chars)" "Moheb@anbar"
  [[ ${#ADMIN_PASS} -ge 8 ]] || die "Password must be at least 8 characters"
fi
ask DO_SSL "Get a free HTTPS certificate with certbot now? (y/n)" "y"
if [[ "$DO_SSL" == "y" ]]; then ask SSL_EMAIL "Email for certificate notices" "${SSL_EMAIL:-}"; fi

# --------------------------------------------------------------------------- #
step "System user and folders"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$BASE_DIR" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$BASE_DIR" "$BACKUP_DIR"
chown "$APP_USER:$APP_USER" "$BASE_DIR"; chown postgres:postgres "$BACKUP_DIR"; chmod 750 "$BACKUP_DIR"
ok "User ${APP_USER}, folder ${BASE_DIR}"

# --------------------------------------------------------------------------- #
step "Database (PostgreSQL on port ${PG_PORT})"
PSQL=(sudo -u postgres psql -p "$PG_PORT" -v ON_ERROR_STOP=1 -qtA)
"${PSQL[@]}" -c "select 1" >/dev/null || die "Cannot connect to PostgreSQL on port ${PG_PORT}"
if [[ -z "${DB_PASSWORD:-}" ]]; then DB_PASSWORD=$(openssl rand -hex 24); fi
if [[ "$("${PSQL[@]}" -c "select 1 from pg_roles where rolname='${APP_USER}'")" != "1" ]]; then
  "${PSQL[@]}" -c "create role ${APP_USER} login password '${DB_PASSWORD}'"
else
  "${PSQL[@]}" -c "alter role ${APP_USER} password '${DB_PASSWORD}'"
fi
if [[ "$("${PSQL[@]}" -c "select 1 from pg_database where datname='${APP_USER}'")" != "1" ]]; then
  "${PSQL[@]}" -c "create database ${APP_USER} owner ${APP_USER} encoding 'UTF8' template template0"
fi
"${PSQL[@]}" -c "revoke all on database ${APP_USER} from public"
ok "Database ${APP_USER} ready (other databases untouched)"

cat > "$ENV_FILE" <<EOF
APP_DOMAIN=${DOMAIN}
APP_WWW=${ADD_WWW}
APP_REPO=${REPO}
APP_BRANCH=${BRANCH}
NPM_REGISTRY=${NPM_REGISTRY}
SSL_EMAIL=${SSL_EMAIL:-}
PG_PORT=${PG_PORT}
DB_PASSWORD=${DB_PASSWORD}
DATABASE_URL=postgres://${APP_USER}:${DB_PASSWORD}@127.0.0.1:${PG_PORT}/${APP_USER}
PORT=${APP_PORT}
HOST=127.0.0.1
NODE_ENV=production
EOF
chown "$APP_USER:$APP_USER" "$ENV_FILE"; chmod 600 "$ENV_FILE"

# --------------------------------------------------------------------------- #
step "Fetching the code"
as_app() { sudo -u "$APP_USER" -H env HOME="$BASE_DIR" npm_config_registry="$NPM_REGISTRY" "$@"; }
if [[ -d "$SRC_DIR/.git" ]]; then
  as_app git -C "$SRC_DIR" fetch --depth 1 origin "$BRANCH"
  as_app git -C "$SRC_DIR" reset --hard "origin/$BRANCH"
else
  as_app git clone --depth 1 --branch "$BRANCH" "$REPO" "$SRC_DIR"
fi
ok "Code at $(as_app git -C "$SRC_DIR" rev-parse --short HEAD)"

step "Installing packages and building (takes a few minutes)"
as_app bash -c "cd '$SRC_DIR' && npm ci --ignore-scripts --no-audit --no-fund --loglevel=error"
as_app bash -c "cd '$SRC_DIR/selfhost' && npm ci --no-audit --no-fund --loglevel=error"
as_app bash -c "cd '$SRC_DIR/selfhost' && npm run build --silent"
[[ -f "$SRC_DIR/apps/app/dist/server/server.js" ]] || die "Build did not produce the server bundle"
ok "Build complete"

step "Database schema"
as_app bash -c "set -a; source '$ENV_FILE'; set +a; cd '$SRC_DIR/selfhost' && node scripts/migrate.mjs"
if [[ "$RESET_ADMIN" == "y" ]]; then
  as_app bash -c "set -a; source '$ENV_FILE'; set +a; cd '$SRC_DIR/selfhost' && ADMIN_USER='$ADMIN_USER' ADMIN_PASS=\"\$0\" node scripts/create-admin.mjs" "$ADMIN_PASS"
fi

# --------------------------------------------------------------------------- #
step "systemd service ${APP_NAME}"
cat > "$SERVICE" <<EOF
[Unit]
Description=Vet Pharmacy Inventory (${DOMAIN})
After=network.target postgresql.service

[Service]
Type=simple
User=${APP_USER}
Group=${APP_USER}
WorkingDirectory=${SRC_DIR}/selfhost
EnvironmentFile=${ENV_FILE}
ExecStart=$(command -v node) server.mjs
Restart=always
RestartSec=3
MemoryMax=1G
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=${BASE_DIR}

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable "${APP_NAME}" >/dev/null 2>&1
systemctl restart "${APP_NAME}"
for i in $(seq 1 20); do curl -fsS -o /dev/null "http://127.0.0.1:${APP_PORT}/login" && break; sleep 1; done
curl -fsS -o /dev/null "http://127.0.0.1:${APP_PORT}/login" || { journalctl -u "${APP_NAME}" -n 40 --no-pager; die "App did not start"; }
ok "App running on 127.0.0.1:${APP_PORT}"

# --------------------------------------------------------------------------- #
step "nginx site ${DOMAIN}"
NAMES="$DOMAIN"; [[ "$ADD_WWW" == "y" ]] && NAMES="$DOMAIN www.$DOMAIN"
CERT="/etc/letsencrypt/live/${DOMAIN}/fullchain.pem"
write_nginx() {
  local tls="$1"
  {
    echo "# Managed by ${APP_NAME}/deploy.sh — safe to regenerate"
    echo "upstream ${APP_USER}_app { server 127.0.0.1:${APP_PORT}; keepalive 16; }"
    if [[ "$tls" == "yes" ]]; then
      cat <<EOF
server {
  listen 80; listen [::]:80;
  server_name ${NAMES};
  location /.well-known/acme-challenge/ { root /var/www/html; }
  location / { return 301 https://${DOMAIN}\$request_uri; }
}
server {
  listen 443 ssl http2; listen [::]:443 ssl http2;
  server_name ${NAMES};
  ssl_certificate ${CERT};
  ssl_certificate_key /etc/letsencrypt/live/${DOMAIN}/privkey.pem;
  include /etc/letsencrypt/options-ssl-nginx.conf;
  ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;
  add_header Strict-Transport-Security "max-age=31536000" always;
EOF
    else
      cat <<EOF
server {
  listen 80; listen [::]:80;
  server_name ${NAMES};
  location /.well-known/acme-challenge/ { root /var/www/html; }
EOF
    fi
    cat <<EOF
  client_max_body_size 10m;
  add_header X-Content-Type-Options nosniff always;
  add_header Referrer-Policy strict-origin-when-cross-origin always;
  gzip on; gzip_types text/css application/javascript application/json image/svg+xml;

  location /assets/ {
    alias ${SRC_DIR}/apps/app/dist/client/assets/;
    expires 365d; add_header Cache-Control "public, immutable"; access_log off;
  }
  location / {
    proxy_pass http://${APP_USER}_app;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_read_timeout 60s;
  }
}
EOF
  } > "$NGINX_SITE"
  ln -sf "$NGINX_SITE" "$NGINX_LINK"
  if ! nginx -t >/dev/null 2>&1; then
    nginx -t || true
    rm -f "$NGINX_LINK"
    die "nginx config test failed — our site was disabled again, other sites unaffected"
  fi
  systemctl reload nginx
}
# nginx (www-data) must be able to read the static assets
chmod o+x "$BASE_DIR" "$SRC_DIR" "$SRC_DIR/apps" "$SRC_DIR/apps/app" 2>/dev/null || true
chmod -R o+rX "$SRC_DIR/apps/app/dist/client"
mkdir -p /var/www/html
if [[ -f "$CERT" ]]; then write_nginx yes; else write_nginx no; fi
ok "nginx site enabled for ${NAMES}"

if [[ "$DO_SSL" == "y" && ! -f "$CERT" ]]; then
  step "HTTPS certificate"
  command -v certbot >/dev/null || die "certbot is not installed"
  SERVER_IP=$(curl -fsS4 --max-time 5 https://api.ipify.org || true)
  DNS_IP=$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}' || true)
  if [[ -n "$SERVER_IP" && "$SERVER_IP" != "$DNS_IP" ]]; then
    warn "${DOMAIN} points to '${DNS_IP:-nothing}', this server is ${SERVER_IP}. Fix the DNS A record, then run: sudo bash deploy.sh"
  else
    DOMS=(-d "$DOMAIN"); [[ "$ADD_WWW" == "y" ]] && DOMS+=(-d "www.$DOMAIN")
    if [[ -n "${SSL_EMAIL:-}" ]]; then MAIL=(-m "$SSL_EMAIL"); else MAIL=(--register-unsafely-without-email); fi
    certbot certonly --webroot -w /var/www/html "${DOMS[@]}" --non-interactive --agree-tos "${MAIL[@]}"
    write_nginx yes
    ok "HTTPS enabled (auto-renewed by certbot's timer)"
  fi
fi

# --------------------------------------------------------------------------- #
step "Daily database backup"
cat > "/etc/cron.d/${APP_NAME}-backup" <<EOF
# Daily dump of the ${APP_USER} database at 03:30, keeps 14 days
30 3 * * * postgres pg_dump -p ${PG_PORT} -Fc ${APP_USER} > ${BACKUP_DIR}/${APP_USER}-\$(date +\%F).dump && find ${BACKUP_DIR} -name '*.dump' -mtime +14 -delete
EOF
chmod 644 "/etc/cron.d/${APP_NAME}-backup"
ok "Backups go to ${BACKUP_DIR}"

# --------------------------------------------------------------------------- #
SCHEME=http; [[ -f "$CERT" ]] && SCHEME=https
echo
echo "${c_ok}${c_b}All done.${c_0}"
echo "  App:        ${SCHEME}://${DOMAIN}"
echo "  Admin:      ${SCHEME}://${DOMAIN}/admin"
echo "  Logs:       journalctl -u ${APP_NAME} -f"
echo "  Restart:    sudo systemctl restart ${APP_NAME}"
echo "  Update:     sudo bash ${SRC_DIR}/selfhost/deploy.sh"
