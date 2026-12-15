#!/usr/bin/env bash
# READ-ONLY report for co-hosting vetpharm on the shared server. Changes nothing.
# shellcheck disable=SC2015  # ok/warn helpers never fail
#   sudo bash deploy/shared-server/preflight.sh [--domain inventory.paramistech.ir] [--port 3401]
set -euo pipefail
DOMAIN=inventory.paramistech.ir; PORT=""
while [ $# -gt 0 ]; do case "$1" in --domain) DOMAIN=$2; shift 2;; --port) PORT=$2; shift 2;; --dry-run) shift;; *) echo "unknown: $1" >&2; exit 2;; esac; done
ok(){ printf '  [ok]   %s\n' "$*"; }; warn(){ printf '  [WARN] %s\n' "$*"; }; h(){ printf '\n=== %s ===\n' "$*"; }

h "system"; uname -r; df -h / | tail -1; free -h | sed -n 2p
h "node"; v=$(node -v 2>/dev/null || echo none); echo "$v"; [[ "$v" == v22* || "$v" == v2[3-9]* ]] && ok "node >= 22" || warn "node < 22"
h "sitectl"; if command -v sitectl >/dev/null; then ok "$(command -v sitectl)"; sitectl status 2>/dev/null | head -20 || true; else warn "sitectl missing"; fi
h "name collisions"
id site-vetpharm >/dev/null 2>&1 && warn "user site-vetpharm exists" || ok "no user site-vetpharm"
[ -e /srv/sites/vetpharm ] && warn "/srv/sites/vetpharm exists" || ok "no /srv/sites/vetpharm"
[ -e /etc/nginx/sites-available/vetpharm.conf ] && warn "vhost vetpharm.conf exists" || ok "no vetpharm vhost"
grep -rl "server_name[^;]*$DOMAIN" /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | sed 's/^/  [WARN] domain already served by: /' || ok "domain not served yet"
grep -q "vetpharm" /etc/sites/ports.tsv 2>/dev/null && warn "ports.tsv has vetpharm: $(grep vetpharm /etc/sites/ports.tsv)" || ok "ports.tsv has no vetpharm"
h "ports"; [ -f /etc/sites/ports.tsv ] && cat /etc/sites/ports.tsv
if [ -n "$PORT" ]; then ss -ltn "sport = :$PORT" | grep -q LISTEN && warn "port $PORT busy" || ok "port $PORT free"; fi
h "postgres"; pg_lsclusters 2>/dev/null || true
h "nginx"; nginx -v 2>&1; nginx -t 2>&1 | tail -2
nginx -V 2>&1 | grep -o 'http_realip_module' >/dev/null && ok "realip module" || warn "no realip module"
h "how lasolution resolves the client IP (to mirror it, read-only)"
grep -rn "lasolution_client_ip" /etc/nginx --include=*.conf 2>/dev/null | grep -v "proxy_set_header" | head -5
grep -rn -A6 'map .*lasolution_client_ip' /etc/nginx 2>/dev/null | head -12
h "origin certificate"
for f in /etc/ssl/paramistech/origin.crt /etc/ssl/paramistech/vetpharm.crt; do
  [ -f "$f" ] || continue; echo "$f:"; openssl x509 -in "$f" -noout -ext subjectAltName 2>/dev/null | tail -1
done
if openssl x509 -in /etc/ssl/paramistech/origin.crt -noout -ext subjectAltName 2>/dev/null | grep -Eq "DNS:($DOMAIN|\*\.paramistech\.ir)"; then ok "origin cert covers $DOMAIN (reuse)"; else warn "origin cert does NOT cover $DOMAIN -> need an origin cert for it (CDN panel) or certbot webroot"; fi
h "DNS"; getent ahosts "$DOMAIN" | awk '{print $1}' | sort -u || warn "does not resolve"
h "other sites: HTTP status snapshot"
for f in /etc/nginx/sites-enabled/*; do
  for n in $(grep -ho 'server_name[^;]*' "$f" | sed 's/server_name//' | tr ' ' '\n' | grep '\.' | sort -u); do
    c=$(curl -sk -o /dev/null -m 5 -w '%{http_code}' --resolve "$n:443:127.0.0.1" "https://$n/" || echo ERR); echo "  $n $c"
  done
done
echo; echo "preflight done (nothing was changed)"
