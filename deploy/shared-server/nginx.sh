#!/usr/bin/env bash
# Installs / removes ONLY the vetpharm nginx vhost, with backup, `nginx -t`, reload (never restart)
# and automatic rollback if the config test fails or another site's HTTP status changes.
#   sudo bash nginx.sh install --port <port> [--domain inventory.paramistech.ir] [--cdn-header ar_real_ip]
#                              [--tile-url https://tile.openstreetmap.org/{z}/{x}/{y}.png] [--dry-run]
#   sudo bash nginx.sh uninstall [--dry-run]
set -euo pipefail
ACTION="${1:-}"; shift || true
DOMAIN=inventory.paramistech.ir; PORT=""; CDN_HEADER=ar_real_ip; DRY=0
TILE_URL="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
while [ $# -gt 0 ]; do case "$1" in
  --domain) DOMAIN=$2; shift 2;; --port) PORT=$2; shift 2;; --cdn-header) CDN_HEADER=$2; shift 2;;
  --tile-url) TILE_URL=$2; shift 2;; --dry-run) DRY=1; shift;; *) echo "unknown: $1" >&2; exit 2;; esac; done
HERE="$(cd "$(dirname "$0")" && pwd)"
AVAIL=/etc/nginx/sites-available/vetpharm.conf; ENABLED=/etc/nginx/sites-enabled/vetpharm.conf
CDN_SNIPPET=/etc/nginx/snippets/lasolution-cdn-ips.conf
SSL_DIR=/etc/ssl/paramistech
LOG=/var/log/sites/vetpharm.deploy.log
say(){ printf '\033[1;36m==> %s\033[0m\n' "$*"; [ "$DRY" = 1 ] || echo "$(date -Is) $*" >> "$LOG"; }
run(){ if [ "$DRY" = 1 ]; then echo "  [dry-run] $*"; else "$@"; fi; }
[ "$(id -u)" = 0 ] || [ "$DRY" = 1 ] || { echo "run as root (sudo)" >&2; exit 1; }
[[ "$CDN_HEADER" =~ ^[a-z0-9_]+$ ]] || { echo "bad --cdn-header" >&2; exit 2; }

snapshot(){ # domain -> HTTP code of every other site, via 127.0.0.1
  for f in /etc/nginx/sites-enabled/*; do
    [ "$(basename "$f")" = vetpharm.conf ] && continue
    for n in $(grep -ho 'server_name[^;]*' "$f" 2>/dev/null | sed 's/server_name//' | tr ' ' '\n' | grep '\.' | sort -u); do
      echo "$n $(curl -sk -o /dev/null -m 5 -w '%{http_code}' --resolve "$n:443:127.0.0.1" "https://$n/" || echo ERR)"
    done
  done | sort
}

pick_cert(){
  if openssl x509 -in "$SSL_DIR/origin.crt" -noout -ext subjectAltName 2>/dev/null | grep -Eq "DNS:($DOMAIN|\*\.${DOMAIN#*.})(,|$)"; then
    CRT=$SSL_DIR/origin.crt; KEY=$SSL_DIR/origin.key; CERT_MODE="reuse origin cert"
  elif [ -f "$SSL_DIR/vetpharm.crt" ] && [ -f "$SSL_DIR/vetpharm.key" ]; then
    CRT=$SSL_DIR/vetpharm.crt; KEY=$SSL_DIR/vetpharm.key; CERT_MODE="CDN origin cert for $DOMAIN"
  elif [ -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
    CRT=/etc/letsencrypt/live/$DOMAIN/fullchain.pem; KEY=/etc/letsencrypt/live/$DOMAIN/privkey.pem; CERT_MODE="Let's Encrypt"
  else
    CRT=$SSL_DIR/vetpharm-selfsigned.crt; KEY=$SSL_DIR/vetpharm-selfsigned.key; CERT_MODE="TEMPORARY self-signed (see DEPLOY.md: SSL)"
    if [ ! -f "$CRT" ]; then
      run install -d -m 755 "$SSL_DIR"
      run openssl req -x509 -nodes -newkey rsa:2048 -days 30 -subj "/CN=$DOMAIN" -addext "subjectAltName=DNS:$DOMAIN" -keyout "$KEY" -out "$CRT"
      run chmod 600 "$KEY"
    fi
  fi
  say "certificate: $CERT_MODE ($CRT)"
}

render(){
  local cidrs tile_origin
  [ -r "$CDN_SNIPPET" ] || { echo "missing $CDN_SNIPPET (needed read-only for CDN ranges)" >&2; exit 1; }
  cidrs=$(grep -Eo '^[[:space:]]*[0-9a-fA-F.:]+/[0-9]+[[:space:]]+1;' "$CDN_SNIPPET" | sed 's/^[[:space:]]*/  /')
  [ -n "$cidrs" ] || { echo "no CIDRs parsed from $CDN_SNIPPET" >&2; exit 1; }
  tile_origin=$(echo "$TILE_URL" | sed -E 's#^(https?://[^/]+).*#\1#' | sed 's/{s}/*/')
  sed -e "s#__DOMAIN__#$DOMAIN#g" -e "s#__PORT__#$PORT#g" -e "s#__CRT__#$CRT#g" -e "s#__KEY__#$KEY#g" \
      -e "s#__CDN_HEADER__#$CDN_HEADER#g" -e "s#__TILE_ORIGIN__#$tile_origin#g" "$HERE/vetpharm.conf.tpl" \
    | awk -v c="$cidrs" '{ if ($0 ~ /__CDN_CIDRS__/) print c; else print }'
}

