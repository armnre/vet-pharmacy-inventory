import { z } from 'zod';
import { purgeVideosBefore, videoBytesUsed, videoQuotaBytes } from './videos.server';
import { ensureMediaCapacity, notifyMediaGuard, readMedia, storeMedia } from './media.server';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { MANAGERS, WRITERS, groupOf, locName, requireStaff, seesAll } from './auth.server';
import { canTransition } from './package-state';
import { signCode, verifyCode } from './qr.server';
import { claimPackage, fetchAll, findBySerial, itemsById, logEvent, nextStatus, parseBox, parseSerial, updatePackages } from './inventory.server';
import { getSettings } from './settings.server';
import { receiveLine } from './receive.server';
import { enforceOperationGeo } from './geo.server';
import type { GeoInput } from './geo';
import { boxCodeOf, effStatus, serialOf, type AppSettings } from './constants';
import { isoPlusDays, normDigits, todayIso } from './jalali';
import { hasCode, inTransaction } from './tx.server';

const base = z.object({ token: z.string(), loc: z.string() });

type ItemLite = { name?: string; withdrawalDays?: number; manufacturerId?: string };
export type Parties = { makers: Map<string, string>; suppliers: Map<string, string>; batches: Map<string, { supplierId?: string; supplier?: string }> };
const noParties: Parties = { makers: new Map(), suppliers: new Map(), batches: new Map() };
const pkgView = (p: Awaited<ReturnType<typeof findBySerial>>, items: Map<string, ItemLite>, st?: Pick<AppSettings, 'nearDays'>, parties: Parties = noParties) => {
  const it = items.get(p.itemId ?? '');
  const b = p.batchId ? parties.batches.get(p.batchId) : undefined;
  const manufacturerId = it?.manufacturerId ?? '';
  const supplierId = b?.supplierId ?? '';
  return {
    id: p.id,
    serialNo: p.serialNo ?? 0,
    serial: serialOf(p.serialNo),
    itemId: p.itemId ?? '',
    itemName: it?.name ?? '—',
    withdrawalDays: it?.withdrawalDays ?? 0,
    manufacturerId,
    manufacturer: manufacturerId ? (parties.makers.get(manufacturerId) ?? '') : '',
    supplierId,
    supplier: (supplierId ? (parties.suppliers.get(supplierId) ?? '') : '') || b?.supplier || '',
    batchNumber: p.batchNumber ?? '',
    expiryDate: p.expiryDate ?? '',
    locationId: p.locationId ?? '',
    status: effStatus(p, st),
    recallFlag: Boolean(p.recallFlag),
  };
};
export type PkgView = ReturnType<typeof pkgView>;

async function loadParties(): Promise<Parties> {
  const [mk, sp, bt] = await Promise.all([
    fetchAll(offset => zite.manufacturers.findAll({ limit: 1000, offset })),
    fetchAll(offset => zite.suppliers.findAll({ limit: 1000, offset })),
    fetchAll(offset => zite.batches.findAll({ limit: 2000, offset })),
  ]);
  return {
    makers: new Map(mk.map(m => [m.id, m.name ?? ''])),
    suppliers: new Map(sp.map(s => [s.id, s.name ?? ''])),
    batches: new Map(bt.map(b => [b.id, { supplierId: b.supplierId ?? '', supplier: b.supplier ?? '' }])),
  };
}

export const getCatalog = publicFn({ method: 'GET', description: 'Lists active drug items for pickers' })
  .validator(z.object({ token: z.string() }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token);
    // Prices only for admin and keeper.
    const seesPrice = staff.role === 'admin' || staff.role === 'keeper';
    const records = await fetchAll(offset => zite.items.findAll({ sort: [{ field: 'name', direction: 'asc' }], limit: 2000, offset }));
    return records.map(i => ({
      id: i.id,
      name: i.name ?? '',
      category: i.category ?? '',
      unit: i.unit ?? '',
      minStock: i.minStock ?? 0,
      storage: i.storage ?? '',
      withdrawalDays: i.withdrawalDays ?? 0,
      unitPrice: seesPrice ? (i.unitPrice ?? 0) : undefined,
      reorderPoint: i.reorderPoint ?? 0,
      reorderQty: i.reorderQty ?? 0,
      maxStock: i.maxStock ?? 0,
      supplierId: i.supplierId ?? '',
      manufacturerId: i.manufacturerId ?? '',
      form: i.form ?? '',
      strength: i.strength ?? '',
      active: i.active !== false,
    }));
  });

