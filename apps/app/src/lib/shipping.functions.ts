import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { MANAGERS, WRITERS, groupOf, locName, parseIds, requireStaff } from './auth.server';
import { signCode, verifyCode } from './qr.server';
import { claimPackage, fetchAll, findBySerial, itemsById, logEvent, nextStatus, parseBox, updatePackages } from './inventory.server';
import { canTransition, transition } from './package-state';
import { boxCodeOf, effStatus, serialOf } from './constants';
import { getSettings } from './settings.server';

const base = z.object({ token: z.string(), loc: z.string() });

async function boxPackages(shipmentId: string) {
  const [records, items, st] = await Promise.all([
    fetchAll(offset => zite.packages.findAll({ filters: { shipmentId }, limit: 2000, offset })),
    itemsById(),
    getSettings(),
  ]);
  return records.map(p => ({
    id: p.id,
    serial: serialOf(p.serialNo),
    itemName: items.get(p.itemId ?? '')?.name ?? '—',
    batchNumber: p.batchNumber ?? '',
    expiryDate: p.expiryDate ?? '',
    status: effStatus(p, st),
    recallFlag: Boolean(p.recallFlag),
  }));
}

export const getShipping = publicFn({ method: 'GET', description: 'Open box, incoming boxes and recent outgoing boxes of a location' })
  .validator(base)
  .handler(async ({ data }) => {
    const { loc, locs } = await requireStaff(data.token, { loc: data.loc });
    const [open, incoming, outgoing] = await Promise.all([
      zite.shipments.findOne({ filters: { fromLocationId: loc!.id, status: 'pack' } }),
      zite.shipments.findAll({ filters: { toLocationId: loc!.id, status: 'sent' }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 50 }),
      zite.shipments.findAll({ filters: { fromLocationId: loc!.id, status: { in: ['sent', 'done', 'partial'] } }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 10 }),
    ]);
    const view = (b: NonNullable<typeof open>) => ({
      id: b.id,
      code: boxCodeOf(b.boxNo),
      status: b.status ?? 'pack',
      from: locName(locs, b.fromLocationId),
      to: locName(locs, b.toLocationId),
      sentAt: b.sentAt ?? '',
      checked: parseIds(b.checkedIds),
      requestId: b.requestId ?? '',
    });
    const destinations = locs.filter(l => l.active && !groupOf(loc!, locs).some(g => g.id === l.id)).map(l => ({ id: l.id, name: l.name }));
    return {
      open: open ? { ...view(open), qr: await signCode(boxCodeOf(open.boxNo)), packages: await boxPackages(open.id) } : null,
      incoming: await Promise.all(incoming.records.map(async b => ({ ...view(b), packages: await boxPackages(b.id) }))),
      outgoing: outgoing.records.map(view),
      destinations,
    };
  });

export const createShipment = publicFn({ method: 'POST', description: 'Creates a new distribution box for a destination' })
  .validator(base.extend({ to: z.string() }))
  .handler(async ({ data }) => {
    const { staff, loc, locs } = await requireStaff(data.token, { roles: MANAGERS, loc: data.loc });
    const open = await zite.shipments.findOne({ filters: { fromLocationId: loc!.id, status: 'pack' } });
    if (open) throw new ZiteError('CONFLICT', 'ابتدا جعبه باز فعلی را ارسال کنید');
    if (!locs.some(l => l.id === data.to && l.active) || groupOf(loc!, locs).some(g => g.id === data.to)) throw new ZiteError('BAD_REQUEST', 'مقصد نامعتبر است');
    const b = await zite.shipments.create({ record: { fromLocationId: loc!.id, toLocationId: data.to, status: 'pack', checkedIds: '[]' } });
    await logEvent(staff, { type: 'box', summary: `ساخت ${boxCodeOf(b.boxNo)} برای ${locName(locs, data.to)}`, locationId: loc!.id, toLocationId: data.to });
    return { id: b.id };
  });

