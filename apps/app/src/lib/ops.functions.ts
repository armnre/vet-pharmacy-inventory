import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { MANAGERS, WRITERS, groupOf, locName, requireStaff, seesAll } from './auth.server';
import { canTransition } from './package-state';
import { newPublicId, signCode, verifyCode } from './qr.server';
import { claimPackage, fetchAll, labelOf, findBySerial, itemsById, logEvent, nextStatus, parseBox, parseSerial, updatePackages } from './inventory.server';
import { getSettings } from './settings.server';
import { enforceOperationGeo } from './geo.server';
import type { GeoInput } from './geo';
import { boxCodeOf, effStatus, serialOf, type AppSettings } from './constants';
import { daysUntil, normDigits, todayIso } from './jalali';

const base = z.object({ token: z.string(), loc: z.string() });

const pkgView = (p: Awaited<ReturnType<typeof findBySerial>>, items: Map<string, { name?: string; withdrawalDays?: number }>, st?: Pick<AppSettings, 'nearDays'>) => ({
  id: p.id,
  serial: serialOf(p.serialNo),
  itemId: p.itemId ?? '',
  itemName: items.get(p.itemId ?? '')?.name ?? '—',
  withdrawalDays: items.get(p.itemId ?? '')?.withdrawalDays ?? 0,
  batchNumber: p.batchNumber ?? '',
  expiryDate: p.expiryDate ?? '',
  locationId: p.locationId ?? '',
  status: effStatus(p, st),
  recallFlag: Boolean(p.recallFlag),
});
export type PkgView = ReturnType<typeof pkgView>;

export const getCatalog = publicFn({ method: 'GET', description: 'Lists active drug items for pickers' })
  .validator(z.object({ token: z.string() }))
  .handler(async ({ data }) => {
    await requireStaff(data.token);
    const { records } = await zite.items.findAll({ sort: [{ field: 'name', direction: 'asc' }], limit: 2000 });
    return records.map(i => ({
      id: i.id,
      name: i.name ?? '',
      category: i.category ?? '',
      unit: i.unit ?? '',
      minStock: i.minStock ?? 0,
      storage: i.storage ?? '',
      withdrawalDays: i.withdrawalDays ?? 0,
      unitPrice: i.unitPrice ?? 0,
      reorderPoint: i.reorderPoint ?? 0,
      reorderQty: i.reorderQty ?? 0,
      maxStock: i.maxStock ?? 0,
      controlled: Boolean(i.controlled),
      coldChain: Boolean(i.coldChain),
      supplierId: i.supplierId ?? '',
      active: i.active !== false,
    }));
  });

export const getDashboard = publicFn({ method: 'GET', description: 'KPIs, alerts and recent movements for one location' })
  .validator(base)
  .handler(async ({ data }) => {
    const { staff, loc, locs } = await requireStaff(data.token, { loc: data.loc });
    const st = await getSettings();
    const [pk, items, boxes, reqs, log] = await Promise.all([
      zite.packages.findAll({ filters: { locationId: loc!.id, status: { in: ['active', 'recalled', 'boxed'] } }, limit: 2000 }),
      zite.items.findAll({ filters: { active: true }, limit: 2000 }),
      zite.shipments.findAll({ filters: { status: 'sent' }, limit: 500 }),
      loc!.isCentral && staff.role !== 'viewer' ? zite.requests.findAll({ filters: { status: 'new' }, limit: 500 }) : Promise.resolve({ records: [] }),
      zite.auditLog.findAll({ filters: { locationId: loc!.id }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 8 }),
    ]);
    const active = pk.records.filter(p => p.status === 'active');
    const c = { active: 0, near: 0, critical: 0, expired: 0 };
    active.forEach(p => {
      const s = effStatus(p, st);
      if (s === 'expired') c.expired++;
      else {
        c.active++;
        if (s === 'near') c.near++;
        if (daysUntil(p.expiryDate) <= st.criticalDays) c.critical++;
      }
    });
    const low = items.records
      .map(i => ({ id: i.id, name: i.name ?? '', min: i.minStock ?? 0, have: active.filter(p => p.itemId === i.id && effStatus(p) !== 'expired').length }))
      .filter(i => i.min > 0 && i.have < i.min);
    const incoming = boxes.records.filter(b => b.toLocationId === loc!.id).length;
    const stale = boxes.records.filter(
      b => (b.toLocationId === loc!.id || b.fromLocationId === loc!.id) && b.sentAt && Date.now() - Date.parse(b.sentAt) > st.unconfirmedBoxDays * 864e5,
    ).length;
    return {
      ...c,
      recalled: pk.records.filter(p => p.status === 'recalled').length,
      low,
      incoming,
      stale,
      pendingRequests: reqs.records.length,
      boxed: pk.records.filter(p => p.status === 'boxed').length,
      recent: log.records.map(l => ({ id: l.id, type: l.type ?? '', summary: l.summary ?? '', staffName: l.staffName ?? '', createdAt: l.createdAt ?? '', to: locName(locs, l.toLocationId) })),
    };
  });