export const getDashboard = publicFn({ method: 'GET', description: 'KPIs, alerts and recent movements for one location' })
  .validator(base)
  .handler(async ({ data }) => {
    const { staff, loc, locs } = await requireStaff(data.token, { loc: data.loc });
    const st = await getSettings();
    const today = todayIso();
    // Counted in SQL over every package at this location (no 2000-row cut-off).
    const [kpi, lowRows, boxes, reqs, log] = await Promise.all([
      zite.sql({
        query: `SELECT
            count(*) FILTER (WHERE "status" = 'active' AND ("expiryDate" IS NULL OR "expiryDate" >= $2))::int AS active,
            count(*) FILTER (WHERE "status" = 'active' AND "expiryDate" IS NOT NULL AND "expiryDate" < $2)::int AS expired,
            count(*) FILTER (WHERE "status" = 'active' AND "expiryDate" >= $2 AND "expiryDate" <= $3)::int AS near,
            count(*) FILTER (WHERE "status" = 'active' AND "expiryDate" >= $2 AND "expiryDate" <= $4)::int AS critical,
            count(*) FILTER (WHERE "status" = 'recalled')::int AS recalled,
            count(*) FILTER (WHERE "status" = 'boxed')::int AS boxed
          FROM "Packages" WHERE "locationId" = $1`,
        params: [loc!.id, today, isoPlusDays(st.nearDays), isoPlusDays(st.criticalDays)],
      }),
      zite.sql({
        query: `SELECT i."id", i."name", i."minStock"::int AS min, count(p."id")::int AS have
          FROM "Items" i
          LEFT JOIN "Packages" p ON p."itemId" = i."id" AND p."locationId" = $1 AND p."status" = 'active' AND (p."expiryDate" IS NULL OR p."expiryDate" >= $2)
          WHERE i."active" = true AND i."minStock" > 0
          GROUP BY i."id", i."name", i."minStock"
          HAVING count(p."id") < i."minStock"
          ORDER BY i."name"`,
        params: [loc!.id, today],
      }),
      zite.shipments.findAll({ filters: { status: 'sent', toLocationId: loc!.id }, limit: 500 }),
      staff.role !== 'viewer' ? zite.sql({ query: `SELECT count(*)::int AS n FROM "Requests" WHERE "status" IN ('new', 'ok') AND ("toLocationId" = $1 OR ("toLocationId" IS NULL AND $2))`, params: [loc!.id, loc!.isCentral] }) : Promise.resolve({ rows: [{ n: 0 }] }),
      zite.auditLog.findAll({ filters: { locationId: loc!.id }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 8 }),
    ]);
    const k = (kpi.rows[0] ?? {}) as Record<string, number | string | undefined>;
    const n = (key: string) => Number(k[key] ?? 0);
    const manager = (MANAGERS as readonly string[]).includes(staff.role);
    const [sentOut, reqSplit, mineReq, outOfRange, items] = await Promise.all([
      zite.sql({
      query: `SELECT count(*)::int AS n FROM "Shipments" WHERE "status" = 'sent' AND ("toLocationId" = $1 OR "fromLocationId" = $1) AND "sentAt" IS NOT NULL AND "sentAt" < $2`,
      params: [loc!.id, new Date(Date.now() - st.unconfirmedBoxDays * 864e5).toISOString()],
      }),
      // Requests addressed to this location, split into "to decide" and "to prepare" (managers only).
      manager
        ? zite.sql({ query: `SELECT count(*) FILTER (WHERE "status" = 'new')::int AS decide, count(*) FILTER (WHERE "status" = 'ok')::int AS prepare FROM "Requests" WHERE "toLocationId" = $1 OR ("toLocationId" IS NULL AND $2)`, params: [loc!.id, loc!.isCentral] })
        : Promise.resolve({ rows: [{ decide: 0, prepare: 0 }] }),
      // The signed-in user's own latest requests (anyone who can request).
      staff.role !== 'viewer'
        ? zite.sql({ query: `SELECT "id", "requestNo"::int AS no, "itemId", "quantity"::int AS quantity, "status", "createdAt" FROM "Requests" WHERE "staffId" = $1 ORDER BY "createdAt" DESC LIMIT 5`, params: [staff.id] })
        : Promise.resolve({ rows: [] }),
      // Usages recorded outside their geofence today (Tehran date), admin only.
      staff.role === 'admin'
        ? zite.sql({ query: `SELECT count(*)::int AS n FROM "Usages" WHERE "insideFlag" = false AND ("createdAt" AT TIME ZONE 'Asia/Tehran')::date = $1::date`, params: [today] })
        : Promise.resolve({ rows: [{ n: 0 }] }),
      itemsById(),
    ]);
    const split = (reqSplit.rows[0] ?? {}) as { decide?: number; prepare?: number };
    return {
      active: n('active'),
      near: n('near'),
      critical: n('critical'),
      expired: n('expired'),
      recalled: n('recalled'),
      low: (lowRows.rows as { id: string; name?: string; min?: number; have?: number }[]).map(r => ({ id: r.id, name: r.name ?? '', min: Number(r.min ?? 0), have: Number(r.have ?? 0) })),
      incoming: boxes.records.length,
      stale: Number((sentOut.rows[0] as { n?: number } | undefined)?.n ?? 0),
      pendingRequests: Number((reqs.rows[0] as { n?: number } | undefined)?.n ?? 0),
      boxed: n('boxed'),
      toDecide: Number(split.decide ?? 0),
      toPrepare: Number(split.prepare ?? 0),
      outOfRangeToday: Number((outOfRange.rows[0] as { n?: number } | undefined)?.n ?? 0),
      incomingBoxes: boxes.records.slice(0, 5).map(b => ({ id: b.id, code: boxCodeOf(b.boxNo ?? undefined), from: locName(locs, b.fromLocationId), sentAt: b.sentAt ?? '' })),
      myRequests: (mineReq.rows as { id: string; no?: number; itemId?: string; quantity?: number; status?: string; createdAt?: string }[]).map(r => ({ id: r.id, no: Number(r.no ?? 0), itemName: items.get(r.itemId ?? '')?.name ?? '—', quantity: Number(r.quantity ?? 0), status: r.status ?? 'new', createdAt: String(r.createdAt ?? '') })),
      recent: log.records.map(l => ({ id: l.id, type: l.type ?? '', summary: l.summary ?? '', staffName: l.staffName ?? '', createdAt: l.createdAt ?? '', to: locName(locs, l.toLocationId) })),
    };
  });