export const addToShipment = publicFn({ method: 'POST', description: 'Adds a scanned package to the open box and locks it' })
  .validator(base.extend({ shipmentId: z.string(), code: z.string() }))
  .handler(async ({ data }) => {
    const { loc } = await requireStaff(data.token, { roles: MANAGERS, loc: data.loc });
    const b = await zite.shipments.findOne({ id: data.shipmentId });
    if (!b || b.fromLocationId !== loc!.id || b.status !== 'pack') throw new ZiteError('CONFLICT', 'جعبه باز نیست');
    const p = await findBySerial(data.code);
    if (p.shipmentId === b.id && p.status === 'boxed') throw new ZiteError('CONFLICT', 'این بسته قبلاً در جعبه است');
    if (p.locationId !== loc!.id) throw new ZiteError('CONFLICT', 'این بسته در این محل نیست');
    const next = nextStatus({ ...p, serialNo: serialOf(p.serialNo) }, 'box', 'فراخوان‌شده، منقضی یا غیرفعال است و قابل ارسال نیست');
    await claimPackage(p.id, p.status ?? 'active', { status: next, shipmentId: b.id });
    return { serial: serialOf(p.serialNo) };
  });

export const removeFromShipment = publicFn({ method: 'POST', description: 'Removes a wrongly scanned package from the open box' })
  .validator(base.extend({ shipmentId: z.string(), packageId: z.string() }))
  .handler(async ({ data }) => {
    const { loc } = await requireStaff(data.token, { roles: MANAGERS, loc: data.loc });
    const [b, p] = await Promise.all([zite.shipments.findOne({ id: data.shipmentId }), zite.packages.findOne({ id: data.packageId })]);
    if (!b || b.fromLocationId !== loc!.id || b.status !== 'pack' || !p || p.shipmentId !== b.id) throw new ZiteError('CONFLICT', 'حذف ممکن نیست');
    await claimPackage(p.id, p.status ?? 'boxed', { status: nextStatus({ ...p, serialNo: serialOf(p.serialNo) }, 'unbox', 'در جعبه نیست'), shipmentId: '' });
    return { ok: true };
  });

export const cancelShipment = publicFn({ method: 'POST', description: 'Deletes an empty open box' })
  .validator(base.extend({ shipmentId: z.string() }))
  .handler(async ({ data }) => {
    const { loc } = await requireStaff(data.token, { roles: MANAGERS, loc: data.loc });
    const b = await zite.shipments.findOne({ id: data.shipmentId });
    if (!b || b.fromLocationId !== loc!.id || b.status !== 'pack') throw new ZiteError('CONFLICT', 'جعبه باز نیست');
    const { records } = await zite.packages.findAll({ filters: { shipmentId: b.id }, limit: 1 });
    if (records.length) throw new ZiteError('CONFLICT', 'ابتدا بسته‌ها را از جعبه خارج کنید');
    await zite.shipments.delete({ id: b.id });
    if (b.requestId) await zite.requests.update({ id: b.requestId, record: { status: 'new' } });
    return { ok: true };
  });

export const sendShipment = publicFn({ method: 'POST', description: 'Closes and sends a box after re-scanning its QR' })
  .validator(base.extend({ shipmentId: z.string(), boxCode: z.string() }))
  .handler(async ({ data }) => {
    const { staff, loc, locs } = await requireStaff(data.token, { roles: MANAGERS, loc: data.loc });
    const b = await zite.shipments.findOne({ id: data.shipmentId });
    if (!b || b.fromLocationId !== loc!.id || b.status !== 'pack') throw new ZiteError('CONFLICT', 'جعبه باز نیست');
    if (parseBox(await verifyCode(data.boxCode)) !== b.boxNo) throw new ZiteError('BAD_REQUEST', 'QR جعبه با این جعبه مطابقت ندارد');
    const records = await fetchAll(offset => zite.packages.findAll({ filters: { shipmentId: b.id }, limit: 2000, offset }));
    if (!records.length) throw new ZiteError('BAD_REQUEST', 'جعبه خالی است');
    const blocked = records.filter(p => !canTransition(p, 'send'));
    if (blocked.length) throw new ZiteError('CONFLICT', `بسته‌های ${blocked.map(p => serialOf(p.serialNo)).join('، ')} فراخوان‌شده یا منقضی‌اند؛ آن‌ها را خارج کنید`);
    await updatePackages(records.map(p => p.id), { status: 'transit' }, 'boxed');
    await zite.shipments.update({ id: b.id, record: { status: 'sent', sentAt: new Date().toISOString() } });
    if (b.requestId) await zite.requests.update({ id: b.requestId, record: { status: 'sent' } });
    await logEvent(staff, { type: 'send', summary: `ارسال ${boxCodeOf(b.boxNo)} به ${locName(locs, b.toLocationId)} (${records.length} بسته)`, locationId: loc!.id, toLocationId: b.toLocationId, packages: records, text: `ارسال با ${boxCodeOf(b.boxNo)} به ${locName(locs, b.toLocationId)}` });
    return { ok: true };
  });

