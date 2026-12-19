// Puts the production nginx headers in front of the standalone server for E2E: the CSP is read from
// deploy/nginx/vet-pharmacy-common.conf (the same line nginx sends), so a test passes only if the real
// policy allows the app. .wasm gets application/wasm, as nginx's wasm-only location does.
// Usage: UPSTREAM=http://127.0.0.1:3100 PORT=3000 node e2e/support/csp-proxy.mjs
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const conf = readFileSync(fileURLToPath(new URL('../../deploy/nginx/vet-pharmacy-common.conf', import.meta.url)), 'utf8');
const csp = /Content-Security-Policy "([^"]+)"/.exec(conf)?.[1];
if (!csp) throw new Error('CSP not found in vet-pharmacy-common.conf');
const upstream = new URL(process.env.UPSTREAM || 'http://127.0.0.1:3100');

http
  .createServer((req, res) => {
    const up = http.request({ host: upstream.hostname, port: upstream.port, path: req.url, method: req.method, headers: req.headers }, r => {
      const headers = { ...r.headers, 'content-security-policy': csp, 'x-content-type-options': 'nosniff' };
      if (req.url?.split('?')[0].endsWith('.wasm')) headers['content-type'] = 'application/wasm';
      res.writeHead(r.statusCode ?? 502, headers);
      r.pipe(res);
    });
    up.on('error', () => { res.writeHead(502); res.end('upstream down'); });
    req.pipe(up);
  })
  .listen(Number(process.env.PORT || 3000), '127.0.0.1', () => console.log(`csp-proxy on ${process.env.PORT || 3000} → ${upstream.href}`));
