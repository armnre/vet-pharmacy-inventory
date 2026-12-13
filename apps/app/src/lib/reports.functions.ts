import { z } from 'zod';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { locName, requireStaff } from './auth.server';
import { itemsById } from './inventory.server';
import { NEAR_DAYS, REQ_STATUS, SHIP_STATUS, STATUS_NAMES, boxCodeOf, effStatus, serialOf } from './constants';
import { dateTimeFa, daysUntil, fa, isoToJalali } from './jalali';

type Row = (string | number)[];

async function fetchAll<T>(fn: (offset: number) => Promise<{ records: T[]; hasMore: boolean }>) {
  const out: T[] = [];
  for (let offset = 0; offset < 20000; offset += 2000) {
    const r = await fn(offset);
    out.push(...r.records);
    if (!r.hasMore) break;
  }
  return out;
}

export const getReport = publicFn({ method: 'GET', description: 'Builds one of the inventory reports with Jalali date, location, drug and category filters' })
  .validator(
    z.object({
      token: z.string(),
      kind: z.enum(['stock', 'movements', 'expiry', 'low', 'shipments', 'recalls', 'counts']),
      from: z.string().optional(),
      to: z.string().optional(),
      locationId: z.string().optional(),
      itemId: z.string().optional(),
      category: z.string().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { allowed, locs } = await requireStaff(data.token, { roles: ['admin', 'keeper', 'viewer'] });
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
          const s = STATUS_NAMES[effStatus(p)];
          const k = [p.itemId, p.batchNumber, p.locationId, s].join('|');
          const r = m.get(k) ?? [name(p.itemId), items.get(p.itemId ?? '')?.category ?? '', p.batchNumber ?? '', L(p.locationId), isoToJalali(p.expiryDate), s, 0];
          r[6] = Number(r[6]) + 1;
          m.set(k, r);
        });
        rows = [...m.values()];
      } else if (data.kind === 'expiry') {
        columns = ['سریال', 'دارو', 'بچ', 'محل', 'انقضا', 'روز مانده', 'وضعیت'];
        rows = list
          .filter(p => p.status === 'active' && daysUntil(p.expiryDate) <= NEAR_DAYS)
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
    } else if (data.kind === 'movements') {
      columns = ['زمان', 'نوع', 'شرح', 'محل', 'مقصد', 'کاربر', 'تعداد بسته'];
      const TYPES: Record<string, string> = { in: 'ورود', use: 'مصرف', send: 'ارسال', receive: 'دریافت', move: 'انتقال', dispose: 'معدوم‌سازی', count: 'انبارگردانی', recall: 'فراخوان', missing: 'مفقودی', request: 'درخواست', box: 'جعبه', admin: 'مدیریت' };
      const log = await fetchAll(offset => zite.auditLog.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 2000, offset }));
      rows = log
        .filter(l => inRange(l.createdAt) && (!l.locationId || locIds.includes(l.locationId) || locIds.includes(l.toLocationId ?? '')))
        .filter(l => !data.locationId || l.locationId === data.locationId || l.toLocationId === data.locationId)
        .map(l => [dateTimeFa(l.createdAt), TYPES[l.type ?? ''] ?? l.type ?? '', l.summary ?? '', L(l.locationId), l.toLocationId ? L(l.toLocationId) : '', l.staffName ?? '', l.packageCount ?? 0]);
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
    } else {
      columns = ['شماره', 'زمان', 'محل', 'کاربر', 'وضعیت', 'مفقود', 'اصلاح محل'];
      const cs = await fetchAll(offset => zite.stockCounts.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 2000, offset }));
      rows = cs
        .filter(c => locIds.includes(c.locationId ?? '') && (!data.from && !data.to ? true : inRange(c.createdAt)))
        .map(c => [fa(c.countNo ?? ''), dateTimeFa(c.createdAt), L(c.locationId), c.staffName ?? '', c.status === 'done' ? 'ثبت‌شده' : 'باز', c.missingCount ?? 0, c.fixedCount ?? 0]);
    }
    return { columns, rows, requestStatuses: REQ_STATUS };
  });
