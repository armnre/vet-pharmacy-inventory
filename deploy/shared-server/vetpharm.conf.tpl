# vetpharm — managed by deploy/shared-server/nginx.sh. Do not edit by hand; re-run the script.
# Own zones/variables only (vetpharm_*). Shared files (00-sites-base.conf, lasolution-*) are untouched.

# CDN ranges (copy of the list in snippets/lasolution-cdn-ips.conf at install time).
geo $vetpharm_from_cdn {
  default 0;
__CDN_CIDRS__
}
# Real client: the CDN header only when the TCP peer is a CDN edge; otherwise the peer itself.
map $vetpharm_from_cdn $vetpharm_client_ip {
  1 $http___CDN_HEADER__;
  default $remote_addr;
}
map $vetpharm_client_ip $vetpharm_rl_key {
  "" $remote_addr;
  default $vetpharm_client_ip;
}
limit_req_zone $vetpharm_rl_key zone=vetpharm_req:10m rate=20r/s;
limit_req_zone $vetpharm_rl_key zone=vetpharm_api:10m rate=5r/s;

upstream vetpharm_app {
  server 127.0.0.1:__PORT__;
  keepalive 16;
}

server {
  listen 80;
  listen [::]:80;
  server_name __DOMAIN__;
  server_tokens off;
  location ^~ /.well-known/acme-challenge/ { root /var/www/html; }
  location / { return 301 https://$host$request_uri; }
}

server {
  listen 443 ssl http2;
  listen [::]:443 ssl http2;
  server_name __DOMAIN__;
  server_tokens off;

  ssl_certificate     __CRT__;
  ssl_certificate_key __KEY__;
  ssl_protocols TLSv1.2 TLSv1.3;
  ssl_prefer_server_ciphers off;

  access_log /var/log/sites/vetpharm.access.log;
  error_log  /var/log/sites/vetpharm.error.log;
  client_max_body_size 20m;

  add_header Strict-Transport-Security "max-age=31536000" always;
  add_header X-Content-Type-Options "nosniff" always;
  add_header X-Frame-Options "DENY" always;
  add_header Referrer-Policy "strict-origin-when-cross-origin" always;
  add_header Permissions-Policy "geolocation=(self), camera=(self), microphone=()" always;
  add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: __TILE_ORIGIN__; font-src 'self' data:; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" always;

  gzip on; gzip_vary on; gzip_comp_level 5; gzip_min_length 1024; gzip_proxied any;
  gzip_types text/plain text/css application/javascript text/javascript application/json application/manifest+json image/svg+xml;

  proxy_http_version 1.1;
  proxy_set_header Connection "";
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto https;
  proxy_set_header X-Real-IP $vetpharm_client_ip;
  proxy_set_header X-Forwarded-For $vetpharm_client_ip;
  proxy_read_timeout 60s;

  # Only the QR reader's wasm: correct MIME so browsers can stream-compile it (CSP allows 'wasm-unsafe-eval').
  location ~* \.wasm$ {
    types { application/wasm wasm; }
    proxy_pass http://vetpharm_app;
    proxy_hide_header Content-Type;
    add_header Content-Type "application/wasm" always;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    add_header X-Content-Type-Options "nosniff" always;
  }
  location /assets/ {
    proxy_pass http://vetpharm_app;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    add_header X-Content-Type-Options "nosniff" always;
  }
  location = /sw.js {
    proxy_pass http://vetpharm_app;
    add_header Cache-Control "no-cache, no-store, must-revalidate" always;
    add_header Service-Worker-Allowed "/" always;
  }
  location = /manifest.webmanifest {
    proxy_pass http://vetpharm_app;
    add_header Cache-Control "no-cache" always;
  }
  location ~ ^/api/(v1/)?health$ { proxy_pass http://vetpharm_app; access_log off; }
  location /_serverFn/ { limit_req zone=vetpharm_api burst=20 nodelay; limit_req_status 429; proxy_pass http://vetpharm_app; }
  location /api/ { limit_req zone=vetpharm_api burst=20 nodelay; limit_req_status 429; proxy_pass http://vetpharm_app; }
  location / { limit_req zone=vetpharm_req burst=60 nodelay; limit_req_status 429; proxy_pass http://vetpharm_app; }
}
