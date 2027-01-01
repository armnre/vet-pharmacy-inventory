#!/usr/bin/env bash
# A6 — READ-ONLY verification of the deployed app. Changes nothing; only sends GET requests.
# Run it on the shared server (or any machine that can reach the domain):
#   bash deploy/shared-server/verify.sh [--domain inventory.paramistech.ir] [--base-url URL] [--expected COMMIT] [--local]
#     --base-url  full origin to test (default https://<domain>); e.g. http://127.0.0.1:3000 for a local CSP proxy
#     --expected  commit hash the server should be running (default: latest main from GitHub, when reachable)
#     --local     connect to 127.0.0.1:443 with the domain's SNI/Host and accept the origin certificate
# Exit code 0 = everything healthy ("سالم"), 1 = at least one check failed ("خراب").
# shellcheck disable=SC2015  # ok/bad helpers are meant to set FAIL without aborting
set -uo pipefail
DOMAIN=inventory.paramistech.ir
BASE_URL=""
EXPECTED=""
LOCAL=0
while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN=${2:-}; shift 2 ;;
    --base-url) BASE_URL=${2:-}; shift 2 ;;
    --expected) EXPECTED=${2:-}; shift 2 ;;
    --local) LOCAL=1; shift ;;
    -h | --help) sed -n '2,9p' "$0"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done
[ -n "$BASE_URL" ] || BASE_URL="https://$DOMAIN"
BASE_URL=${BASE_URL%/}
CURL=(curl -sS -m 20)
if [ "$LOCAL" = 1 ]; then
  case "$BASE_URL" in
    https://*) CURL+=(-k --resolve "$DOMAIN:443:127.0.0.1") ;;
  esac
fi
FAIL=0
ok() { printf '  [سالم] %s\n' "$*"; }
bad() { printf '  [خراب] %s\n' "$*"; FAIL=1; }
info() { printf '  [اطلاع] %s\n' "$*"; }
h() { printf '\n=== %s ===\n' "$*"; }

TMP=$(mktemp -d) || { echo "cannot create temp dir" >&2; exit 2; }
trap 'rm -rf "$TMP"' EXIT

echo "بررسی سامانهٔ انبار دارویی — فقط خواندنی (هیچ تغییری اعمال نمی‌شود)"
echo "نشانی: $BASE_URL"

h "۱) سلامت سرویس و نسخه"
code=$("${CURL[@]}" -o "$TMP/health.json" -w '%{http_code}' "$BASE_URL/api/health" 2>/dev/null || echo 000)
if [ "$code" = 200 ] && grep -q '"status":"ok"' "$TMP/health.json"; then
  ok "GET /api/health → ۲۰۰ و status=ok"
else
  bad "GET /api/health → کد $code ($(head -c 160 "$TMP/health.json" 2>/dev/null || true))"
fi
commit=$(sed -n 's/.*"commit":"\([^"]*\)".*/\1/p' "$TMP/health.json" 2>/dev/null | head -1)
if [ -n "$commit" ]; then
  ok "نسخهٔ در حال اجرا: $commit"
else
  bad "نسخهٔ build در پاسخ /api/health نیست (کد قدیمی روی سرور است؟)"
