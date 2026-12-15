import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { WRITERS, locName, parseIds, requireStaff } from './auth.server';
import { fetchAll, findBySerial, itemsById, logEvent, updatePackages } from './inventory.server';
import { canTransition, transition } from './package-state';
import { serialOf } from './constants';

const base = z.object({ token: z.string(), loc: z.string() });
const EXPECTED = ['active', 'boxed', 'recalled'];

async function load(locId: string) {
  return zite.stockCounts.findOne({ filters: { locationId: locId, status: { in: ['open', 'review'] } } });
}

export const getStockCount = publicFn({ method: 'GET', description: 'Current stock count session at a location with live progress and differences' })
  .validator(base)
  .handler(async ({ data }) => {
    const { loc, locs } = await requireStaff(data.token, { loc: data.loc });
    const c = await load(loc!.id);
    if (!c) return null;
    const scanned = parseIds(c.scannedIds);
    const [expected, items, scannedPk] = await Promise.all([
      fetchAll(offset => zite.packages.findAll({ filters: { locationId: loc!.id, status: { in: EXPECTED } }, limit: 2000, offset })),
      itemsById(),
      Promise.all(scanned.map(id => zite.packages.findOne({ id }))),
    ]);
    const groups = new Map<string, { key: string; itemName: string; batchNumber: string; found: number; total: number }>();
    expected.forEach(p => {
      const key = `${p.itemId}|${p.batchNumber}`;
      const g = groups.get(key) ?? { key, itemName: items.get(p.itemId ?? '')?.name ?? '—', batchNumber: p.batchNumber ?? '', found: 0, total: 0 };
      g.total++;
      if (scanned.includes(p.id)) g.found++;
      groups.set(key, g);
    });
    const view = (p: (typeof expected)[number]) => ({ id: p.id, serial: serialOf(p.serialNo), itemName: items.get(p.itemId ?? '')?.name ?? '—', location: locName(locs, p.locationId), status: p.status ?? '' });
    return {
      id: c.id,
      status: c.status ?? 'open',
      staffName: c.staffName ?? '',
      scannedCount: scanned.length,
      expectedCount: expected.length,
      groups: [...groups.values()],
      missing: expected.filter(p => !scanned.includes(p.id)).map(view),
      extra: scannedPk
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .filter(p => p.locationId !== loc!.id || !EXPECTED.includes(p.status ?? ''))
        .map(view),
    };
  });

export const startStockCount = publicFn({ method: 'POST', description: 'Starts a stock count at a location' })
  .validator(base)
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { roles: WRITERS, loc: data.loc });
    if (await load(loc!.id)) throw new ZiteError('CONFLICT', 'یک انبارگردانی باز در این محل وجود دارد');
    await zite.stockCounts.create({ record: { locationId: loc!.id, staffName: staff.name, status: 'open', scannedIds: '[]' } });
    return { ok: true };
  });

export const scanStockCount = publicFn({ method: 'POST', description: 'Adds a scanned package to the open stock count' })
  .validator(base.extend({ code: z.string() }))
  .handler(async ({ data }) => {
    const { loc } = await requireStaff(data.token, { roles: WRITERS, loc: data.loc });
    const c = await load(loc!.id);
    if (!c || c.status !== 'open') throw new ZiteError('CONFLICT', 'انبارگردانی باز نیست');
    const p = await findBySerial(data.code);
    const ids = parseIds(c.scannedIds);
    if (ids.includes(p.id)) return { serial: serialOf(p.serialNo), duplicate: true };
    ids.push(p.id);
    await zite.stockCounts.update({ id: c.id, record: { scannedIds: JSON.stringify(ids) } });
    return { serial: serialOf(p.serialNo), duplicate: false };
  });

export const setStockCountStatus = publicFn({ method: 'POST', description: 'Finishes counting, reopens or cancels the stock count' })
  .validator(base.extend({ action: z.enum(['finish', 'reopen', 'cancel']) }))
  .handler(async ({ data }) => {
    const { loc } = await requireStaff(data.token, { roles: WRITERS, loc: data.loc });
    const c = await load(loc!.id);
    if (!c) throw new ZiteError('CONFLICT', 'انبارگردانی باز نیست');
    if (data.action === 'cancel') await zite.stockCounts.delete({ id: c.id });
    else await zite.stockCounts.update({ id: c.id, record: { status: data.action === 'finish' ? 'review' : 'open' } });
    return { ok: true };
  });

export const applyStockCount = publicFn({ method: 'POST', description: 'Applies stock count results: marks missing packages and fixes misplaced ones' })
  .validator(base)
  .handler(async ({ data }) => {
    const { staff, loc, locs } = await requireStaff(data.token, { roles: WRITERS, loc: data.loc });
    const c = await load(loc!.id);
    if (!c || c.status !== 'review') throw new ZiteError('CONFLICT', 'ابتدا شمارش را پایان دهید');
    const scanned = parseIds(c.scannedIds);
    const [expected, scannedPk] = await Promise.all([
      fetchAll(offset => zite.packages.findAll({ filters: { locationId: loc!.id, status: { in: EXPECTED } }, limit: 2000, offset })),
      Promise.all(scanned.map(id => zite.packages.findOne({ id }))),
    ]);
    // Boxed packages missing from the shelf leave their box too.
    const missing = expected.filter(p => !scanned.includes(p.id));
    const fix = scannedPk.filter((p): p is NonNullable<typeof p> => Boolean(p) && (p!.locationId !== loc!.id || p!.status === 'missing') && ['active', 'missing', 'recalled'].includes(p!.status ?? ''));
    await Promise.all([
      updatePackages(missing.filter(p => canTransition(p, 'countMissing')).map(p => p.id), { status: 'missing', shipmentId: '' }),
      ...fix.map(p => zite.packages.update({ id: p.id, record: { locationId: loc!.id, status: p.status === 'missing' ? transition(p, 'countFound') : p.status === 'recalled' || p.recallFlag ? 'recalled' : 'active' } })),
    ]);
    await zite.stockCounts.update({ id: c.id, record: { status: 'done', missingCount: missing.length, fixedCount: fix.length } });
    await logEvent(staff, { type: 'count', summary: `انبارگردانی ${loc!.name}: ${missing.length} مفقود، ${fix.length} اصلاح محل`, locationId: loc!.id });
    if (missing.length) await logEvent(staff, { type: 'count', summary: `مغایرت انبارگردانی ${loc!.name}`, locationId: loc!.id, packages: missing, text: 'مغایرت انبارگردانی: مفقود' });
    for (const p of fix) {
      await logEvent(staff, { type: 'count', summary: `اصلاح محل ${serialOf(p.serialNo)} از ${locName(locs, p.locationId)} به ${loc!.name}`, locationId: loc!.id, packages: [p], text: `اصلاح محل در انبارگردانی ${loc!.name}` });
    }
    return { missing: missing.length, fixed: fix.length };
  });
