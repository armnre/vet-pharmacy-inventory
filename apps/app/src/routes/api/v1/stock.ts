import { createFileRoute } from '@tanstack/react-router';
import { anyone } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireApiKey } from '../../../lib/apikeys.server';

export const Route = createFileRoute('/api/v1/stock')({
  staticData: { description: 'Public API: active package counts per drug and location (Bearer API key, scope stock:read)' },
  server: {
    middleware: [anyone],
    handlers: {
      GET: async ({ request }) => {
        const refused = await requireApiKey(request, 'stock:read');
        if (refused) return refused;
        const { rows } = await zite.sql({ query: `SELECT p."itemId", i."name" AS "itemName", p."locationId", l."name" AS "locationName", count(*)::int AS "packages" FROM "Packages" p LEFT JOIN "Items" i ON i."id" = p."itemId" LEFT JOIN "Locations" l ON l."id" = p."locationId" WHERE p."status" = 'active' GROUP BY 1, 2, 3, 4 ORDER BY 2, 4` });
        return Response.json({ data: rows }, { headers: { 'cache-control': 'no-store' } });
      },
    },
  },
});
