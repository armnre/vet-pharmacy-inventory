// Production server for the self-hosted build.
// Listens on 127.0.0.1:$PORT only; nginx terminates TLS and proxies to it.
import { serve } from 'srvx/node';
import { staticMiddleware } from 'srvx/static';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../apps/app/dist/', import.meta.url));
const { default: app } = await import(new URL('../apps/app/dist/server/server.js', import.meta.url).href);

// Behind nginx the app sees http://; restore the public scheme so same-origin checks match.
const withPublicUrl = req => {
  const proto = req.headers.get('x-forwarded-proto');
  if (proto !== 'https' || req.url.startsWith('https:')) return req;
  return new Request(req.url.replace(/^http:/, 'https:'), req);
};

serve({
  port: Number(process.env.PORT || 3401),
  hostname: process.env.HOST || '127.0.0.1',
  middleware: [staticMiddleware({ dir: dist + 'client' })],
  fetch: req => app.fetch(withPublicUrl(req)),
});