export const getStock = publicFn({ method: 'GET', description: 'Stock at a location grouped by drug and batch (FEFO ordered)' })
  .validator(base)
  .handler(async ({ data }) => {
    const { loc } = await requireStaff(data.token, { loc: data.loc });
    const st = await getSettings();
    const [pk, items] = await Promise.all([
      zite.packages.findAll({ filters: { locationId: loc!.id, status: { in: ['active', 'boxed', 'recalled'] } }, sort: [{ field: 'expiryDate', direction: 'asc' }], limit: 2000 }),
      itemsById(),
    ]);
    const groups = new Map<string, { itemId: string; itemName: string; category: string; minStock: number; batches: Map<string, { batchNumber: string; expiryDate: string; packages: ReturnType<typeof pkgView>[] }> }>();
    pk.records.forEach(p => {
      const it = items.get(p.itemId ?? '');
      const g = groups.get(p.itemId ?? '') ?? { itemId: p.itemId ?? '', itemName: it?.name ?? '—', category: it?.category ?? '', minStock: it?.minStock ?? 0, batches: new Map() };
      groups.set(g.itemId, g);
      const b = g.batches.get(p.batchNumber ?? '') ?? { batchNumber: p.batchNumber ?? '', expiryDate: p.expiryDate ?? '', packages: [] };
      g.batches.set(b.batchNumber, b);
      b.packages.push(pkgView(p, items, st));
    });
    return [...groups.values()]
      .map(g => {
        const batches = [...g.batches.values()].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
        const all = batches.flatMap(b => b.packages);
        const unitPrice = items.get(g.itemId)?.unitPrice ?? 0;
        return { ...g, batches, usable: all.filter(p => p.status === 'active' || p.status === 'near').length, total: all.length, value: Math.round(all.length * unitPrice) };
      })
      .sort((a, b) => a.itemName.localeCompare(b.itemName, 'fa'));
  });

export const receiveGoods = publicFn({ method: 'POST', description: 'Registers incoming packages of a batch and creates their QR serials' })
  .validator(
    base.extend({
      itemId: z.string().optional(),
      newItem: z.object({ name: z.string().min(2), category: z.string(), unit: z.string(), minStock: z.number().min(0), withdrawalDays: z.number().min(0), storage: z.string() }).optional(),
      batchNumber: z.string().min(1),
      expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      supplier: z.string().optional(),
      count: z.number().int().min(1).max(500),
    }),
  )
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { roles: MANAGERS, loc: data.loc });
    const batchNumber = normDigits(data.batchNumber).toUpperCase();
    if (data.expiryDate < todayIso()) throw new ZiteError('BAD_REQUEST', 'تاریخ انقضا گذشته است');
    let itemId = data.itemId;
    let itemName = '';
    if (data.newItem) {
      const created = await zite.items.create({ record: { ...data.newItem, active: true } });
      itemId = created.id;
      itemName = created.name ?? '';
    } else {
      const it = itemId ? await zite.items.findOne({ id: itemId }) : undefined;
      if (!it) throw new ZiteError('BAD_REQUEST', 'دارو را انتخاب کنید');
      if (it.active === false) throw new ZiteError('BAD_REQUEST', 'این دارو غیرفعال است');
      itemName = it.name ?? '';
    }
    let batch = await zite.batches.findOne({ filters: { itemId, batchNumber } });
    if (batch?.recalled) throw new ZiteError('CONFLICT', 'این بچ فراخوان شده و ورود آن مسدود است');
    if (batch && batch.expiryDate !== data.expiryDate) throw new ZiteError('CONFLICT', 'این بچ قبلاً با تاریخ انقضای دیگری ثبت شده است');
    if (!batch) batch = await zite.batches.create({ record: { itemId, batchNumber, expiryDate: data.expiryDate, supplier: data.supplier ?? '', recalled: false } });
    const created: Awaited<ReturnType<typeof zite.packages.bulkCreate>>['records'] = [];
    for (let i = 0; i < data.count; i += 100) {
      const n = Math.min(100, data.count - i);
      const r = await zite.packages.bulkCreate({
        records: Array.from({ length: n }, () => ({ itemId, batchId: batch!.id, batchNumber, expiryDate: data.expiryDate, locationId: loc!.id, status: 'active', recallFlag: false, publicId: newPublicId() })),
      });
      created.push(...r.records);
    }
    await logEvent(staff, { type: 'in', summary: `ورود ${data.count} بسته ${itemName} (بچ ${batchNumber})`, locationId: loc!.id, packages: created, text: `ورود به ${loc!.name}` });
    return {
      itemName,
      batchNumber,
      expiryDate: data.expiryDate,
      batchCode: await signCode(`B-${batch.id}`),
      serials: await Promise.all([...created].sort((a, b) => (a.serialNo ?? 0) - (b.serialNo ?? 0)).map(p => labelOf(p))),
    };
  });

