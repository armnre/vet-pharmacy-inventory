import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { locName, requireStaff } from './auth.server';
import { fetchAll, itemsById } from './inventory.server';
import { REQ_STATUS, SHIP_STATUS, STATUS_NAMES, boxCodeOf, effStatus, serialOf } from './constants';
import { getSettings } from './settings.server';
import { parseLines } from './procurement.server';
import { dateTimeFa, dateToJalali, daysUntil, fa, isoToJalali } from './jalali';
import { computeAttendanceReport, getPresentNow } from './attendance.server';
import { durationFa, jalaliMonthRange } from './attendance';

/** Audit types that move goods; everything else (sign-ins, admin edits, settings) is the system log. */
const GOODS_TYPES: Record<string, string> = { in: 'ورود', use: 'مصرف', send: 'ارسال', receive: 'دریافت', move: 'انتقال', dispose: 'معدوم‌سازی', count: 'انبارگردانی', recall: 'فراخوان', missing: 'مفقودی', box: 'جعبه', request: 'درخواست دارو', purchase: 'خرید' };

type Row = (string | number)[];


export const getReport = publicFn({ method: 'GET', description: 'Builds one of the inventory reports with Jalali date, location, drug and category filters' })
  .validator(
    z.object({
      token: z.string(),
      kind: z.enum(['stock', 'movements', 'expiry', 'low', 'shipments', 'recalls', 'counts', 'purchases', 'system', 'outflow', 'usage', 'requests', 'receives', 'supplierPurchases', 'stockByManufacturer', 'attPresent', 'attMonthly', 'attAbsence', 'attSites']),
      from: z.string().optional(),
      to: z.string().optional(),
      locationId: z.string().optional(),
      itemId: z.string().optional(),
      category: z.string().optional(),
      manufacturerId: z.string().optional(),
      supplierId: z.string().optional(),
      consumer: z.string().max(200).optional(),
      reason: z.string().max(200).optional(),
      staffId: z.string().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { allowed, locs, staff: me } = await requireStaff(data.token, { perm: 'reports', roles: ['admin', 'keeper', 'viewer'] });
    const st = await getSettings();
    const allowedIds = allowed.map(l => l.id);
    const locIds = data.locationId ? allowedIds.filter(id => id === data.locationId) : allowedIds;
    const [items, makers, sups, batchRecs] = await Promise.all([
      itemsById(),
      fetchAll(offset => zite.manufacturers.findAll({ limit: 1000, offset })),
      fetchAll(offset => zite.suppliers.findAll({ limit: 1000, offset })),
      fetchAll(offset => zite.batches.findAll({ limit: 2000, offset })),
    ]);
    const makerNames = new Map(makers.map(m => [m.id, m.name ?? '']));
    const supNames = new Map(sups.map(x => [x.id, x.name ?? '']));
    const batchById = new Map(batchRecs.map(b => [b.id, b]));
    const batchByKey = new Map(batchRecs.map(b => [`${b.itemId}|${b.batchNumber}`, b]));
    /** Seller of a package: the batch's supplier link first, then its snapshot name. */
    const sellerOf = (p: { batchId?: string; itemId?: string; batchNumber?: string }) => {
      const b = (p.batchId ? batchById.get(p.batchId) : undefined) ?? batchByKey.get(`${p.itemId ?? ''}|${p.batchNumber ?? ''}`);
      const sid = b?.supplierId ?? '';
      return { supplierId: sid, supplier: (sid ? supNames.get(sid) ?? '' : '') || b?.supplier || '' };
    };
    const makerOf = (id?: string) => makerNames.get(items.get(id ?? '')?.manufacturerId ?? '') ?? '';
    const itemOk = (id?: string) => (!data.itemId || id === data.itemId) && (!data.category || items.get(id ?? '')?.category === data.category) && (!data.manufacturerId || items.get(id ?? '')?.manufacturerId === data.manufacturerId);
    const sellerOk = (p: { batchId?: string; itemId?: string; batchNumber?: string }) => !data.supplierId || sellerOf(p).supplierId === data.supplierId;
    const inRange = (ts?: string) => {
      if (!ts) return false;
      const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date(ts));
      return (!data.from || d >= data.from) && (!data.to || d <= data.to);
    };
    const name = (id?: string) => items.get(id ?? '')?.name ?? '—';
    const L = (id?: string) => locName(locs, id);

    let columns: string[] = [];
    let rows: Row[] = [];

    if (data.kind === 'stock' || data.kind === 'expiry' || data.kind === 'low') {
      const pk = await fetchAll(offset =>
        zite.packages.findAll({ filters: { locationId: { in: locIds }, status: { in: ['active', 'boxed', 'recalled'] } }, sort: [{ field: 'expiryDate', direction: 'asc' }], limit: 2000, offset }),
      );
      const list = pk.filter(p => itemOk(p.itemId) && sellerOk(p));
      if (data.kind === 'stock') {
        columns = ['دارو', 'شرکت سازنده', 'دسته', 'بچ', 'تامین‌کننده', 'محل', 'انقضا', 'وضعیت', 'تعداد بسته'];
        const m = new Map<string, Row>();
        list.forEach(p => {
          const s = STATUS_NAMES[effStatus(p, st)];
          const k = [p.itemId, p.batchNumber, p.locationId, s].join('|');
          const r = m.get(k) ?? [name(p.itemId), makerOf(p.itemId) || '—', items.get(p.itemId ?? '')?.category ?? '', p.batchNumber ?? '', sellerOf(p).supplier || '—', L(p.locationId), isoToJalali(p.expiryDate), s, 0];
          r[8] = Number(r[8]) + 1;
          m.set(k, r);
        });
        rows = [...m.values()];
      } else if (data.kind === 'expiry') {
        columns = ['سریال', 'دارو', 'شرکت سازنده', 'بچ', 'تامین‌کننده', 'محل', 'انقضا', 'روز مانده', 'وضعیت'];
        rows = list
          .filter(p => p.status === 'active' && daysUntil(p.expiryDate) <= st.nearDays)
          .map(p => [serialOf(p.serialNo), name(p.itemId), makerOf(p.itemId) || '—', p.batchNumber ?? '', sellerOf(p).supplier || '—', L(p.locationId), isoToJalali(p.expiryDate), daysUntil(p.expiryDate), daysUntil(p.expiryDate) < 0 ? 'منقضی معدوم‌نشده' : 'نزدیک انقضا']);
      } else {
        columns = ['محل', 'دارو', 'شرکت سازنده', 'موجودی قابل مصرف', 'حداقل', 'کسری'];
        for (const lid of locIds) {
          for (const it of items.values()) {
            if (it.active === false || !(it.minStock ?? 0) || !itemOk(it.id)) continue;
            const have = list.filter(p => p.locationId === lid && p.itemId === it.id && p.status === 'active' && daysUntil(p.expiryDate) >= 0).length;
            if (have < (it.minStock ?? 0)) rows.push([L(lid), it.name ?? '', makerOf(it.id) || '—', have, it.minStock ?? 0, (it.minStock ?? 0) - have]);
          }
        }
      }
    } else if (data.kind === 'system') {
      if (me.role !== 'admin') throw new ZiteError('FORBIDDEN', 'لاگ سیستم فقط برای مدیر است');
      columns = ['زمان', 'نوع', 'شرح', 'کاربر'];
      const LABELS: Record<string, string> = { admin: 'مدیریت', request: 'درخواست', purchase: 'خرید', attendance: 'حضور و غیاب' };
      const log = await fetchAll(offset => zite.auditLog.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 2000, offset }));
      rows = log
        .filter(l => !GOODS_TYPES[l.type ?? ''] && inRange(l.createdAt))
        .map(l => [dateTimeFa(l.createdAt), LABELS[l.type ?? ''] ?? (String(l.type ?? '').includes('login') || String(l.type ?? '').includes('otp') ? 'ورود کاربر' : l.type ?? ''), l.summary ?? '', l.staffName ?? '']);
    } else if (data.kind === 'outflow' || data.kind === 'usage') {
      const range = `($2::text IS NULL OR "createdAt" >= ($2::date)::timestamp AT TIME ZONE 'Asia/Tehran') AND ($3::text IS NULL OR "createdAt" < ($3::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran')`;
      const params = [locIds, data.from || null, data.to || null, data.consumer?.trim() || null, data.reason?.trim() || null];
      if (data.kind === 'outflow') {
        columns = ['زمان', 'نوع خروج', 'دارو', 'بچ', 'سریال', 'محل', 'کاربر', 'شرح'];
        const OUT: Record<string, string> = { use: 'مصرف', send: 'ارسال جعبه', dispose: 'معدوم‌سازی' };
        const { rows: r } = await zite.sql({
          query: `SELECT e."createdAt", e."type", e."locationId", e."staffName", e."text", p."itemId", p."batchNumber", p."serialNo" FROM "PackageEvents" e JOIN "Packages" p ON p."id" = e."packageId" WHERE e."type" IN ('use', 'send', 'dispose') AND e."locationId" = ANY($1) AND ${range.replaceAll('"createdAt"', 'e."createdAt"')} ORDER BY e."createdAt" DESC LIMIT 5000`,
          params: params.slice(0, 3),
        });
        rows = (r as { createdAt: string; type: string; locationId: string; staffName: string | null; text: string | null; itemId: string | null; batchNumber: string | null; serialNo: number | null }[])
          .filter(x => itemOk(x.itemId ?? undefined))
          .map(x => [dateTimeFa(String(x.createdAt)), OUT[x.type] ?? x.type, name(x.itemId ?? undefined), x.batchNumber ?? '', serialOf(x.serialNo ?? undefined), L(x.locationId), x.staffName ?? '', x.text ?? '']);
      } else {
        columns = ['زمان', 'محل', 'داروها', 'تعداد بسته', 'مصرف‌کننده', 'علت', 'محل/دام مصرف', 'ثبت‌کننده', 'نقش', 'موقعیت', 'فیلم', 'توضیح'];
        const { rows: r } = await zite.sql({
          query: `SELECT "createdAt", "locationId", "summary", "packageCount", "consumer", "reason", "usedFor", "staffName", "roleTitle", "insideFlag", "hasVideo", "note" FROM "Usages" WHERE "locationId" = ANY($1) AND ${range} AND ($4::text IS NULL OR "consumer" ILIKE '%' || $4 || '%') AND ($5::text IS NULL OR "reason" ILIKE '%' || $5 || '%') ORDER BY "createdAt" DESC LIMIT 5000`,
          params,
        });
        rows = (r as { createdAt: string; locationId: string; summary: string | null; packageCount: number | null; consumer: string | null; reason: string | null; usedFor: string | null; staffName: string | null; roleTitle: string | null; insideFlag: boolean | null; hasVideo: boolean | null; note: string | null }[])
          .filter(x => !data.itemId || (x.summary ?? '').includes(name(data.itemId)))
          .map(x => [dateTimeFa(String(x.createdAt)), L(x.locationId), x.summary ?? '', x.packageCount ?? 0, x.consumer ?? '', x.reason ?? '', x.usedFor ?? '', x.staffName ?? '', x.roleTitle ?? '', x.insideFlag === false ? 'خارج از محدوده' : x.insideFlag ? 'داخل' : '—', x.hasVideo ? 'دارد' : '', x.note ?? '']);
      }
    } else if (data.kind === 'movements') {
      columns = ['زمان', 'نوع', 'شرح', 'محل', 'مقصد', 'کاربر', 'تعداد بسته'];
      const log = await fetchAll(offset => zite.auditLog.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 2000, offset }));
      rows = log
        .filter(l => !!GOODS_TYPES[l.type ?? ''])
        .filter(l => inRange(l.createdAt) && (!l.locationId || locIds.includes(l.locationId) || locIds.includes(l.toLocationId ?? '')))
        .filter(l => !data.locationId || l.locationId === data.locationId || l.toLocationId === data.locationId)
        .map(l => [dateTimeFa(l.createdAt), GOODS_TYPES[l.type ?? ''] ?? l.type ?? '', l.summary ?? '', L(l.locationId), l.toLocationId ? L(l.toLocationId) : '', l.staffName ?? '', l.packageCount ?? 0]);
    } else if (data.kind === 'shipments') {
      columns = ['جعبه', 'مبدا', 'مقصد', 'وضعیت', 'ارسال', 'دریافت', 'نوع دریافت', 'بسته‌ها', 'مفقود', 'فرستنده', 'دریافت‌کننده'];
      const [ships, pk] = await Promise.all([
        fetchAll(offset => zite.shipments.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 2000, offset })),
        fetchAll(offset => zite.packages.findAll({ filters: { shipmentId: { not: null } }, limit: 2000, offset, fields: ['shipmentId', 'status'] })),
      ]);
      rows = ships
        .filter(b => locIds.includes(b.fromLocationId ?? '') || locIds.includes(b.toLocationId ?? ''))
        .filter(b => !data.from && !data.to ? true : inRange(b.sentAt ?? b.createdAt))
        .map(b => {
          const ps = pk.filter(p => p.shipmentId === b.id);
          return [boxCodeOf(b.boxNo), L(b.fromLocationId), L(b.toLocationId), SHIP_STATUS[b.status ?? ''] ?? '', dateTimeFa(b.sentAt), dateTimeFa(b.receivedAt), b.receiveMode === 'all' ? 'کلی' : b.receiveMode === 'single' ? 'تکی' : b.receiveMode === 'mark' ? (b.status === 'partial' ? 'کلی با مغایرت' : 'کلی') : '', ps.length, ps.filter(p => p.status === 'missing').length, b.senderName ? `${b.senderName} (${b.senderRole ?? ''})` : '', b.receiverName ? `${b.receiverName} (${b.receiverRole ?? ''})` : ''];
        });
    } else if (data.kind === 'receives') {
      columns = ['زمان دریافت', 'جعبه', 'مبدا', 'مقصد', 'وضعیت', 'نوع دریافت', 'بسته‌ها', 'دریافت‌شده', 'مفقود', 'سریال‌های مفقود', 'فرستنده', 'دریافت‌کننده'];
      const [ships, pk] = await Promise.all([
        fetchAll(offset => zite.shipments.findAll({ filters: { toLocationId: { in: locIds }, status: { in: ['done', 'partial'] } }, sort: [{ field: 'receivedAt', direction: 'desc' }], limit: 2000, offset })),
        fetchAll(offset => zite.packages.findAll({ filters: { shipmentId: { not: null } }, limit: 2000, offset, fields: ['shipmentId', 'status', 'serialNo', 'itemId'] })),
      ]);
      rows = ships
        .filter(b => !data.from && !data.to ? true : inRange(b.receivedAt))
        .map(b => {
          const ps = pk.filter(p => p.shipmentId === b.id && itemOk(p.itemId ?? undefined));
          const miss = ps.filter(p => p.status === 'missing');
          return [dateTimeFa(b.receivedAt), boxCodeOf(b.boxNo), L(b.fromLocationId), L(b.toLocationId), SHIP_STATUS[b.status ?? ''] ?? '', b.receiveMode === 'all' ? 'کلی' : b.receiveMode === 'single' ? 'تکی' : b.receiveMode === 'mark' ? (b.status === 'partial' ? 'کلی با مغایرت' : 'کلی') : '', ps.length, ps.length - miss.length, miss.length, miss.map(p => serialOf(p.serialNo)).join('، '), b.senderName ? `${b.senderName} (${b.senderRole ?? ''})` : '', b.receiverName ? `${b.receiverName} (${b.receiverRole ?? ''})` : ''] as Row;
        })
        .filter(r => !data.itemId || Number(r[6]) > 0);
    } else if (data.kind === 'requests') {
      columns = ['شماره', 'زمان', 'درخواست‌کننده', 'مقصد', 'دارو', 'تعداد درخواستی', 'تعداد تاییدی', 'وضعیت', 'ثبت‌کننده', 'تصمیم‌گیرنده', 'یادداشت تصمیم', 'زمان تصمیم'];
      const rq = await fetchAll(offset => zite.requests.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 2000, offset }));
      rows = rq
        .filter(r => locIds.includes(r.locationId ?? '') || locIds.includes(r.toLocationId ?? ''))
        .filter(r => itemOk(r.itemId ?? undefined))
        .filter(r => !data.from && !data.to ? true : inRange(r.createdAt))
        .map(r => [fa(r.requestNo ?? ''), dateTimeFa(r.createdAt), L(r.locationId), r.toLocationId ? L(r.toLocationId) : 'انبار مرکزی', name(r.itemId ?? undefined), r.quantity ?? 0, r.approvedQty ?? '', REQ_STATUS[r.status ?? ''] ?? r.status ?? '', r.staffName ?? '', r.decidedBy ?? '', r.decisionNote ?? '', r.decidedAt ? dateTimeFa(r.decidedAt) : '']);
    } else if (data.kind === 'recalls') {
      columns = ['زمان', 'دارو', 'بچ', 'علت', 'کاربر', 'تعداد بسته'];
      const rc = await fetchAll(offset => zite.recalls.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 2000, offset }));
      rows = rc.filter(r => itemOk(r.itemId) && (!data.from && !data.to ? true : inRange(r.createdAt))).map(r => [dateTimeFa(r.createdAt), name(r.itemId), r.batchNumber ?? '', r.reason ?? '', r.staffName ?? '', r.packageCount ?? 0]);
    } else if (data.kind === 'purchases') {
      columns = ['شماره', 'زمان', 'تامین‌کننده', 'محل تحویل', 'وضعیت', 'اقلام', 'تعداد کل', 'مبلغ'];
      const [pos, sups] = await Promise.all([fetchAll(offset => zite.purchaseOrders.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 2000, offset })), zite.suppliers.findAll({ limit: 1000 })]);
      const sup = new Map(sups.records.map(x => [x.id, x.name ?? '']));
      const PO: Record<string, string> = { draft: 'پیش‌نویس', ordered: 'سفارش داده شد', received: 'دریافت شد', cancelled: 'لغو شد' };
      rows = pos
        .filter(p => locIds.includes(p.locationId ?? '') && (!data.supplierId || p.supplierId === data.supplierId) && (!data.from && !data.to ? true : inRange(p.createdAt)))
        .map(p => {
          const lines = parseLines(p.lines).filter(l => itemOk(l.itemId));
          return [fa(p.poNo ?? ''), dateTimeFa(p.createdAt), sup.get(p.supplierId ?? '') ?? '—', L(p.locationId), PO[p.status ?? ''] ?? '', lines.length, lines.reduce((t, l) => t + l.qty, 0), lines.reduce((t, l) => t + l.qty * l.unitPrice, 0)] as Row;
        })
        .filter(r => Number(r[5]) > 0);
    } else if (data.kind === 'supplierPurchases') {
      columns = ['تامین‌کننده', 'تعداد بچ', 'تعداد بسته', 'تعداد محل', 'آخرین ورود'];
      const pk = await fetchAll(offset => zite.packages.findAll({ filters: { locationId: { in: locIds } }, limit: 2000, offset }));
      const bySup = new Map<string, { label: string; batches: Set<string>; packages: number; locations: Set<string>; last: string }>();
      for (const p of pk) {
        if (!itemOk(p.itemId)) continue;
        if ((data.from || data.to) && !inRange(p.createdAt)) continue;
        const seller = sellerOf(p);
        if (data.supplierId && seller.supplierId !== data.supplierId) continue;
        const label = seller.supplier || 'نامشخص';
        const key = seller.supplierId || `name:${label}`;
        const g = bySup.get(key) ?? { label, batches: new Set<string>(), packages: 0, locations: new Set<string>(), last: '' };
        g.batches.add(`${p.itemId}|${p.batchNumber}`);
        g.packages += 1;
        if (p.locationId) g.locations.add(p.locationId);
        if (!g.last || String(p.createdAt ?? '') > g.last) g.last = String(p.createdAt ?? '');
        bySup.set(key, g);
      }
      rows = [...bySup.values()]
        .sort((a, b) => b.packages - a.packages || a.label.localeCompare(b.label, 'fa'))
        .map(g => [g.label, g.batches.size, g.packages, g.locations.size, g.last ? dateTimeFa(g.last) : '—']);
    } else if (data.kind === 'stockByManufacturer') {
      columns = ['شرکت سازنده', 'تعداد دارو', 'تعداد بچ', 'تعداد بسته', 'قابل مصرف'];
      const pk = await fetchAll(offset => zite.packages.findAll({ filters: { locationId: { in: locIds }, status: { in: ['active', 'boxed', 'recalled'] } }, limit: 2000, offset }));
      const byMk = new Map<string, { label: string; items: Set<string>; batches: Set<string>; total: number; usable: number }>();
      for (const p of pk) {
        if (!itemOk(p.itemId) || !sellerOk(p)) continue;
        const mkId = items.get(p.itemId ?? '')?.manufacturerId ?? '';
        if (data.manufacturerId && mkId !== data.manufacturerId) continue;
        const key = mkId || 'none';
        const g = byMk.get(key) ?? { label: makerNames.get(mkId) || 'نامشخص', items: new Set<string>(), batches: new Set<string>(), total: 0, usable: 0 };
        g.items.add(p.itemId ?? '');
        g.batches.add(`${p.itemId}|${p.batchNumber}`);
        g.total += 1;
        const es = effStatus(p, st);
        if (es === 'active' || es === 'near') g.usable += 1;
        byMk.set(key, g);
      }
      rows = [...byMk.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'fa')).map(g => [g.label, g.items.size, g.batches.size, g.total, g.usable]);
    } else if (data.kind === 'attPresent' || data.kind === 'attMonthly' || data.kind === 'attAbsence' || data.kind === 'attSites') {
      if (!me.permissions.includes('attendance.view')) throw new ZiteError('FORBIDDEN', 'نقش شما به گزارش‌های حضور و غیاب دسترسی ندارد');
      const attAllowed = allowed.filter(l => locIds.includes(l.id));
      if (data.kind === 'attPresent') {
        columns = ['نام', 'نقش', 'محل', 'ثبت ورود', 'مدت حضور', 'تاخیر (دقیقه)', 'نقطه'];
        const now = await getPresentNow({ allowed: attAllowed, locationId: data.locationId || undefined });
        rows = now.present.filter(p => !data.staffId || p.staffId === data.staffId).map(p => [p.staffName, p.roleTitle, p.locationName, dateTimeFa(p.checkInAt), durationFa(p.sinceMin), p.lateMin, p.pointName || '—']);
      } else {
        const [jy, jm] = dateToJalali();
        const month = jalaliMonthRange(jy, jm);
        const from = data.from || month.from;
        const to = data.to || month.to;
        const rep = await computeAttendanceReport({ allowed: attAllowed, from, to, locationId: data.locationId || undefined, staffId: data.staffId || undefined });
        const hours = (min: number) => Math.round((min / 60) * 10) / 10;
        if (data.kind === 'attMonthly') {
          columns = ['نام', 'نقش', 'محل', 'شیفت', 'روزهای حضور', 'روزهای غیبت', 'تعطیل رسمی', 'روزهای غیرکاری', 'ساعت کارکرد', 'روزهای تاخیر', 'مجموع تاخیر (دقیقه)', 'روزهای خروج زودهنگام', 'مجموع خروج زودهنگام (دقیقه)', 'بدون ثبت خروج'];
          rows = rep.rows.map(r => [r.staffName, r.roleTitle, r.locationName, r.shiftName, r.summary.daysPresent, r.summary.daysAbsent, r.summary.daysHoliday, r.summary.daysOff, hours(r.summary.totalMin), r.summary.lateDays, r.summary.lateMin, r.summary.earlyDays, r.summary.earlyMin, r.summary.noCheckoutDays]);
        } else if (data.kind === 'attAbsence') {
          columns = ['نام', 'نقش', 'محل', 'شیفت', 'روزهای غیبت', 'روزهای حاضر', 'روزهای تاخیر', 'تاریخ‌های غیبت'];
          rows = rep.rows
            .filter(r => r.summary.daysAbsent > 0)
            .map(r => [r.staffName, r.roleTitle, r.locationName, r.shiftName, r.summary.daysAbsent, r.summary.daysPresent, r.summary.lateDays, r.summary.days.filter(d => d.state === 'absent').map(d => isoToJalali(d.date)).join('، ')]);
        } else {
          columns = ['نوع', 'محل / نقش', 'تعداد نفر', 'روز حاضر', 'روز غیبت', 'ساعت کارکرد', 'روزهای تاخیر'];
          const line = (kind: string, g: { label: string; people: number; daysPresent: number; daysAbsent: number; totalMin: number; lateDays: number }) => [kind, g.label, g.people, g.daysPresent, g.daysAbsent, hours(g.totalMin), g.lateDays];
          rows = [...rep.byLocation.map(g => line('محل', g)), ...rep.byRole.map(g => line('نقش', g))];
        }
      }
    } else {
      columns = ['شماره', 'زمان', 'محل', 'کاربر', 'وضعیت', 'مفقود', 'اصلاح محل'];
      const cs = await fetchAll(offset => zite.stockCounts.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 2000, offset }));
      rows = cs
        .filter(c => locIds.includes(c.locationId ?? '') && (!data.from && !data.to ? true : inRange(c.createdAt)))
        .map(c => [fa(c.countNo ?? ''), dateTimeFa(c.createdAt), L(c.locationId), c.staffName ?? '', c.status === 'done' ? 'ثبت‌شده' : 'باز', c.missingCount ?? 0, c.fixedCount ?? 0]);
    }
    return { columns, rows, requestStatuses: REQ_STATUS };
  });