export const checkInbound = publicFn({ method: 'POST', description: 'Marks a scanned package as present while receiving a box one by one' })
  .validator(base.extend({ shipmentId: z.string(), code: z.string() }))
  .handler(async ({ data }) => {
    const { loc } = await requireStaff(data.token, { roles: WRITERS, loc: data.loc });
    const b = await zite.shipments.findOne({ id: data.shipmentId });
    if (!b || b.toLocationId !== loc!.id || b.status !== 'sent') throw new ZiteError('CONFLICT', 'این جعبه در انتظار دریافت نیست');
    const p = await findBySerial(data.code);
    if (p.shipmentId !== b.id) throw new ZiteError('CONFLICT', 'این بسته در این جعبه نیست');
    const checked = parseIds(b.checkedIds);
    if (!checked.includes(p.id)) checked.push(p.id);
    await zite.shipments.update({ id: b.id, record: { checkedIds: JSON.stringify(checked) } });
    return { serial: serialOf(p.serialNo) };
  });

export const receiveShipment = publicFn({ method: 'POST', description: 'Confirms receipt of a box, all at once or by scanned packages' })
  .validator(base.extend({ shipmentId: z.string(), mode: z.enum(['all', 'single']) }))
  .handler(async ({ data }) => {
    const { staff, loc, locs } = await requireStaff(data.token, { roles: WRITERS, loc: data.loc });
    const b = await zite.shipments.findOne({ id: data.shipmentId });
    if (!b || b.toLocationId !== loc!.id || b.status !== 'sent') throw new ZiteError('CONFLICT', 'این جعبه در انتظار دریافت نیست');
    const records = await fetchAll(offset => zite.packages.findAll({ filters: { shipmentId: b.id }, limit: 2000, offset }));
    const checked = parseIds(b.checkedIds);
    if (data.mode === 'single' && !checked.length) throw new ZiteError('BAD_REQUEST', 'هنوز بسته‌ای اسکن نشده است');
    const bad = records.find(p => !canTransition(p, 'receive'));
    if (bad) throw new ZiteError('CONFLICT', `وضعیت بسته ${serialOf(bad.serialNo)} با دریافت سازگار نیست`);
    const got = data.mode === 'all' ? records : records.filter(p => checked.includes(p.id));
    const miss = records.filter(p => !got.includes(p));
    await Promise.all([
      updatePackages(got.filter(p => transition(p, 'receive') === 'active').map(p => p.id), { status: 'active', locationId: loc!.id }, 'transit'),
      updatePackages(got.filter(p => transition(p, 'receive') === 'recalled').map(p => p.id), { status: 'recalled', locationId: loc!.id }, 'transit'),
      updatePackages(miss.map(p => p.id), { status: transition(miss[0] ?? { status: 'transit' }, 'receiveMissing'), locationId: loc!.id }),
    ]);
    await zite.shipments.update({ id: b.id, record: { status: miss.length ? 'partial' : 'done', receiveMode: data.mode, receivedAt: new Date().toISOString() } });
    if (b.requestId) await zite.requests.update({ id: b.requestId, record: { status: 'done' } });
    const code = boxCodeOf(b.boxNo);
    await logEvent(staff, { type: 'receive', summary: `دریافت ${code} از ${locName(locs, b.fromLocationId)}${miss.length ? ` (${miss.length} مغایرت)` : ''}`, locationId: loc!.id, packages: got, text: `دریافت در ${loc!.name}` });
    if (miss.length) await logEvent(staff, { type: 'missing', summary: `مفقودی ${miss.length} بسته در دریافت ${code}`, locationId: loc!.id, packages: miss, text: `مفقود در دریافت ${code}` });
    return { missing: miss.length };
  });

/* ---------- Requests ---------- */

