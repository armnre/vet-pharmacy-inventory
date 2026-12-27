import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { MANAGERS, locName, requireStaff } from './auth.server';
import { logEvent } from './inventory.server';
import { PO_NEXT, PO_STATUS, onHandByItem, onOrderByItem, parseLines, suggestQty, type PoStatus } from './procurement.server';

const tok = z.object({ token: z.string() });
const READERS = ['admin', 'keeper', 'viewer'] as const;

export const listSuppliers = publicFn({ method: 'GET', description: 'Lists suppliers' })
  .validator(tok)
  .handler(async ({ data }) => {
    await requireStaff(data.token, { perm: 'partners-view', roles: [...READERS] });
    const { records } = await zite.suppliers.findAll({ sort: [{ field: 'name', direction: 'asc' }], limit: 1000 });
    return records.map(s => ({ id: s.id, name: s.name ?? '', phone: s.phone ?? '', contact: s.contact ?? '', notes: s.notes ?? '', active: s.active !== false }));
  });

export const saveSupplier = publicFn({ method: 'POST', description: 'Creates or updates a supplier' })
  .validator(tok.extend({ id: z.string().optional(), name: z.string().trim().min(2), phone: z.string().max(30), contact: z.string().max(120), notes: z.string().max(1000), active: z.boolean() }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'partners-view', roles: MANAGERS });
    const { token, id, ...record } = data;
    void token;
    if (id) await zite.suppliers.update({ id, record });
    else await zite.suppliers.create({ record });
    await logEvent(staff, { type: 'admin', summary: `${id ? 'ویرایش' : 'تعریف'} تامین‌کننده ${record.name}` });
    return { ok: true };
  });

export const listManufacturers = publicFn({ method: 'GET', description: 'Lists drug manufacturers (brands)' })
  .validator(tok)
  .handler(async ({ data }) => {
    await requireStaff(data.token, { perm: 'partners-view' });
    const { records } = await zite.manufacturers.findAll({ sort: [{ field: 'name', direction: 'asc' }], limit: 1000 });
    return records.map(m => ({ id: m.id, name: m.name ?? '', country: m.country ?? '', phone: m.phone ?? '', notes: m.notes ?? '', active: m.active !== false }));
  });

export const saveManufacturer = publicFn({ method: 'POST', description: 'Creates or updates a drug manufacturer (brand)' })
  .validator(tok.extend({ id: z.string().optional(), name: z.string().trim().min(2), country: z.string().max(60), phone: z.string().max(30), notes: z.string().max(1000), active: z.boolean() }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'partners-view', roles: MANAGERS });
    const { token, id, ...record } = data;
    void token;
    if (id) await zite.manufacturers.update({ id, record });
    else await zite.manufacturers.create({ record });
    await logEvent(staff, { type: 'admin', summary: `${id ? 'ویرایش' : 'تعریف'} شرکت سازنده ${record.name}` });
    return { ok: true };
  });

export const listPurchaseOrders = publicFn({ method: 'GET', description: 'Lists purchase orders, newest first' })
  .validator(tok.extend({ status: z.enum(PO_STATUS).optional() }))
  .handler(async ({ data }) => {
    const { locs } = await requireStaff(data.token, { perm: 'purchasing', roles: [...READERS] });
    const [pos, sups, items] = await Promise.all([
      zite.purchaseOrders.findAll({ filters: data.status ? { status: data.status } : {}, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 500 }),
      zite.suppliers.findAll({ limit: 1000 }),
      zite.items.findAll({ limit: 2000 }),
    ]);
    const sup = new Map(sups.records.map(s => [s.id, s.name ?? '']));
    const item = new Map(items.records.map(i => [i.id, i.name ?? '']));
    return pos.records.map(po => {
      const lines = parseLines(po.lines).map(l => ({ ...l, itemName: item.get(l.itemId) ?? '—' }));
      return {
        id: po.id,
        poNo: Number(po.poNo ?? 0),
        supplierId: po.supplierId ?? '',
        supplierName: sup.get(po.supplierId ?? '') ?? '—',
        locationId: po.locationId ?? '',
        locationName: locName(locs, po.locationId),
        status: (po.status ?? 'draft') as PoStatus,
        lines,
        total: lines.reduce((t, l) => t + l.qty * l.unitPrice, 0),
        note: po.note ?? '',
        expectedDate: po.expectedDate ?? '',
        staffName: po.staffName ?? '',
        createdAt: po.createdAt ?? '',
      };
    });
  });

