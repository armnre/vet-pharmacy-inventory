// Production entry for the standalone build: static assets from dist/client, everything else to TanStack Start.
// Listens on HOST:PORT (default 127.0.0.1:3000) behind Nginx, which terminates HTTPS.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createClientIpResolver, CLIENT_IP_HEADER } from './client-ip.mjs';
import { assertProductionEnv } from './env-check.mjs';

try {
  assertProductionEnv();
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const clientDir = path.join(root, 'dist', 'client');
const { default: app } = await import(pathToFileURL(path.join(root, 'dist', 'server', 'server.js')).href);

const TYPES = {
  '.wasm': 'application/wasm',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8',
};

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return false; }
  const file = path.normalize(path.join(clientDir, rel));
  if (!file.startsWith(clientDir + path.sep)) return false;
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return false;
  const immutable = rel.startsWith('/assets/');
  res.writeHead(200, {
    'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    'content-length': info.size,
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : rel === '/sw.js' ? 'no-cache' : 'public, max-age=3600',
  });
  if (req.method === 'HEAD') return res.end(), true;
  createReadStream(file).pipe(res);
  return true;
}

const clientIp = createClientIpResolver();

const manifest = path.join(root, 'server', 'manifest.webmanifest');

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(self), geolocation=(self), microphone=()',
  'cross-origin-opener-policy': 'same-origin',
};

const server = createServer(async (req, res) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  if ((req.headers['x-forwarded-proto'] ?? '') === 'https') res.setHeader('strict-transport-security', 'max-age=15552000');
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    // sitectl's health contract is GET /api/health; the app's own route is /api/v1/health.
    if (url.pathname === '/api/health') req.url = '/api/v1/health' + url.search;
    if (url.pathname === '/manifest.webmanifest') {
      res.writeHead(200, { 'content-type': TYPES['.webmanifest'], 'cache-control': 'public, max-age=3600' });
      return createReadStream(manifest).pipe(res);
    }
    if (await serveStatic(req, res, url.pathname)) return;
    const proto = req.headers['x-forwarded-proto'] ?? 'http';
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined && k !== CLIENT_IP_HEADER) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    headers.set(CLIENT_IP_HEADER, clientIp(req.socket.remoteAddress, req.headers));
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : req;
    const request = new Request(`${proto}://${req.headers.host}${req.url}`, { method: req.method, headers, body, duplex: 'half' });
    const response = await app.fetch(request);
    const out = {};
    response.headers.forEach((v, k) => { if (k !== 'set-cookie') out[k] = v; });
    const cookies = response.headers.getSetCookie?.() ?? [];
    if (cookies.length) out['set-cookie'] = cookies;
    res.writeHead(response.status, out);
    if (!response.body || req.method === 'HEAD') return res.end();
    for await (const chunk of response.body) res.write(chunk);
    res.end();
  } catch (err) {
    console.error('request failed', err);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
    res.end('Internal Server Error');
  }
});

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
server.listen(port, host, () => console.log(`vet-pharmacy listening on http://${host}:${port}`));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => server.close(() => process.exit(0)));
