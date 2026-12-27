import { createFileRoute } from '@tanstack/react-router';
import { anyone } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { APP_VERSION, BUILD_COMMIT, BUILD_TIME } from '../../../lib/version';

export const Route = createFileRoute('/api/v1/health')({
  staticData: { description: 'Health check: answers 200 when the app and its database respond' },
  server: {
    middleware: [anyone],
    handlers: {
      GET: async () => {
        const started = Date.now();
        try {
          await zite.locations.findAll({ limit: 1, fields: ['name'] });
          return Response.json({ status: 'ok', db: 'ok', ms: Date.now() - started, version: APP_VERSION, commit: BUILD_COMMIT, builtAt: BUILD_TIME }, { headers: { 'cache-control': 'no-store' } });
        } catch (err) {
          console.error('health check failed', err);
          return Response.json({ status: 'error', db: 'unreachable', version: APP_VERSION, commit: BUILD_COMMIT }, { status: 503, headers: { 'cache-control': 'no-store' } });
        }
      },
    },
  },
});