const line = z.object({ itemId: z.string().min(1), qty: z.number().int().min(1).max(100000), unitPrice: z.number().min(0) });

export const savePurchaseOrder = publicFn({ method: 'POST', description: 'Creates or edits a draft purchase order' })
  .validator(tok.extend({ id: z.string().optional(), supplierId: z.string().min(1), locationId: z.string().min(1), lines: z.array(line).min(1).max(200), note: z.string().max(1000), expectedDate: z.string().max(10) }))
  .handler(async ({ data }) => {
    const { staff, locs } = await requireStaff(data.token, { perm: 'purchasing', roles: MANAGERS });
    if (!locs.some(l => l.id === data.locationId)) throw new ZiteError('BAD_REQUEST', 'محل تحویل نامعتبر است');
    const record = { supplierId: data.supplierId, locationId: data.locationId, lines: JSON.stringify(data.lines), note: data.note, expectedDate: data.expectedDate, updatedAt: new Date().toISOString() };
    if (data.id) {
      const cur = await zite.purchaseOrders.findOne({ id: data.id });
      if (!cur) throw new ZiteError('NOT_FOUND', 'سفارش پیدا نشد');
      if (cur.status !== 'draft') throw new ZiteError('CONFLICT', 'فقط سفارش پیش‌نویس قابل ویرایش است');
      await zite.purchaseOrders.update({ id: data.id, record });
      return { id: data.id };
    }
    const po = await zite.purchaseOrders.create({ record: { ...record, status: 'draft', staffId: staff.id, staffName: staff.name } });
    await logEvent(staff, { type: 'purchase', summary: `سفارش خرید جدید با ${data.lines.length} قلم`, locationId: data.locationId });
    return { id: po.id };
  });

export const setPurchaseOrderStatus = publicFn({ method: 'POST', description: 'Moves a purchase order to ordered, received or cancelled' })
  .validator(tok.extend({ id: z.string(), status: z.enum(PO_STATUS) }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'purchasing', roles: MANAGERS });
    const po = await zite.purchaseOrders.findOne({ id: data.id });
    if (!po) throw new ZiteError('NOT_FOUND', 'سفارش پیدا نشد');
    const from = (po.status ?? 'draft') as PoStatus;
    if (!PO_NEXT[from].includes(data.status)) throw new ZiteError('CONFLICT', 'این تغییر وضعیت مجاز نیست');
    await zite.purchaseOrders.update({ id: po.id, record: { status: data.status, updatedAt: new Date().toISOString() } });
    const names: Record<PoStatus, string> = { draft: 'پیش‌نویس', ordered: 'ثبت نزد تامین‌کننده', received: 'دریافت', cancelled: 'لغو' };
    await logEvent(staff, { type: 'purchase', summary: `سفارش خرید #${po.poNo}: ${names[data.status]}`, locationId: po.locationId });
    return { ok: true };
  });

export const getReorderSuggestions = publicFn({ method: 'GET', description: 'Drugs at or below their reorder point, with a suggested order quantity' })
  .validator(tok)
  .handler(async ({ data }) => {
    await requireStaff(data.token, { perm: 'purchasing', roles: [...READERS] });
    const [items, onHand, onOrder, sups] = await Promise.all([zite.items.findAll({ filters: { active: true }, limit: 2000 }), onHandByItem(), onOrderByItem(), zite.suppliers.findAll({ limit: 1000 })]);
    const sup = new Map(sups.records.map(s => [s.id, s.name ?? '']));
    return items.records
      .map(i => {
        const h = onHand.get(i.id) ?? 0;
        const o = onOrder.get(i.id) ?? 0;
        return { itemId: i.id, name: i.name ?? '', onHand: h, onOrder: o, reorderPoint: i.reorderPoint || i.minStock || 0, qty: suggestQty(i, h, o), unitPrice: i.unitPrice ?? 0, supplierId: i.supplierId ?? '', supplierName: sup.get(i.supplierId ?? '') ?? '' };
      })
      .filter(s => s.qty > 0)
      .sort((a, b) => a.onHand - a.reorderPoint - (b.onHand - b.reorderPoint));
  });