export const lookupCode = publicFn({ method: 'GET', description: 'Looks up a scanned package, box or batch code with its history' })
  .validator(z.object({ token: z.string(), code: z.string() }))
  .handler(async ({ data }) => {
    const { locs, allowed, staff } = await requireStaff(data.token);
    const [items, st] = await Promise.all([itemsById(), getSettings()]);
    const raw = normDigits(data.code).trim();
    const code = await verifyCode(raw);
    const boxNo = parseBox(code);
    if (boxNo !== null) {
      const b = await zite.shipments.findOne({ filters: { boxNo } });
      if (!b) throw new ZiteError('NOT_FOUND', 'جعبه‌ای با این کد پیدا نشد');
      if (!seesAll(staff) && !allowed.some(l => l.id === b.fromLocationId || l.id === b.toLocationId)) throw new ZiteError('FORBIDDEN', 'به این جعبه دسترسی ندارید');
      const records = await fetchAll(offset => zite.packages.findAll({ filters: { shipmentId: b.id }, limit: 2000, offset }));
      return {
        kind: 'box' as const,
        box: { id: b.id, code: await signCode(boxCodeOf(b.boxNo)), status: b.status ?? 'pack', from: locName(locs, b.fromLocationId), to: locName(locs, b.toLocationId), sentAt: b.sentAt ?? '', receivedAt: b.receivedAt ?? '', packages: records.map(p => pkgView(p, items, st)) },
      };
    }
    if (code.startsWith('B-')) {
      // Batch QR carries the batch record id; a bare lot number is only accepted outside strict mode.
      const byId = await zite.batches.findOne({ id: code.slice(2) }).catch(() => undefined);
      const filters = byId ? { batchId: byId.id } : { batchNumber: code.slice(2).toUpperCase() };
      const bn = byId?.batchNumber ?? code.slice(2).toUpperCase();
      const records = await fetchAll(offset => zite.packages.findAll({ filters, limit: 2000, offset }));
      if (!records.length) throw new ZiteError('NOT_FOUND', 'بچی با این شماره پیدا نشد');
      const allowedIds = allowed.map(l => l.id);
      return {
        kind: 'batch' as const,
        batch: {
          batchNumber: bn,
          itemName: items.get(records[0].itemId ?? '')?.name ?? '—',
          expiryDate: records[0].expiryDate ?? '',
          recalled: records.some(r => r.recallFlag),
          packages: records.filter(p => seesAll(staff) || allowedIds.includes(p.locationId ?? '')).map(p => ({ ...pkgView(p, items, st), locationName: locName(locs, p.locationId) })),
        },
      };
    }
    if (!code.startsWith('PK-') && parseSerial(code) === null) throw new ZiteError('BAD_REQUEST', 'کد نامعتبر است');
    const p = await findBySerial(raw);
    if (!seesAll(staff) && !allowed.some(l => l.id === p.locationId)) throw new ZiteError('FORBIDDEN', 'این بسته در محل‌های مجاز شما نیست');
    const ev = await zite.packageEvents.findAll({ filters: { packageId: p.id }, sort: [{ field: 'createdAt', direction: 'asc' }], limit: 200 });
    const loc = locs.find(l => l.id === p.locationId);
    const transferTargets = loc ? groupOf(loc, locs).filter(l => l.id !== loc.id && l.active).map(l => ({ id: l.id, name: l.name })) : [];
    return {
      kind: 'package' as const,
      pkg: { ...pkgView(p, items, st), locationName: locName(locs, p.locationId), transferTargets, inMyLocations: allowed.some(l => l.id === p.locationId) },
      history: ev.records.map(e => ({ id: e.id, text: e.text ?? '', staffName: e.staffName ?? '', createdAt: e.createdAt ?? '', location: locName(locs, e.locationId) })),
    };
  });