export const getRequests = publicFn({ method: 'GET', description: 'Drug requests for a location, plus incoming ones for central warehouses' })
  .validator(base)
  .handler(async ({ data }) => {
    const { loc, locs, staff } = await requireStaff(data.token, { loc: data.loc });
    const [mine, incoming, items] = await Promise.all([
      zite.requests.findAll({ filters: { locationId: loc!.id }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 50 }),
      loc!.isCentral && staff.role !== 'viewer' ? zite.requests.findAll({ filters: { status: { in: ['new', 'prep'] } }, sort: [{ field: 'createdAt', direction: 'asc' }], limit: 200 }) : Promise.resolve({ records: [] }),
      itemsById(),
    ]);
    const view = (r: (typeof mine.records)[number]) => ({
      id: r.id,
      no: r.requestNo ?? 0,
      location: locName(locs, r.locationId),
      itemName: items.get(r.itemId ?? '')?.name ?? '—',
      quantity: r.quantity ?? 0,
      status: r.status ?? 'new',
      note: r.note ?? '',
      createdAt: r.createdAt ?? '',
    });
    return { mine: mine.records.map(view), incoming: incoming.records.map(view), canRequest: !loc!.isCentral && staff.role !== 'viewer' };
  });

export const createRequest = publicFn({ method: 'POST', description: 'Sends a drug request from a branch or farm to the central warehouse' })
  .validator(base.extend({ itemId: z.string(), quantity: z.number().int().min(1).max(1000), note: z.string().optional() }))
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { roles: WRITERS, loc: data.loc });
    if (loc!.isCentral) throw new ZiteError('BAD_REQUEST', 'انبار مرکزی درخواست ثبت نمی‌کند');
    const item = await zite.items.findOne({ id: data.itemId });
    if (!item) throw new ZiteError('NOT_FOUND', 'دارو پیدا نشد');
    await zite.requests.create({ record: { locationId: loc!.id, itemId: item.id, quantity: data.quantity, status: 'new', note: data.note ?? '', staffId: staff.id } });
    await logEvent(staff, { type: 'request', summary: `درخواست ${data.quantity} بسته ${item.name} از ${loc!.name}`, locationId: loc!.id });
    return { ok: true };
  });

export const prepareRequest = publicFn({ method: 'POST', description: 'Starts preparing a branch request by opening a box for it' })
  .validator(base.extend({ requestId: z.string() }))
  .handler(async ({ data }) => {
    const { staff, loc, locs } = await requireStaff(data.token, { roles: MANAGERS, loc: data.loc });
    if (!loc!.isCentral) throw new ZiteError('FORBIDDEN', 'فقط انبار مرکزی درخواست‌ها را آماده می‌کند');
    const r = await zite.requests.findOne({ id: data.requestId });
    if (!r || r.status !== 'new') throw new ZiteError('CONFLICT', 'این درخواست در انتظار نیست');
    const open = await zite.shipments.findOne({ filters: { fromLocationId: loc!.id, status: 'pack' } });
    if (open) throw new ZiteError('CONFLICT', 'ابتدا جعبه باز فعلی را ارسال کنید');
    const b = await zite.shipments.create({ record: { fromLocationId: loc!.id, toLocationId: r.locationId, status: 'pack', checkedIds: '[]', requestId: r.id } });
    await zite.requests.update({ id: r.id, record: { status: 'prep' } });
    await logEvent(staff, { type: 'box', summary: `آماده‌سازی درخواست #${r.requestNo} با ${boxCodeOf(b.boxNo)} برای ${locName(locs, r.locationId)}`, locationId: loc!.id, toLocationId: r.locationId });
    return { ok: true };
  });

export const rejectRequest = publicFn({ method: 'POST', description: 'Rejects a pending branch request' })
  .validator(base.extend({ requestId: z.string(), note: z.string().optional() }))
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { roles: MANAGERS, loc: data.loc });
    if (!loc!.isCentral) throw new ZiteError('FORBIDDEN', 'فقط انبار مرکزی');
    const r = await zite.requests.findOne({ id: data.requestId });
    if (!r || r.status !== 'new') throw new ZiteError('CONFLICT', 'این درخواست در انتظار نیست');
    await zite.requests.update({ id: r.id, record: { status: 'rej', note: data.note || r.note || '' } });
    await logEvent(staff, { type: 'request', summary: `رد درخواست #${r.requestNo}`, locationId: loc!.id });
    return { ok: true };
  });
