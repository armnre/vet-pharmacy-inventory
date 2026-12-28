import { z } from 'zod';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireStaff } from './auth.server';
import { refreshStockAlerts } from './compliance.server';

const tok = z.object({ token: z.string() });

export const listNotifications = publicFn({ method: 'GET', description: 'Alerts (low stock, expiry, requests) for the signed-in staff member' })
  .validator(tok)
  .handler(async ({ data }) => {
    const { allowed } = await requireStaff(data.token);
    await refreshStockAlerts();
    const ids = new Set(allowed.map(l => l.id));
    const { records } = await zite.notifications.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 200 });
    return records
      .filter(n => !n.locationId || ids.has(n.locationId))
      .map(n => ({ id: n.id, kind: n.kind ?? '', severity: n.severity ?? 'info', title: n.title ?? '', body: n.body ?? '', read: Boolean(n.read), createdAt: n.createdAt ?? '' }));
  });

export const markNotificationsRead = publicFn({ method: 'POST', description: 'Marks alerts as read' })
  .validator(tok.extend({ ids: z.array(z.string()).min(1).max(200) }))
  .handler(async ({ data }) => {
    await requireStaff(data.token);
    await Promise.all(data.ids.map(id => zite.notifications.update({ id, record: { read: true } })));
    return { ok: true };
  });