export const getStock = publicFn({ method: 'GET', description: 'Stock at a location grouped by drug and batch (FEFO ordered), filterable by manufacturer and supplier' })
  .validator(base.extend({ manufacturerId: z.string().optional(), supplierId: z.string().optional() }))
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { loc: data.loc });
    const seesPrice = staff.role === 'admin' || staff.role === 'keeper';
    const st = await getSettings();
    const [pk, items, parties] = await Promise.all([
      fetchAll(offset => zite.packages.findAll({ filters: { locationId: loc!.id, status: { in: ['active', 'boxed', 'recalled'] } }, sort: [{ field: 'expiryDate', direction: 'asc' }], limit: 2000, offset })),
      itemsById(),
      loadParties(),
    ]);
    type StockBatch = { batchNumber: string; expiryDate: string; supplierId: string; supplier: string; packages: ReturnType<typeof pkgView>[] };
    type StockGroup = { itemId: string; itemName: string; category: string; minStock: number; manufacturerId: string; manufacturer: string; batches: Map<string, StockBatch> };
    const groups = new Map<string, StockGroup>();
    pk.forEach(p => {
      const it = items.get(p.itemId ?? '');
      const manufacturerId = it?.manufacturerId ?? '';
      if (data.manufacturerId && manufacturerId !== data.manufacturerId) return;
      const batchRecord = p.batchId ? parties.batches.get(p.batchId) : undefined;
      const bsupId = batchRecord?.supplierId ?? '';
      const bsupName = (bsupId ? (parties.suppliers.get(bsupId) ?? '') : '') || batchRecord?.supplier || '';
      if (data.supplierId && bsupId !== data.supplierId) return;
      const g = groups.get(p.itemId ?? '') ?? { itemId: p.itemId ?? '', itemName: it?.name ?? '—', category: it?.category ?? '', minStock: it?.minStock ?? 0, manufacturerId, manufacturer: manufacturerId ? (parties.makers.get(manufacturerId) ?? '') : '', batches: new Map() };
      groups.set(g.itemId, g);
      const b = g.batches.get(p.batchNumber ?? '') ?? { batchNumber: p.batchNumber ?? '', expiryDate: p.expiryDate ?? '', supplierId: bsupId, supplier: bsupName, packages: [] };
      g.batches.set(p.batchNumber, b);
      b.packages.push(pkgView(p, items, st, parties));
    });
    return [...groups.values()]
      .map(g => {
        const batches = [...g.batches.values()].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
        const all = batches.flatMap(b => b.packages);
        const unitPrice = seesPrice ? (items.get(g.itemId)?.unitPrice ?? 0) : 0;
        return { ...g, batches, usable: all.filter(p => p.status === 'active' || p.status === 'near').length, total: all.length, value: Math.round(all.length * unitPrice) };
      })
      .sort((a, b) => a.itemName.localeCompare(b.itemName, 'fa'));
  });

