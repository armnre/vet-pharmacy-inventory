/* Service worker (standalone build only; registered when the app runs on its own server).
 * - /assets/* (hashed, immutable): cache-first.
 * - page navigations: network-first, falling back to the last cached copy, then to the cached app shell.
 * - server functions and /api: never cached — stock data must always be live. */
const VERSION = 'v2';
const ASSETS = `assets-${VERSION}`;
const PAGES = `pages-${VERSION}`;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(PAGES).then(c => c.addAll(['/', '/login', '/icon.svg', '/manifest.webmanifest'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => ![ASSETS, PAGES].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/_serverFn') || url.pathname.startsWith('/api/')) return;

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(ASSETS).then(async cache => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res.ok) caches.open(PAGES).then(c => c.put(req, res.clone()));
          return res;
        })
        .catch(async () => (await caches.match(req)) || (await caches.match('/')) || Response.error()),
    );
  }
});
