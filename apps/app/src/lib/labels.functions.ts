import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { MANAGERS, requireStaff } from './auth.server';
import { findBySerial, labelOf, logEvent } from './inventory.server';
import { qrPayload, signCode } from './qr.server';
import { labelMeta } from './labels.server';

const base = z.object({ token: z.string(), loc: z.string() });

/** Batches that still have packages at this location, for the reprint picker. */
export const listLabelBatches = publicFn({ method: 'GET', description: 'Lists batches with packages at a location for label reprint' })
  .validator(base)
  .handler(async ({ data }) => {
    const { loc } = await requireStaff(data.token, { perm: 'labels', roles: MANAGERS, loc: data.loc });
    const { rows } = await zite.sql({
      query: `SELECT p."batchId", p."batchNumber", p."expiryDate", p."itemId", i."name" AS "itemName", count(*)::int AS n FROM "Packages" p LEFT JOIN "Items" i ON i."id" = p."itemId" WHERE p."locationId" = $1 AND p."status" IN ('active', 'boxed', 'recalled') GROUP BY 1, 2, 3, 4, 5 ORDER BY 5, 3`,
      params: [loc!.id],
    });
    return (rows as { batchId: string; batchNumber: string; expiryDate: string; itemId: string; itemName: string; n: number }[]).map(r => ({ ...r, itemName: r.itemName ?? '—', expiryDate: r.expiryDate ?? '' }));
  });

/** Labels for a whole batch at this location, or for single packages by serial number. */
export const getReprintLabels = publicFn({ method: 'GET', description: 'Builds QR labels again for a batch or chosen serials' })
  .validator(
    base.extend({
      batchId: z.string().optional(),
      serials: z.array(z.string()).max(2000).optional(),
      copies: z.number().int().min(1).max(20).optional(),
      onlyPackages: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { perm: 'labels', roles: MANAGERS, loc: data.loc });
    const copies = data.copies ?? 1;
    let pk;
    if (data.batchId) {
      pk = (await zite.packages.findAll({ filters: { batchId: data.batchId, locationId: loc!.id, status: { in: ['active', 'boxed', 'recalled'] } }, sort: [{ field: 'serialNo', direction: 'asc' }], limit: 2000 })).records;
    } else {
      const codes = [...new Set(data.serials ?? [])];
      if (!codes.length) throw new ZiteError('BAD_REQUEST', 'سریال یا بچ را انتخاب کنید');
      // The picker passes plain serials (P-123); resolve them directly so reprint also works when QR signing is enforced.
      const found = await Promise.all(
        codes.map(c => (/^P-\d+$/i.test(c.trim()) ? zite.packages.findOne({ filters: { serialNo: Number(c.trim().slice(2)) } }) : findBySerial(c).catch(() => undefined))),
      );
      pk = found.filter((p): p is NonNullable<typeof p> => Boolean(p) && p!.locationId === loc!.id).sort((a, b) => (a.serialNo ?? 0) - (b.serialNo ?? 0));
      if (!pk.length) throw new ZiteError('NOT_FOUND', 'بسته‌ای با این سریال‌ها در این محل نیست');
    }
    if (!pk.length) throw new ZiteError('NOT_FOUND', 'در این بچ بسته‌ای در این محل نمانده');
    const hideBatchLabel = data.onlyPackages === true;
    const byBatch = new Map<string, typeof pk>();
    pk.forEach(p => byBatch.set(p.batchId ?? '', [...(byBatch.get(p.batchId ?? '') ?? []), p]));
    const sheets = await Promise.all(
      [...byBatch.entries()].map(async ([batchId, list]) => {
        const batch = batchId ? await zite.batches.findOne({ id: batchId }) : undefined;
        const item = await zite.items.findOne({ id: list[0].itemId ?? '' });
        const meta = await labelMeta(list[0].itemId, batch?.supplier, batch?.supplierId);
        return {
          itemName: item?.name ?? '—',
          batchNumber: list[0].batchNumber ?? '',
          expiryDate: list[0].expiryDate ?? '',
          batchCode: await qrPayload(await signCode(`B-${batchId}`)),
          serials: await Promise.all(list.map(p => labelOf(p))),
          hideBatchLabel,
          ...meta,
        };
      }),
    );
    await logEvent(staff, {
      type: 'admin',
      summary: `چاپ مجدد ${pk.length} برچسب${copies > 1 ? ` (${copies} نسخه)` : ''} در ${loc!.name}`,
      locationId: loc!.id,
      packages: pk,
    });
    return sheets;
  });
