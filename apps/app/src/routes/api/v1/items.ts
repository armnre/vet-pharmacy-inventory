import { createFileRoute } from '@tanstack/react-router';
import { anyone } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireApiKey } from '../../../lib/apikeys.server';

export const Route = createFileRoute('/api/v1/items')({
  staticData: { description: 'Public API: the drug catalog (Bearer API key, scope items:read)' },
  server: {
    middleware: [anyone],
    handlers: {
      GET: async ({ request }) => {
        const refused = await requireApiKey(request, 'items:read');
        if (refused) return refused;
        const { records } = await zite.items.findAll({ sort: [{ field: 'name', direction: 'asc' }], limit: 2000 });
        const data = records.map(i => ({ id: i.id, name: i.name ?? '', category: i.category ?? '', unit: i.unit ?? '', minStock: i.minStock ?? 0, reorderPoint: i.reorderPoint ?? 0, withdrawalDays: i.withdrawalDays ?? 0, controlled: Boolean(i.controlled), coldChain: Boolean(i.coldChain), active: i.active !== false }));
        return Response.json({ data }, { headers: { 'cache-control': 'no-store' } });
      },
    },
  },
});