export const receiveGoods = publicFn({ method: 'POST', description: 'Registers incoming packages of a batch and creates their QR serials' })
  .validator(
    base.extend({
      itemId: z.string().optional(),
      newItem: z
        .object({
          name: z.string().min(2), category: z.string(), unit: z.string(), minStock: z.number().min(0), withdrawalDays: z.number().min(0), storage: z.string(),
          manufacturerId: z.string().optional(), supplierId: z.string().optional(),
          form: z.string().max(80).optional(), strength: z.string().max(80).optional(),
        })
        .optional(),
      batchNumber: z.string().min(1),
      expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      supplier: z.string().optional(),
      supplierId: z.string().optional(),
      count: z.number().int().min(1).max(500),
    }),
  )
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { perm: 'receive-goods', roles: MANAGERS, loc: data.loc });
    return receiveLine(staff, loc!, data);
  });

export const lookupCode = publicFn({ method: 'GET', description: 'Looks up a scanned package, box or batch code with its history' })
  .validator(z.object({ token: z.string(), code: z.string() }))
  .handler(async ({ data }) => {
    const { locs, allowed, staff } = await requireStaff(data.token);
    const [items, st, parties] = await Promise.all([itemsById(), getSettings(), loadParties()]);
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
        box: { id: b.id, code: await signCode(boxCodeOf(b.boxNo)), status: b.status ?? 'pack', from: locName(locs, b.fromLocationId), to: locName(locs, b.toLocationId), sentAt: b.sentAt ?? '', receivedAt: b.receivedAt ?? '', packages: records.map(p => pkgView(p, items, st, parties)) },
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
          packages: records.filter(p => seesAll(staff) || allowedIds.includes(p.locationId ?? '')).map(p => ({ ...pkgView(p, items, st, parties), locationName: locName(locs, p.locationId) })),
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
      pkg: { ...pkgView(p, items, st, parties), locationName: locName(locs, p.locationId), transferTargets, inMyLocations: allowed.some(l => l.id === p.locationId) },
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
    const [items, parties] = await Promise.all([itemsById(), loadParties()]);
    return pkgView(p, items, st, parties);
  });

const geoShape = z
  .object({
    lat: z.number().nullable().optional(),
    lng: z.number().nullable().optional(),
    accuracy: z.number().nullable().optional(),
    at: z.string().nullable().optional(),
    exceptionReason: z.string().max(300).nullable().optional(),
  })
  .optional();

/** C5: the recorded video may travel with the consumption in the same request (required mode) or be attached right after. */
const videoShape = z.object({ name: z.string().max(200), data: z.string().max(17_000_000), durationSec: z.number().min(0).max(120) }).optional();

