import { z } from 'zod';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { WRITERS, locName, requireStaff } from './auth.server';
import { logEvent } from './inventory.server';
import { COLD_MAX, COLD_MIN, isColdOutOfRange, pushNotifications, refreshStockAlerts } from './compliance.server';

const tok = z.object({ token: z.string() });

export const addColdReading = publicFn({ method: 'POST', description: 'Records a fridge temperature; out-of-range readings raise an alert' })
  .validator(tok.extend({ loc: z.string(), tempC: z.number().min(-40).max(60), note: z.string().max(300) }))
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { perm: 'cold-chain', roles: WRITERS, loc: data.loc });
    const outOfRange = isColdOutOfRange(data.tempC);
    const row = await zite.coldReadings.create({ record: { locationId: loc!.id, tempC: data.tempC, outOfRange, note: data.note, staffId: staff.id, staffName: staff.name } });
    if (outOfRange) {
      await pushNotifications([{ kind: 'cold', severity: 'bad', title: `دمای خارج از محدوده در ${loc!.name}`, body: `${data.tempC}°C (مجاز ${COLD_MIN} تا ${COLD_MAX})`, dedupeKey: `cold:${row.id}`, locationId: loc!.id }]);
      await logEvent(staff, { type: 'cold', summary: `هشدار زنجیرهٔ سرد: ${data.tempC}°C`, locationId: loc!.id });
    }
    return { outOfRange };
  });

export const listColdReadings = publicFn({ method: 'GET', description: 'Recent fridge temperature readings for one location' })
  .validator(tok.extend({ loc: z.string() }))
  .handler(async ({ data }) => {
    const { loc } = await requireStaff(data.token, { loc: data.loc });
    const { records } = await zite.coldReadings.findAll({ filters: { locationId: loc!.id }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 100 });
    return { min: COLD_MIN, max: COLD_MAX, readings: records.map(r => ({ id: r.id, tempC: r.tempC ?? 0, outOfRange: Boolean(r.outOfRange), note: r.note ?? '', staffName: r.staffName ?? '', createdAt: r.createdAt ?? '' })) };
  });

export const getControlledRegister = publicFn({ method: 'GET', description: 'Controlled drugs: stock per location and recent movements' })
  .validator(tok)
  .handler(async ({ data }) => {
    const { allowed, locs } = await requireStaff(data.token, { perm: 'controlled', roles: ['admin', 'keeper', 'viewer'] });
    const ids = allowed.map(l => l.id);
    const { records: items } = await zite.items.findAll({ filters: { controlled: true }, limit: 2000 });
    if (!items.length) return { stock: [], events: [] };
    const itemIds = items.map(i => i.id);
    const name = new Map(items.map(i => [i.id, i.name ?? '']));
    const [stock, events] = await Promise.all([
      zite.sql({ query: `SELECT "itemId" AS item, "locationId" AS loc, count(*)::int AS n FROM "Packages" WHERE "status" = 'active' AND "itemId" = ANY($1) AND "locationId" = ANY($2) GROUP BY 1, 2 ORDER BY 1`, params: [itemIds, ids] }),
      zite.sql({ query: `SELECT e."text", e."type", e."locationId" AS loc, e."staffName", e."createdAt", p."itemId" AS item, p."serialNo" FROM "PackageEvents" e JOIN "Packages" p ON p."id" = e."packageId" WHERE p."itemId" = ANY($1) AND (e."locationId" IS NULL OR e."locationId" = ANY($2)) ORDER BY e."createdAt" DESC LIMIT 200`, params: [itemIds, ids] }),
    ]);
    return {
      stock: (stock.rows as { item: string; loc: string; n: number }[]).map(r => ({ itemName: name.get(r.item) ?? '—', locationName: locName(locs, r.loc), count: Number(r.n) })),
      events: (events.rows as { text: string; type: string; loc: string; staffName: string; createdAt: string; item: string; serialNo: number }[]).map(r => ({ itemName: name.get(r.item) ?? '—', serialNo: Number(r.serialNo), text: r.text ?? '', type: r.type ?? '', locationName: locName(locs, r.loc), staffName: r.staffName ?? '', createdAt: String(r.createdAt) })),
    };
  });

export const listNotifications = publicFn({ method: 'GET', description: 'Alerts (low stock, expiry, cold chain) for the signed-in staff member' })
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