fi
if [ -z "$EXPECTED" ] && command -v git >/dev/null 2>&1; then
  if command -v timeout >/dev/null 2>&1; then
    EXPECTED=$(timeout 20 git ls-remote https://github.com/armnre/vet-pharmacy-inventory.git refs/heads/main 2>/dev/null | awk '{print substr($1,1,12)}') || EXPECTED=""
  else
    EXPECTED=$(git ls-remote https://github.com/armnre/vet-pharmacy-inventory.git refs/heads/main 2>/dev/null | awk '{print substr($1,1,12)}') || EXPECTED=""
  fi
fi
if [ -n "$EXPECTED" ]; then
  if [ "$commit" = "$EXPECTED" ]; then
    ok "نسخهٔ مستقر ($commit) برابر آخرین main است"
  else
    bad "نسخهٔ مستقر ($commit) با آخرین main ($EXPECTED) برابر نیست — به‌روزرسانی لازم است"
  fi
else
  info "آخرین main در دسترس نبود؛ مقایسهٔ نسخه انجام نشد (از --expected <commit> استفاده کنید)"
fi

h "۲) صفحهٔ اصلی و هدرهای امنیتی"
code=$("${CURL[@]}" -D "$TMP/headers.txt" -o "$TMP/index.html" -w '%{http_code}' "$BASE_URL/" 2>/dev/null || echo 000)
if [ "$code" = 200 ]; then ok "GET / → ۲۰۰"; else bad "GET / → کد $code"; fi
headers=$(tr -d '\r' <"$TMP/headers.txt" 2>/dev/null || true)
csp=$(printf '%s\n' "$headers" | grep -i '^content-security-policy:' | head -1)
if [ -n "$csp" ]; then
  if printf '%s' "$csp" | grep -q "wasm-unsafe-eval"; then ok "CSP شامل 'wasm-unsafe-eval' است"; else bad "CSP شامل 'wasm-unsafe-eval' نیست"; fi
  if printf '%s' "$csp" | grep -Eq "connect-src 'self'(;|$)"; then ok "CSP: connect-src فقط 'self' است"; else bad "CSP: connect-src محدود به 'self' نیست: $csp"; fi
  if printf '%s' "$csp" | grep -Eq "worker-src 'self' blob:"; then ok "CSP: worker-src شامل 'self' blob: است"; else bad "CSP: worker-src شامل blob: نیست"; fi
  if printf '%s' "$csp" | grep -q "frame-ancestors 'none'"; then ok "CSP: frame-ancestors 'none'"; else bad "CSP: frame-ancestors 'none' نیست"; fi
  if printf '%s' "$csp" | grep -Eq "media-src 'self' blob:"; then ok "CSP: media-src شامل 'self' blob: است"; else bad "CSP: media-src شامل blob: نیست"; fi
else
  bad "هدر Content-Security-Policy اصلاً ارسال نشده"
fi
pp=$(printf '%s\n' "$headers" | grep -i '^permissions-policy:' | head -1)
if printf '%s' "$pp" | grep -Eq 'camera=\(self\)'; then ok "Permissions-Policy: camera=(self)"; else bad "Permissions-Policy دوربین را برای self باز نکرده: ${pp:-هدری نیست}"; fi

h "۳) باندل: فایل wasm و نشانی‌های بیرونی"
: >"$TMP/seen.txt"
: >"$TMP/queue.txt"
: >"$TMP/found-wasm.txt"
: >"$TMP/found-urls.txt"
# Chunk references may be "/assets/x.js", "assets/x.js" (the app's route manifest), "./x.js" or "./x.js" in quotes
# (static/dynamic imports). All of them resolve under /assets/.
norm_assets() { sed -E 's#^\./##; s#^/?assets/#/assets/#; s#^([A-Za-z0-9._-]+\.js)$#/assets/\1#'; }
# Appends candidates from stdin that were never queued before (a sorted-list merge would shift indices mid-crawl).
enqueue() {
  local p
  while IFS= read -r p; do
    [ -n "$p" ] || continue
    if ! grep -qxF "$p" "$TMP/seen.txt"; then
      printf '%s\n' "$p" >>"$TMP/seen.txt"
      printf '%s\n' "$p" >>"$TMP/queue.txt"
    fi
  done
}
find_js() { grep -oE '(\./|/)?assets/[A-Za-z0-9._-]+\.js' "$1" | norm_assets; grep -oE '["'"'"']\./[A-Za-z0-9._-]+\.js["'"'"']' "$1" | norm_assets; }
find_js "$TMP/index.html" 2>/dev/null | enqueue || true
n=0
js_count=0
while [ "$n" -lt 400 ]; do
  path=$(head -n 1 "$TMP/queue.txt")
  [ -n "$path" ] || break
  sed -i '1d' "$TMP/queue.txt"
  n=$((n + 1))
  "${CURL[@]}" -o "$TMP/chunk.js" "$BASE_URL$path" >/dev/null 2>&1 || continue
  js_count=$((js_count + 1))
  find_js "$TMP/chunk.js" 2>/dev/null | enqueue || true
  grep -oE '(\./|/)?assets/[A-Za-z0-9._-]+\.wasm' "$TMP/chunk.js" | norm_assets >>"$TMP/found-wasm.txt" || true
  grep -oE 'https?://[A-Za-z0-9._-]+' "$TMP/chunk.js" >>"$TMP/found-urls.txt" || true
done
info "تعداد فایل‌های جاوااسکریپت بررسی‌شده: $js_count"
wasm=$(sort -u "$TMP/found-wasm.txt" | head -1)
if [ -z "$wasm" ]; then
  bad "هیچ نشانی wasm در باندل پیدا نشد (خوانندهٔ ZXing باید داخل برنامه باشد)"
else
  wcode=$("${CURL[@]}" -D "$TMP/wasm-h.txt" -o "$TMP/wasm.bin" -w '%{http_code}' "$BASE_URL$wasm" 2>/dev/null || echo 000)
  ctype=$(tr -d '\r' <"$TMP/wasm-h.txt" 2>/dev/null | awk 'tolower($1)=="content-type:"{print tolower($2); exit}')
  size=$(wc -c <"$TMP/wasm.bin" 2>/dev/null | tr -d ' ')
  if [ "$wcode" = 200 ] && printf '%s' "$ctype" | grep -q 'application/wasm'; then
    ok "wasm: $wasm → ۲۰۰، Content-Type: application/wasm ($size بایت)"
  else
    bad "wasm: $wasm → کد $wcode، Content-Type: ${ctype:-نامشخص} (باید ۲۰۰ و application/wasm باشد)"
  fi
fi
# Same inert list as tests/unit/csp.test.ts: XML namespaces / doc links inside libraries, never requested.
sort -u "$TMP/found-urls.txt" | grep -Ev '^https?://(www\.w3\.org|schemas\.(openxmlformats|microsoft)\.org|schemas\.microsoft\.com|purl\.(org|oclc\.org)|openoffice\.org|docs\.oasis-open\.org|json-schema\.org|react\.dev|radix-ui\.com|leafletjs\.com|sheetjs\.openxmlformats\.org|macVmlSchemaUri|localhost|seroval\.pages\.dev|tile\.openstreetmap\.org|[a-c]\.tile\.openstreetmap\.org)$' >"$TMP/ext.txt" || true
if [ -s "$TMP/ext.txt" ]; then
  bad "نشانی بیرونی در باندل پیدا شد (نباید به اینترنت بیرونی وابسته باشد): $(tr '\n' ' ' <"$TMP/ext.txt")"
else
  ok "هیچ نشانی بیرونی قابل‌دسترسی در باندل نیست"
fi

echo
if [ "$FAIL" = 0 ]; then
  echo "نتیجهٔ نهایی: سالم — همهٔ بررسی‌ها درست بود."
else
  echo "نتیجهٔ نهایی: خراب — موارد [خراب] بالا را ببینید."
fi
exit "$FAIL"