export const checkForUse = publicFn({ method: 'GET', description: 'Validates that a scanned package can be consumed or shipped at a location' })
  .validator(base.extend({ code: z.string() }))
  .handler(async ({ data }) => {
    await requireStaff(data.token, { roles: WRITERS, loc: data.loc });
    const st = await getSettings();
    const p = await findBySerial(data.code);
    if (p.locationId !== data.loc) throw new ZiteError('CONFLICT', 'این بسته در این محل نیست');
    if (p.status === 'recalled' || p.recallFlag) throw new ZiteError('CONFLICT', 'این بسته فراخوان شده و مسدود است');
    if (p.status !== 'active') throw new ZiteError('CONFLICT', 'این بسته قابل خروج نیست');
    if (effStatus(p, st) === 'expired') throw new ZiteError('CONFLICT', 'بسته منقضی است و قابل مصرف نیست');
    return pkgView(p, await itemsById(), st);
  });

export const consumePackages = publicFn({ method: 'POST', description: 'Records internal consumption of whole packages' })
  .validator(
    base.extend({
      packageIds: z.array(z.string()).min(1).max(200),
      confirmWithdrawal: z.boolean(),
      usedFor: z.string().trim().min(2, { error: 'مقصد مصرف را بنویسید' }).max(120),
      geo: z
        .object({
          lat: z.number().nullable().optional(),
          lng: z.number().nullable().optional(),
          accuracy: z.number().nullable().optional(),
          at: z.string().nullable().optional(),
          exceptionReason: z.string().max(300).nullable().optional(),
        })
        .optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { roles: WRITERS, loc: data.loc });
    const st = await getSettings();
    // Geofence first: a rejected operation must leave no trace on the packages.
    const geo = await enforceOperationGeo({ settings: st, role: staff.role, op: 'use', locationId: loc!.id, input: data.geo as GeoInput | undefined });
    const ids = [...new Set(data.packageIds)];
    const [found, items] = await Promise.all([Promise.all(ids.map(id => zite.packages.findOne({ id }))), itemsById()]);
    const records = found.filter((p): p is NonNullable<typeof p> => Boolean(p));
    if (records.length !== ids.length) throw new ZiteError('BAD_REQUEST', 'برخی بسته‌ها پیدا نشدند');
    for (const p of records) {
      if (p.locationId !== loc!.id) throw new ZiteError('CONFLICT', `بسته ${serialOf(p.serialNo)} در این محل نیست`);
      nextStatus({ ...p, serialNo: serialOf(p.serialNo) }, 'consume', 'قابل مصرف نیست');
    }
    const w = [...new Set(records.map(p => items.get(p.itemId ?? '')).filter(i => (i?.withdrawalDays ?? 0) > 0).map(i => `${i!.name} (${i!.withdrawalDays} روز)`))];
    if (w.length && !data.confirmWithdrawal) throw new ZiteError('BAD_REQUEST', 'تایید دوره منع مصرف لازم است');
    // Claim each package (atomic on PostgreSQL) so one package can't be consumed twice by two people.
    for (const p of records) await claimPackage(p.id, 'active', { status: 'used', usedFor: data.usedFor });
    await logEvent(staff, {
      type: 'use',
      summary: `مصرف داخلی ${records.length} بسته در ${loc!.name} برای «${data.usedFor}»${w.length ? ` · منع مصرف: ${w.join('، ')}` : ''}`,
      locationId: loc!.id,
      packages: records,
      text: `مصرف داخلی در ${loc!.name} برای «${data.usedFor}»${w.length ? ` · دوره منع مصرف تایید شد` : ''}`,
      geo,
    });
    return { count: records.length };
  });

