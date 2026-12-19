import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { locName, requireStaff } from './auth.server';
import { fetchAll, itemsById } from './inventory.server';
import { REQ_STATUS, SHIP_STATUS, STATUS_NAMES, boxCodeOf, effStatus, serialOf } from './constants';
import { getSettings } from './settings.server';
import { parseLines } from './procurement.server';
import { dateTimeFa, daysUntil, fa, isoToJalali } from './jalali';

/** Audit types that move goods; everything else (sign-ins, admin edits, settings) is the system log. */
const GOODS_TYPES: Record<string, string> = { in: 'ورود', use: 'مصرف', send: 'ارسال', receive: 'دریافت', move: 'انتقال', dispose: 'معدوم‌سازی', count: 'انبارگردانی', recall: 'فراخوان', missing: 'مفقودی', box: 'جعبه', request: 'درخواست دارو', purchase: 'خرید', cold: 'زنجیرهٔ سرد' };

type Row = (string | number)[];


export const getReport = publicFn({ method: 'GET', description: 'Builds one of the inventory reports with Jalali date, location, drug and category filters' })
  .validator(
    z.object({
      token: z.string(),
      kind: z.enum(['stock', 'movements', 'expiry', 'low', 'shipments', 'recalls', 'counts', 'purchases', 'cold', 'system', 'outflow', 'usage']),
      from: z.string().optional(),
      to: z.string().optional(),
      locationId: z.string().optional(),
      itemId: z.string().optional(),
      category: z.string().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { allowed, locs, staff: me } = await requireStaff(data.token, { roles: ['admin', 'keeper', 'viewer'] });
    const st = await getSettings();
    const allowedIds = allowed.map(l => l.id);
    const locIds = data.locationId ? allowedIds.filter(id => id === data.locationId) : allowedIds;
    const items = await itemsById();
    const itemOk = (id?: string) => (!data.itemId || id === data.itemId) && (!data.category || items.get(id ?? '')?.category === data.category);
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
      const list = pk.filter(p => itemOk(p.itemId));
      if (data.kind === 'stock') {
        columns = ['دارو', 'دسته', 'بچ', 'محل', 'انقضا', 'وضعیت', 'تعداد بسته'];
        const m = new Map<string, Row>();
        list.forEach(p => {
          const s = STATUS_NAMES[effStatus(p, st)];
          const k = [p.itemId, p.batchNumber, p.locationId, s].join('|');
          const r = m.get(k) ?? [name(p.itemId), items.get(p.itemId ?? '')?.category ?? '', p.batchNumber ?? '', L(p.locationId), isoToJalali(p.expiryDate), s, 0];
          r[6] = Number(r[6]) + 1;
          m.set(k, r);
        });
        rows = [...m.values()];
      } else if (data.kind === 'expiry') {
        columns = ['سریال', 'دارو', 'بچ', 'محل', 'انقضا', 'روز مانده', 'وضعیت'];
        rows = list
          .filter(p => p.status === 'active' && daysUntil(p.expiryDate) <= st.nearDays)
          .map(p => [serialOf(p.serialNo), name(p.itemId), p.batchNumber ?? '', L(p.locationId), isoToJalali(p.expiryDate), daysUntil(p.expiryDate), daysUntil(p.expiryDate) < 0 ? 'منقضی معدوم‌نشده' : 'نزدیک انقضا']);
      } else {
        columns = ['محل', 'دارو', 'موجودی قابل مصرف', 'حداقل', 'کسری'];
        for (const lid of locIds) {
          for (const it of items.values()) {
            if (it.active === false || !(it.minStock ?? 0) || !itemOk(it.id)) continue;
            const have = list.filter(p => p.locationId === lid && p.itemId === it.id && p.status === 'active' && daysUntil(p.expiryDate) >= 0).length;
            if (have < (it.minStock ?? 0)) rows.push([L(lid), it.name ?? '', have, it.minStock ?? 0, (it.minStock ?? 0) - have]);
          }
        }
      }
    } else if (data.kind === 'system') {
      if (me.role !== 'admin') throw new ZiteError('FORBIDDEN', 'لاگ سیستم فقط برای مدیر است');
      columns = ['زمان', 'نوع', 'شرح', 'کاربر'];
      const LABELS: Record<string, string> = { admin: 'مدیریت', request: 'درخواست', purchase: 'خرید', cold: 'زنجیرهٔ سرد' };
      const log = await fetchAll(offset => zite.auditLog.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 2000, offset }));
      rows = log
        .filter(l => !GOODS_TYPES[l.type ?? ''] && inRange(l.createdAt))
        .map(l => [dateTimeFa(l.createdAt), LABELS[l.type ?? ''] ?? (String(l.type ?? '').includes('login') || String(l.type ?? '').includes('otp') ? 'ورود کاربر' : l.type ?? ''), l.summary ?? '', l.staffName ?? '']);
    } else if (data.kind === 'outflow' || data.kind === 'usage') {
      const range = `($2::text IS NULL OR "createdAt" >= ($2::date)::timestamp AT TIME ZONE 'Asia/Tehran') AND ($3::text IS NULL OR "createdAt" < ($3::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran')`;
      const params = [locIds, data.from || null, data.to || null];
      if (data.kind === 'outflow') {
        columns = ['زمان', 'نوع خروج', 'دارو', 'بچ', 'سریال', 'محل', 'کاربر', 'شرح'];
        const OUT: Record<string, string> = { use: 'مصرف', send: 'ارسال جعبه', dispose: 'معدوم‌سازی' };
        const { rows: r } = await zite.sql({
          query: `SELECT e."createdAt", e."type", e."locationId", e."staffName", e."text", p."itemId", p."batchNumber", p."serialNo" FROM "PackageEvents" e JOIN "Packages" p ON p."id" = e."packageId" WHERE e."type" IN ('use', 'send', 'dispose') AND e."locationId" = ANY($1) AND ${range.replaceAll('"createdAt"', 'e."createdAt"')} ORDER BY e."createdAt" DESC LIMIT 5000`,
          params,
        });
        rows = (r as { createdAt: string; type: string; locationId: string; staffName: string | null; text: string | null; itemId: string | null; batchNumber: string | null; serialNo: number | null }[])
          .filter(x => itemOk(x.itemId ?? undefined))
          .map(x => [dateTimeFa(String(x.createdAt)), OUT[x.type] ?? x.type, name(x.itemId ?? undefined), x.batchNumber ?? '', serialOf(x.serialNo ?? undefined), L(x.locationId), x.staffName ?? '', x.text ?? '']);
      } else {
        columns = ['زمان', 'محل', 'داروها', 'تعداد بسته', 'مصرف‌کننده', 'علت', 'محل/دام مصرف', 'ثبت‌کننده', 'نقش', 'موقعیت', 'فیلم', 'توضیح'];
        const { rows: r } = await zite.sql({
          query: `SELECT "createdAt", "locationId", "summary", "packageCount", "consumer", "reason", "usedFor", "staffName", "roleTitle", "insideFlag", "hasVideo", "note" FROM "Usages" WHERE "locationId" = ANY($1) AND ${range} ORDER BY "createdAt" DESC LIMIT 5000`,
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
      columns = ['جعبه', 'مبدا', 'مقصد', 'وضعیت', 'ارسال', 'دریافت', 'نوع دریافت', 'بسته‌ها', 'مفقود'];
      const [ships, pk] = await Promise.all([
        fetchAll(offset => zite.shipments.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 2000, offset })),
        fetchAll(offset => zite.packages.findAll({ filters: { shipmentId: { not: null } }, limit: 2000, offset, fields: ['shipmentId', 'status'] })),
      ]);
      rows = ships
        .filter(b => locIds.includes(b.fromLocationId ?? '') || locIds.includes(b.toLocationId ?? ''))
        .filter(b => !data.from && !data.to ? true : inRange(b.sentAt ?? b.createdAt))
        .map(b => {
          const ps = pk.filter(p => p.shipmentId === b.id);
          return [boxCodeOf(b.boxNo), L(b.fromLocationId), L(b.toLocationId), SHIP_STATUS[b.status ?? ''] ?? '', dateTimeFa(b.sentAt), dateTimeFa(b.receivedAt), b.receiveMode === 'all' ? 'کلی' : b.receiveMode === 'single' ? 'تکی' : '', ps.length, ps.filter(p => p.status === 'missing').length];
        });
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
        .filter(p => locIds.includes(p.locationId ?? '') && (!data.from && !data.to ? true : inRange(p.createdAt)))
        .map(p => {
          const lines = parseLines(p.lines).filter(l => itemOk(l.itemId));
          return [fa(p.poNo ?? ''), dateTimeFa(p.createdAt), sup.get(p.supplierId ?? '') ?? '—', L(p.locationId), PO[p.status ?? ''] ?? '', lines.length, lines.reduce((t, l) => t + l.qty, 0), lines.reduce((t, l) => t + l.qty * l.unitPrice, 0)] as Row;
        })
        .filter(r => Number(r[5]) > 0);
    } else if (data.kind === 'cold') {
      columns = ['زمان', 'محل', 'دما °C', 'وضعیت', 'کاربر', 'یادداشت'];
      const rs = await fetchAll(offset => zite.coldReadings.findAll({ filters: { locationId: { in: locIds } }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 2000, offset }));
      rows = rs.filter(r => !data.from && !data.to ? true : inRange(r.createdAt)).map(r => [dateTimeFa(r.createdAt), L(r.locationId), r.tempC ?? 0, r.outOfRange ? 'خارج از محدوده' : 'مجاز', r.staffName ?? '', r.note ?? '']);
    } else {
      columns = ['شماره', 'زمان', 'محل', 'کاربر', 'وضعیت', 'مفقود', 'اصلاح محل'];
      const cs = await fetchAll(offset => zite.stockCounts.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 2000, offset }));
      rows = cs
        .filter(c => locIds.includes(c.locationId ?? '') && (!data.from && !data.to ? true : inRange(c.createdAt)))
        .map(c => [fa(c.countNo ?? ''), dateTimeFa(c.createdAt), L(c.locationId), c.staffName ?? '', c.status === 'done' ? 'ثبت‌شده' : 'باز', c.missingCount ?? 0, c.fixedCount ?? 0]);
    }
    return { columns, rows, requestStatuses: REQ_STATUS };
  });