/** Step 1 of «ثبت مصرف»: tells the operator up front whether consumption is open where they stand. Writes nothing. */
export const checkUseGeo = publicFn({ method: 'POST', description: 'Checks whether consumption is allowed at the current position before scanning' })
  .validator(base.extend({ geo: geoShape }))
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { roles: WRITERS, loc: data.loc });
    if (!staff.canConsume) return { ok: false, message: `نقش «${staff.roleTitle}» اجازهٔ ثبت مصرف ندارد` };
    try {
      const g = await enforceOperationGeo({ settings: await getSettings(), role: staff.role, customRoleId: staff.customRoleId, geoRequired: staff.geoRequired, op: 'use', locationId: loc!.id, input: data.geo as GeoInput | undefined });
      return { ok: true, message: g?.insideFlag === false ? 'خارج از محدوده هستید؛ مصرف ثبت و علامت‌گذاری می‌شود' : 'مصرف در این محل باز است' };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : 'خطا در بررسی موقعیت' };
    }
  });

export const consumePackages = publicFn({ method: 'POST', description: 'Records consumption of whole packages: where, by whom, why' })
  .validator(
    base.extend({
      packageIds: z.array(z.string()).min(1).max(200),
      confirmWithdrawal: z.boolean(),
      usedFor: z.string().trim().min(2, { error: 'محل/دام مصرف را بنویسید' }).max(120),
      consumer: z.string().trim().min(2, { error: 'مصرف‌کننده را مشخص کنید' }).max(120),
      reason: z.string().trim().min(2, { error: 'علت مصرف را بنویسید' }).max(120),
      note: z.string().trim().max(500).optional(),
      video: videoShape,
      geo: geoShape,
    }),
  )
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { roles: WRITERS, loc: data.loc });
    if (!staff.canConsume) throw new ZiteError('FORBIDDEN', `نقش «${staff.roleTitle}» اجازهٔ ثبت مصرف ندارد`);
    const st = await getSettings();
    // C5: when the admin made the video mandatory the whole operation is refused, before touching any package.
    if (st.videoRequired && !data.video) throw new ZiteError('BAD_REQUEST', 'با تنظیم فعلی، ثبت مصرف بدون فیلم مجاز نیست');
    // Geofence first: a rejected operation must leave no trace on the packages.
    const geo = await enforceOperationGeo({ settings: st, role: staff.role, customRoleId: staff.customRoleId, geoRequired: staff.geoRequired, op: 'use', locationId: loc!.id, input: data.geo as GeoInput | undefined });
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
    const names = [...new Set(records.map(p => items.get(p.itemId ?? '')?.name ?? '—'))].join('، ');
    const who = `${data.consumer} · علت: ${data.reason}`;
    // Validate the video (format, size, duration, storage quota) before the transaction so a bad video never claims a package.
    const prepared = data.video ? await prepareVideo(st, data.video) : null;
    // One transaction (PostgreSQL): the package claims, the history rows and the usage record all land, or none do.
    const usage = await inTransaction(async () => {
    // Claim each package (atomic compare-and-set) so one package can't be consumed twice by two people.
    for (const p of records) await claimPackage(p.id, 'active', { status: 'used', usedFor: data.usedFor });
    const log = await logEvent(staff, {
      type: 'use',
      summary: `ثبت مصرف ${records.length} بسته (${names}) در ${loc!.name} برای «${data.usedFor}» · ${who}${w.length ? ` · منع مصرف: ${w.join('، ')}` : ''}`,
      locationId: loc!.id,
      packages: records,
      text: `مصرف در ${loc!.name} برای «${data.usedFor}» · ${who}${w.length ? ' · دوره منع مصرف تایید شد' : ''}`,
      geo,
    });
    const created = await zite.usages.create({
      record: {
        summary: `${records.length} بسته ${names}`,
        locationId: loc!.id,
        staffId: staff.id,
        staffName: staff.name,
        roleTitle: staff.roleTitle,
        consumer: data.consumer,
        reason: data.reason,
        usedFor: data.usedFor,
        packageCount: records.length,
        packageIds: JSON.stringify(records.map(p => p.id)),
        note: data.note || null,
        hasVideo: Boolean(prepared),
        insideFlag: geo?.insideFlag ?? null,
        auditLogId: log.id,
      },
    });
    if (prepared) await saveUsageVideo(prepared, created.id);
    return created;
    });
    return { count: records.length, usageId: usage.id, hasVideo: Boolean(prepared) };
  });

