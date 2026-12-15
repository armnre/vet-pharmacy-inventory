import { createFileRoute } from '@tanstack/react-router';
import { anyone } from 'zitejs/start';
import { zite } from 'zitejs/db';

export const Route = createFileRoute('/api/v1/health')({
  staticData: { description: 'Health check: answers 200 when the app and its database respond' },
  server: {
    middleware: [anyone],
    handlers: {
      GET: async () => {
        const started = Date.now();
        try {
          await zite.locations.findAll({ limit: 1, fields: ['name'] });
          return Response.json({ status: 'ok', db: 'ok', ms: Date.now() - started }, { headers: { 'cache-control': 'no-store' } });
        } catch (err) {
          console.error('health check failed', err);
          return Response.json({ status: 'error', db: 'unreachable' }, { status: 503, headers: { 'cache-control': 'no-store' } });
        }
      },
    },
  },
});