export const disposePackage = publicFn({ method: 'POST', description: 'Disposes an expired or damaged package with a reason' })
  .validator(base.extend({ packageId: z.string(), reason: z.string().min(1), note: z.string().optional() }))
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { roles: MANAGERS, loc: data.loc });
    const st = await getSettings();
    if (st.disposeNeedsApproval && staff.role !== 'admin') {
      throw new ZiteError('FORBIDDEN', 'ثبت معدوم‌سازی نیازمند تایید مدیر است؛ با مدیر سیستم تماس بگیرید.');
    }
    const p = await zite.packages.findOne({ id: data.packageId });
    if (!p || p.locationId !== loc!.id) throw new ZiteError('CONFLICT', 'این بسته قابل معدوم‌سازی نیست');
    await claimPackage(p.id, p.status ?? 'active', { status: nextStatus({ ...p, serialNo: serialOf(p.serialNo) }, 'dispose', 'قابل معدوم‌سازی نیست') });
    const why = `${data.reason}${data.note ? ` — ${data.note}` : ''}`;
    await logEvent(staff, { type: 'dispose', summary: `معدوم‌سازی ${serialOf(p.serialNo)} (${why})`, locationId: loc!.id, packages: [p], text: `معدوم‌سازی: ${why}` });
    return { ok: true };
  });

export const transferPackage = publicFn({ method: 'POST', description: 'Moves a package between storage spots of the same warehouse' })
  .validator(base.extend({ packageId: z.string(), to: z.string() }))
  .handler(async ({ data }) => {
    const { staff, loc, locs } = await requireStaff(data.token, { roles: WRITERS, loc: data.loc });
    const p = await zite.packages.findOne({ id: data.packageId });
    if (!p || p.locationId !== loc!.id || !['active', 'recalled'].includes(p.status ?? '')) throw new ZiteError('CONFLICT', 'این بسته قابل انتقال نیست');
    const target = groupOf(loc!, locs).find(l => l.id === data.to && l.id !== loc!.id);
    if (!target) throw new ZiteError('BAD_REQUEST', 'مقصد انتقال داخلی نامعتبر است');
    await claimPackage(p.id, p.status ?? 'active', { locationId: target.id });
    await logEvent(staff, { type: 'move', summary: `انتقال ${serialOf(p.serialNo)} از ${loc!.name} به ${target.name}`, locationId: loc!.id, toLocationId: target.id, packages: [p] });
    return { ok: true };
  });

export const recallBatch = publicFn({ method: 'POST', description: 'Recalls a whole batch across every location' })
  .validator(z.object({ token: z.string(), packageId: z.string(), reason: z.string().min(2) }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { roles: MANAGERS });
    const p = await zite.packages.findOne({ id: data.packageId });
    if (!p?.batchId) throw new ZiteError('NOT_FOUND', 'بسته پیدا نشد');
    const batch = await zite.batches.findOne({ id: p.batchId });
    if (batch?.recalled) throw new ZiteError('CONFLICT', 'این بچ قبلاً فراخوان شده است');
    const records = await fetchAll(offset => zite.packages.findAll({ filters: { batchId: p.batchId }, limit: 2000, offset }));
    const act = records.filter(r => r.status === 'active' && canTransition(r, 'recall'));
    // Used/disposed packages keep their status but get the flag too, for traceability.
    const rest = records.filter(r => r.status !== 'active');
    // Mark the batch first so new consumption checks see it, then claim each active package with
    // compare-and-set; one consumed meanwhile keeps its status but still gets the recall flag.
    await zite.batches.update({ id: p.batchId, record: { recalled: true } });
    await Promise.all([
      ...act.map(r =>
        claimPackage(r.id, 'active', { status: 'recalled', recallFlag: true }).catch(() => zite.packages.update({ id: r.id, record: { recallFlag: true } })),
      ),
      updatePackages(rest.map(r => r.id), { recallFlag: true }),
    ]);
    const item = await zite.items.findOne({ id: p.itemId });
    await zite.recalls.create({ record: { batchNumber: p.batchNumber, batchId: p.batchId, itemId: p.itemId, reason: data.reason, staffName: staff.name, packageCount: records.length } });
    await logEvent(staff, { type: 'recall', summary: `فراخوان بچ ${p.batchNumber} (${item?.name ?? ''}) — ${records.length} بسته — ${data.reason}`, locationId: p.locationId, packages: records, text: `فراخوان بچ: ${data.reason}` });
    return { count: records.length };
  });