const VIDEO_RE = /^data:(video\/(?:webm|mp4|quicktime))(?:;[^,]*)?;base64,/;
const MAX_VIDEO_BYTES = 12 * 1024 * 1024;
type PreparedVideo = { name: string; mimeType: string; size: number; durationSec: number; data: string };

/** Validates a recorded video of «ثبت مصرف» (format, size, duration) and guards the storage quota; throws ZiteError. */
async function prepareVideo(st: AppSettings, v: { name: string; data: string; durationSec: number }): Promise<PreparedVideo> {
  const m = v.data.match(VIDEO_RE);
  if (!m) throw new ZiteError('BAD_REQUEST', 'فرمت فیلم پشتیبانی نمی‌شود');
  const b64 = v.data.slice(m[0].length);
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  const size = Math.floor((b64.length * 3) / 4) - pad;
  if (size > MAX_VIDEO_BYTES) throw new ZiteError('BAD_REQUEST', 'حجم فیلم زیاد است؛ کوتاه‌تر ضبط کنید');
  if (v.durationSec > st.videoMaxSec + 2) throw new ZiteError('BAD_REQUEST', `فیلم حداکثر ${st.videoMaxSec} ثانیه مجاز است`);
  const quota = videoQuotaBytes();
  if ((await videoBytesUsed()) + size > quota) {
    // disk guard: make room by dropping videos past their keep period, then refuse if still full
    await purgeVideosBefore(new Date(Date.now() - st.videoKeepDays * 86_400_000).toISOString());
    if ((await videoBytesUsed()) + size > quota) {
      await notifyMediaGuard('quota', `سهمیهٔ ویدئو (${Math.round(quota / 1048576)} مگابایت) پر است؛ ثبت فیلم مصرف رد شد.`);
      console.error(`video quota reached: ${Math.round(quota / 1048576)} MB`);
      throw new ZiteError('CONFLICT', st.videoRequired
        ? 'فضای ذخیره‌ی فیلم پر است و با تنظیم فعلی ثبت مصرف بدون فیلم مجاز نیست. به مدیر اطلاع دهید تا فیلم‌های قدیمی پاک شوند.'
        : 'فضای ذخیره‌ی فیلم پر است؛ مصرف بدون فیلم ثبت شد. به مدیر اطلاع دهید تا فیلم‌های قدیمی پاک شوند.');
    }
  }
  await ensureMediaCapacity({ video: false, size });
  return { name: v.name.slice(0, 200), mimeType: m[1], size, durationSec: Math.round(v.durationSec), data: v.data };
}

/** Persists a validated video: file on disk when UPLOAD_DIR is set, otherwise the data URL in the DB row (fallback). */
async function saveUsageVideo(prepared: PreparedVideo, usageId: string) {
  const stored = await storeMedia('usage_video', prepared.data, prepared.mimeType);
  await zite.usageVideos.create({
    record: {
      usageId,
      name: prepared.name,
      mimeType: prepared.mimeType,
      size: prepared.size,
      durationSec: prepared.durationSec,
      data: stored.data,
      storage: stored.storage,
      path: stored.path,
      sha256: stored.sha256,
    },
  });
}

/** Optional short video of opening / pouring / giving the drug, attached to a consumption record by its author. */
export const attachUsageVideo = publicFn({ method: 'POST', description: 'Attaches an optional short video to a consumption record' })
  .validator(base.extend({ usageId: z.string(), name: z.string().max(200), data: z.string().max(17_000_000), durationSec: z.number().min(0).max(120) }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'consume', roles: WRITERS, loc: data.loc });
    const st = await getSettings();
    const u = await zite.usages.findOne({ id: data.usageId });
    if (!u || u.staffId !== staff.id) throw new ZiteError('NOT_FOUND', 'رکورد مصرف پیدا نشد');
    const prepared = await prepareVideo(st, data);
    await saveUsageVideo(prepared, u.id);
    await zite.usages.update({ id: u.id, record: { hasVideo: true } });
    return { ok: true };
  });

