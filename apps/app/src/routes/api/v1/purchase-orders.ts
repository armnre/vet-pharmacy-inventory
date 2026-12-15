import { createFileRoute } from '@tanstack/react-router';
import { anyone } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireApiKey } from '../../../lib/apikeys.server';
import { parseLines } from '../../../lib/procurement.server';

export const Route = createFileRoute('/api/v1/purchase-orders')({
  staticData: { description: 'Public API: purchase orders, newest first, optional ?status= (Bearer API key, scope purchases:read)' },
  server: {
    middleware: [anyone],
    handlers: {
      GET: async ({ request }) => {
        const refused = await requireApiKey(request, 'purchases:read');
        if (refused) return refused;
        const status = new URL(request.url).searchParams.get('status');
        const { records } = await zite.purchaseOrders.findAll({ filters: status ? { status } : {}, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 500 });
        const data = records.map(p => ({ id: p.id, poNo: Number(p.poNo ?? 0), supplierId: p.supplierId ?? '', locationId: p.locationId ?? '', status: p.status ?? '', lines: parseLines(p.lines), expectedDate: p.expectedDate ?? '', createdAt: p.createdAt ?? '' }));
        return Response.json({ data }, { headers: { 'cache-control': 'no-store' } });
      },
    },
  },
});