export const createDraftsFromSuggestions = publicFn({ method: 'POST', description: 'Turns reorder suggestions into one draft purchase order per supplier' })
  .validator(tok.extend({ locationId: z.string().min(1), picks: z.array(z.object({ itemId: z.string(), qty: z.number().int().min(1), supplierId: z.string().min(1, { error: 'برای همه اقلام تامین‌کننده لازم است' }) })).min(1).max(500) }))
  .handler(async ({ data }) => {
    const { staff, locs } = await requireStaff(data.token, { perm: 'purchasing', roles: MANAGERS });
    if (!locs.some(l => l.id === data.locationId)) throw new ZiteError('BAD_REQUEST', 'محل تحویل نامعتبر است');
    const items = await zite.items.findAll({ limit: 2000 });
    const price = new Map(items.records.map(i => [i.id, i.unitPrice ?? 0]));
    const bySup = new Map<string, { itemId: string; qty: number; unitPrice: number }[]>();
    for (const p of data.picks) bySup.set(p.supplierId, [...(bySup.get(p.supplierId) ?? []), { itemId: p.itemId, qty: p.qty, unitPrice: price.get(p.itemId) ?? 0 }]);
    const now = new Date().toISOString();
    await zite.purchaseOrders.bulkCreate({
      records: [...bySup].map(([supplierId, lines]) => ({ supplierId, locationId: data.locationId, status: 'draft', lines: JSON.stringify(lines), note: 'از پیشنهاد خرید', expectedDate: '', staffId: staff.id, staffName: staff.name, updatedAt: now })),
    });
    await logEvent(staff, { type: 'purchase', summary: `${bySup.size} پیش‌نویس سفارش خرید از پیشنهاد سیستم`, locationId: data.locationId });
    return { count: bySup.size };
  });

const foldName = (v: string) => v.trim().replace(/\s+/g, ' ').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').toLowerCase();

export const quickAddSupplier = publicFn({ method: 'POST', description: 'Adds a supplier by name from inside goods receipt and returns it' })
  .validator(tok.extend({ name: z.string().trim().min(2, { error: 'نام تامین‌کننده را وارد کنید' }).max(120) }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'partners-view', roles: MANAGERS });
    const name = data.name.trim().replace(/\s+/g, ' ');
    const { records } = await zite.suppliers.findAll({ limit: 2000 });
    const found = records.find(s => foldName(s.name ?? '') === foldName(name) && s.active !== false);
    if (found) return { id: found.id, name: found.name ?? name, existing: true };
    const created = await zite.suppliers.create({ record: { name, phone: '', contact: '', notes: '', active: true } });
    await logEvent(staff, { type: 'admin', summary: `تعریف سریع تامین‌کننده ${name}` });
    return { id: created.id, name: created.name ?? name, existing: false };
  });

export const quickAddManufacturer = publicFn({ method: 'POST', description: 'Adds a drug manufacturer (brand) by name from inside goods receipt and returns it' })
  .validator(tok.extend({ name: z.string().trim().min(2, { error: 'نام شرکت سازنده را وارد کنید' }).max(120) }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'partners-view', roles: MANAGERS });
    const name = data.name.trim().replace(/\s+/g, ' ');
    const { records } = await zite.manufacturers.findAll({ limit: 2000 });
    const found = records.find(m => foldName(m.name ?? '') === foldName(name) && m.active !== false);
    if (found) return { id: found.id, name: found.name ?? name, existing: true };
    const created = await zite.manufacturers.create({ record: { name, country: '', phone: '', notes: '', active: true } });
    await logEvent(staff, { type: 'admin', summary: `تعریف سریع شرکت سازنده ${name}` });
    return { id: created.id, name: created.name ?? name, existing: false };
  });