/** Consumption records for reports: where, who, why, and whether a video exists. */
export const listUsages = publicFn({ method: 'GET', description: 'Lists consumption records with consumer, reason and video flag' })
  .validator(z.object({ token: z.string(), loc: z.string().optional(), from: z.string().optional(), to: z.string().optional() }))
  .handler(async ({ data }) => {
    const { allowed, locs } = await requireStaff(data.token);
    const ids = data.loc ? allowed.filter(l => l.id === data.loc).map(l => l.id) : allowed.map(l => l.id);
    if (!ids.length) return [];
    const { rows } = await zite.sql({
      query: `SELECT "id", "summary", "locationId", "staffName", "roleTitle", "consumer", "reason", "usedFor", "packageCount", "note", "hasVideo", "insideFlag", "createdAt" FROM "Usages" WHERE "locationId" = ANY($1) AND ($2::text IS NULL OR "createdAt" >= $2::timestamptz) AND ($3::text IS NULL OR "createdAt" < ($3::date + 1)) ORDER BY "createdAt" DESC LIMIT 1000`,
      params: [ids, data.from || null, data.to || null],
    });
    return (rows as { id: string; summary: string | null; locationId: string; staffName: string | null; roleTitle: string | null; consumer: string | null; reason: string | null; usedFor: string | null; packageCount: number | null; note: string | null; hasVideo: boolean | null; insideFlag: boolean | null; createdAt: string }[]).map(r => ({
      id: r.id,
      summary: r.summary ?? '',
      location: locName(locs, r.locationId),
      staffName: r.staffName ?? '',
      roleTitle: r.roleTitle ?? '',
      consumer: r.consumer ?? '',
      reason: r.reason ?? '',
      usedFor: r.usedFor ?? '',
      packageCount: r.packageCount ?? 0,
      note: r.note ?? '',
      hasVideo: Boolean(r.hasVideo),
      outside: r.insideFlag === false,
      createdAt: String(r.createdAt),
    }));
  });

/** Streams back a consumption video to people who can see that location. */
export const getUsageVideo = publicFn({ method: 'GET', description: 'Returns the video of a consumption record' })
  .validator(z.object({ token: z.string(), usageId: z.string() }))
  .handler(async ({ data }) => {
    const { allowed } = await requireStaff(data.token);
    const u = await zite.usages.findOne({ id: data.usageId });
    if (!u || !allowed.some(l => l.id === u.locationId)) throw new ZiteError('NOT_FOUND', 'فیلم پیدا نشد');
    const v = await zite.usageVideos.findOne({ filters: { usageId: u.id } });
    if (!v) throw new ZiteError('NOT_FOUND', 'فیلم پیدا نشد یا پس از مدت نگهداری پاک شده');
    const stored = await readMedia(v);
    if (!stored) throw new ZiteError('NOT_FOUND', 'فیلم پیدا نشد یا پس از مدت نگهداری پاک شده');
    const mimeType = v.mimeType ?? stored.mimeType;
    return {
      name: v.name ?? 'video',
      mimeType,
      data: v.data ?? `data:${mimeType};base64,${stored.bytes.toString('base64')}`,
      size: v.size ?? stored.bytes.length,
    };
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
        claimPackage(r.id, 'active', { status: 'recalled', recallFlag: true }).catch(err => {
          // Only "someone changed it first" is expected (e.g. consumed meanwhile): keep its status, still flag it.
          if (!hasCode(err, 'CONFLICT')) throw err;
          return zite.packages.update({ id: r.id, record: { recallFlag: true } });
        }),
      ),
      updatePackages(rest.map(r => r.id), { recallFlag: true }),
    ]);
    const item = await zite.items.findOne({ id: p.itemId });
    await zite.recalls.create({ record: { batchNumber: p.batchNumber, batchId: p.batchId, itemId: p.itemId, reason: data.reason, staffName: staff.name, packageCount: records.length } });
    await logEvent(staff, { type: 'recall', summary: `فراخوان بچ ${p.batchNumber} (${item?.name ?? ''}) — ${records.length} بسته — ${data.reason}`, locationId: p.locationId, packages: records, text: `فراخوان بچ: ${data.reason}` });
    return { count: records.length };
  });