case "$ACTION" in
install)
  [[ "$PORT" =~ ^[0-9]+$ ]] || { echo "--port is required (the port sitectl assigned, see /etc/sites/ports.tsv)" >&2; exit 2; }
  pick_cert
  TMP=$(mktemp); render > "$TMP"
  if [ "$DRY" = 1 ]; then say "would write $AVAIL:"; cat "$TMP"; rm -f "$TMP"; exit 0; fi
  install -d -m 755 /var/log/sites
  BK=/root/nginx-backup-$(date +%Y%m%d-%H%M%S); cp -a /etc/nginx "$BK"; say "backup: $BK"
  BEFORE=$(snapshot)
  install -m 644 "$TMP" "$AVAIL"; rm -f "$TMP"; ln -sfn "$AVAIL" "$ENABLED"
  restore(){ say "ROLLBACK"; rm -rf /etc/nginx; cp -a "$BK" /etc/nginx; nginx -t && systemctl reload nginx; }
  if ! nginx -t; then restore; exit 1; fi
  systemctl reload nginx; sleep 2
  AFTER=$(snapshot)
  if [ "$BEFORE" != "$AFTER" ]; then
    echo "other sites changed status:"; diff <(echo "$BEFORE") <(echo "$AFTER") || true; restore; exit 1
  fi
  say "other sites unchanged:"; echo "$AFTER"
  code=$(curl -sk -o /dev/null -m 10 -w '%{http_code}' --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/v1/health" || echo ERR)
  say "vetpharm health via nginx: $code"
  curl -skI --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/" | grep -iE 'permissions-policy|content-security-policy' || true
  ;;
uninstall)
  if [ "$DRY" = 1 ]; then echo "  [dry-run] rm $ENABLED $AVAIL; nginx -t; reload"; exit 0; fi
  read -r -p "Remove the vetpharm vhost only? type yes: " a; [ "$a" = yes ] || exit 1
  BK=/root/nginx-backup-$(date +%Y%m%d-%H%M%S); cp -a /etc/nginx "$BK"
  rm -f "$ENABLED" "$AVAIL"; nginx -t && systemctl reload nginx; say "vhost removed (backup $BK)"
  ;;
*) sed -n 2,7p "$0"; exit 2;;
esac
