import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { MANAGERS, WRITERS, groupOf, locName, parseIds, requireStaff, resolveRole } from './auth.server';
import { newPublicId, qrPayload, signCode, verifyCode } from './qr.server';
import { claimPackage, fetchAll, findBySerial, itemsById, logEvent, nextStatus, parseBox, updatePackages } from './inventory.server';
import { inTransaction } from './tx.server';
import { canTransition, transition } from './package-state';
import { ROLE_NAMES, boxCodeOf, effStatus, serialOf } from './constants';
import type { Role } from './constants';
import { getSettings } from './settings.server';
import { dateToJalali, dateTimeFa } from './jalali';

/** Legacy flow: require scanning a raw box label before sending. Off by default (method B). */
const requireBoxScan = () => (process.env.SHIPMENT_REQUIRE_BOX_SCAN || process.env.ZITE_SHIPMENT_REQUIRE_BOX_SCAN) === 'true';

/** Human waybill number: S-<Jalali year of sending (or creation)>-<box number>. */
export const waybillOf = (boxNo?: number, at?: string | null) => `S-${dateToJalali(at ? new Date(at) : new Date())[0]}-${boxNo ?? '?'}`;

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
    const [drafts, incoming, outgoing] = await Promise.all([
      zite.shipments.findAll({ filters: { fromLocationId: loc!.id, status: 'pack' }, sort: [{ field: 'createdAt', direction: 'asc' }], limit: 50 }),
      zite.shipments.findAll({ filters: { toLocationId: loc!.id, status: 'sent' }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 50 }),
      zite.shipments.findAll({ filters: { fromLocationId: loc!.id, status: { in: ['sent', 'done', 'partial'] } }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 10 }),
    ]);
    const view = (b: (typeof drafts.records)[number]) => ({
      id: b.id,
      code: boxCodeOf(b.boxNo),
      waybill: waybillOf(b.boxNo, b.sentAt || b.createdAt),
      toId: b.toLocationId ?? '',
      label: b.labelCode ?? '',
      note: b.note ?? '',
      sender: b.senderName ? `${b.senderName} (${b.senderRole ?? ''})` : '',
      recipient: b.recipientName ?? '',
      receiver: b.receiverName ? `${b.receiverName} (${b.receiverRole ?? ''})` : '',
      status: b.status ?? 'pack',
      from: locName(locs, b.fromLocationId),
      to: locName(locs, b.toLocationId),
      sentAt: b.sentAt ?? '',
      checked: parseIds(b.checkedIds),
      requestId: b.requestId ?? '',
    });
    const destinations = locs.filter(l => l.active && !groupOf(loc!, locs).some(g => g.id === l.id)).map(l => ({ id: l.id, name: l.name }));
    const [staffRows, roleRows] = await Promise.all([fetchAll(offset => zite.staff.findAll({ filters: { active: true }, limit: 2000, offset, fields: ['name', 'role', 'locationIds', 'customRoleId'] })), zite.roles.findAll({ limit: 500 })]);
    const roleTitle = (s: { role?: string; customRoleId?: string }) => roleRows.records.find(r => r.id === s.customRoleId)?.name ?? ROLE_NAMES[s.role as Role] ?? s.role ?? '';
    // Possible recipients per destination: name and role only, and only for this location's destinations.
    const people: Record<string, { id: string; name: string; role: string }[]> = {};
    for (const d of destinations) people[d.id] = [];
    for (const s of staffRows) {
      const at = s.role === 'admin' ? destinations.map(d => d.id) : parseIds(s.locationIds).filter(id => id in people);
      for (const id of at) people[id].push({ id: s.id, name: s.name ?? '', role: roleTitle(s) });
    }
    return {
      drafts: await Promise.all(drafts.records.map(async b => ({ ...view(b), packages: await boxPackages(b.id) }))),
      requireBoxScan: requireBoxScan(),
      incoming: await Promise.all(incoming.records.map(async b => ({ ...view(b), packages: await boxPackages(b.id) }))),
      outgoing: outgoing.records.map(view),
      destinations,
      people,
    };
  });

export const createShipment = publicFn({ method: 'POST', description: 'Starts a new distribution box; the destination is chosen when it is sent' })
  .validator(base.extend({ to: z.string() }))
  .handler(async ({ data }) => {
    const { staff, loc, locs } = await requireStaff(data.token, { perm: 'send', roles: MANAGERS, loc: data.loc });
    if (!locs.some(l => l.id === data.to && l.active) || groupOf(loc!, locs).some(g => g.id === data.to)) throw new ZiteError('BAD_REQUEST', 'مقصد نامعتبر است (فقط محل‌های گروه دیگر)');
    // Manual boxes reuse an existing manual draft only; a request's own draft is never hijacked.
    const open = await zite.shipments.findAll({ filters: { fromLocationId: loc!.id, toLocationId: data.to, status: 'pack' }, limit: 50 });
    const same = open.records.find(s => !s.requestId);
    if (same) return { id: same.id };
    const b = await zite.shipments.create({ record: { fromLocationId: loc!.id, toLocationId: data.to, status: 'pack', checkedIds: '[]' } });
    await logEvent(staff, { type: 'box', summary: `پیش‌نویس حواله ${waybillOf(b.boxNo)} برای ${locName(locs, data.to)}`, locationId: loc!.id, toLocationId: data.to });
    return { id: b.id };
  });

export const addToShipment = publicFn({ method: 'POST', description: 'Adds a scanned package to the open box and locks it' })
  .validator(base.extend({ shipmentId: z.string(), code: z.string() }))
  .handler(async ({ data }) => {
    const { loc } = await requireStaff(data.token, { perm: 'send', roles: MANAGERS, loc: data.loc });
    const b = await zite.shipments.findOne({ id: data.shipmentId });
    if (!b || b.fromLocationId !== loc!.id || b.status !== 'pack') throw new ZiteError('CONFLICT', 'جعبه باز نیست');
    const p = await findBySerial(data.code);
    if (p.shipmentId === b.id && p.status === 'boxed') throw new ZiteError('CONFLICT', 'این بسته قبلاً در جعبه است');
    if (p.locationId !== loc!.id) throw new ZiteError('CONFLICT', 'این بسته در این محل نیست');
    const next = nextStatus({ ...p, serialNo: serialOf(p.serialNo) }, 'box', 'فراخوان‌شده، منقضی یا غیرفعال است و قابل ارسال نیست');
    await claimPackage(p.id, p.status ?? 'active', { status: next, shipmentId: b.id });
    return { serial: serialOf(p.serialNo) };
  });

export const findInboundBox = publicFn({ method: 'POST', description: 'Finds an incoming box from its scanned label or box code' })
  .validator(base.extend({ code: z.string().min(1).max(200) }))
  .handler(async ({ data }) => {
    const { loc } = await requireStaff(data.token, { perm: 'box-receive', roles: WRITERS, loc: data.loc });
    const code = await verifyCode(data.code);
    const wb = code.replace(/\s/g, '').match(/^S-\d{4}-(\d+)$/i);
    const boxNo = wb ? Number(wb[1]) : parseBox(code);
    const b = boxNo != null
      ? await zite.shipments.findOne({ filters: { boxNo, toLocationId: loc!.id, status: 'sent' } })
      : /^TAG-/.test(code) ? await zite.shipments.findOne({ filters: { labelCode: code, toLocationId: loc!.id, status: 'sent' } }) : undefined;
    if (!b) throw new ZiteError('NOT_FOUND', 'این جعبه در انتظار دریافت در این محل نیست');
    return { id: b.id };
  });

export const removeFromShipment = publicFn({ method: 'POST', description: 'Removes a wrongly scanned package from the open box' })
  .validator(base.extend({ shipmentId: z.string(), packageId: z.string() }))
  .handler(async ({ data }) => {
    const { loc } = await requireStaff(data.token, { perm: 'send', roles: MANAGERS, loc: data.loc });
    const [b, p] = await Promise.all([zite.shipments.findOne({ id: data.shipmentId }), zite.packages.findOne({ id: data.packageId })]);
    if (!b || b.fromLocationId !== loc!.id || b.status !== 'pack' || !p || p.shipmentId !== b.id) throw new ZiteError('CONFLICT', 'حذف ممکن نیست');
    await claimPackage(p.id, p.status ?? 'boxed', { status: nextStatus({ ...p, serialNo: serialOf(p.serialNo) }, 'unbox', 'در جعبه نیست'), shipmentId: '' });
    return { ok: true };
  });

export const cancelShipment = publicFn({ method: 'POST', description: 'Deletes an empty open box' })
  .validator(base.extend({ shipmentId: z.string() }))
  .handler(async ({ data }) => {
    const { loc } = await requireStaff(data.token, { perm: 'send', roles: MANAGERS, loc: data.loc });
    const b = await zite.shipments.findOne({ id: data.shipmentId });
    if (!b || b.fromLocationId !== loc!.id || b.status !== 'pack') throw new ZiteError('CONFLICT', 'جعبه باز نیست');
    const { records } = await zite.packages.findAll({ filters: { shipmentId: b.id }, limit: 1 });
    if (records.length) throw new ZiteError('CONFLICT', 'ابتدا بسته‌ها را از جعبه خارج کنید');
    await zite.shipments.delete({ id: b.id });
    if (b.requestId) await zite.requests.update({ id: b.requestId, record: { status: 'ok' } });
    return { ok: true };
  });

export const generateBoxLabels = publicFn({ method: 'POST', description: 'Makes printable raw QR labels to stick on boxes before sending' })
  .validator(z.object({ token: z.string(), count: z.number().int().min(1).max(100) }))
  .handler(async ({ data }) => {
    await requireStaff(data.token, { perm: 'send', roles: MANAGERS });
    return Promise.all(Array.from({ length: data.count }, async () => {
      const code = `TAG-${newPublicId().slice(0, 8)}`;
      return { code, qr: await qrPayload(await signCode(code)) };
    }));
  });

/** A scanned raw box label → "TAG-XXXXXXXX", or a clear error. */
async function labelOf(raw: string) {
  const code = await verifyCode(raw);
  if (!/^TAG-[A-Z2-9]{8}$/.test(code)) throw new ZiteError('BAD_REQUEST', 'این QR برچسب خام جعبه نیست');
  return code;
}

export const sendShipment = publicFn({ method: 'POST', description: 'Closes a box and sends it: destination, recipient, raw QR label and a note' })
  .validator(base.extend({ shipmentId: z.string(), to: z.string().optional(), labelCode: z.string().max(100).optional(), recipientStaffId: z.string().optional(), note: z.string().max(500).optional() }))
  .handler(async ({ data }) => {
    const { staff, loc, locs } = await requireStaff(data.token, { perm: 'send', roles: MANAGERS, loc: data.loc });
    const b = await zite.shipments.findOne({ id: data.shipmentId });
    if (!b || b.fromLocationId !== loc!.id || b.status !== 'pack') throw new ZiteError('CONFLICT', 'جعبه باز نیست');
    const to = data.to || b.toLocationId || '';
    if (!locs.some(l => l.id === to && l.active) || groupOf(loc!, locs).some(g => g.id === to)) throw new ZiteError('BAD_REQUEST', 'مقصد نامعتبر است');
    if (requireBoxScan() && !data.labelCode) throw new ZiteError('BAD_REQUEST', 'برچسب جعبه را اسکن کنید');
    const labelCode = data.labelCode ? await labelOf(data.labelCode) : null;
    if (labelCode) {
      const used = await zite.shipments.findOne({ filters: { labelCode } });
      if (used && used.id !== b.id) throw new ZiteError('CONFLICT', 'این برچسب قبلاً روی جعبه دیگری استفاده شده؛ برچسب تازه بزنید');
    }
    let recipientName = '';
    if (data.recipientStaffId) {
      const r = await zite.staff.findOne({ id: data.recipientStaffId });
      if (!r || !r.active) throw new ZiteError('BAD_REQUEST', 'تحویل‌گیرنده نامعتبر است');
      recipientName = `${r.name ?? ''} (${(await resolveRole(r)).roleTitle})`;
    }
    const records = await fetchAll(offset => zite.packages.findAll({ filters: { shipmentId: b.id }, limit: 2000, offset }));
    if (!records.length) throw new ZiteError('BAD_REQUEST', 'جعبه خالی است');
    const blocked = records.filter(p => !canTransition(p, 'send'));
    if (blocked.length) throw new ZiteError('CONFLICT', `بسته‌های ${blocked.map(p => serialOf(p.serialNo)).join('، ')} فراخوان‌شده یا منقضی‌اند؛ آن‌ها را خارج کنید`);
    const dest = locName(locs, to);
    const boxRecord = { status: 'sent', sentAt: new Date().toISOString(), toLocationId: to, labelCode, note: data.note?.trim() || null, recipientStaffId: data.recipientStaffId || null, recipientName: recipientName || null, senderName: staff.name ?? '', senderRole: staff.roleTitle };
    // One transaction (PostgreSQL): the box is sent and every package goes in transit, or nothing changes.
    await inTransaction(async () => {
      // Compare-and-set on the box first, so the same box can't be sent twice at once.
      const cas = (zite.shipments as unknown as { updateIf?: (o: { id: string; expect: Record<string, unknown>; record: typeof boxRecord }) => Promise<boolean> }).updateIf;
      if (cas) {
        if (!(await cas({ id: b.id, expect: { status: 'pack' }, record: boxRecord }))) throw new ZiteError('CONFLICT', 'این جعبه همین حالا ارسال شد');
      } else await zite.shipments.update({ id: b.id, record: boxRecord });
      await updatePackages(records.map(p => p.id), { status: 'transit' }, 'boxed');
      if (b.requestId) await zite.requests.update({ id: b.requestId, record: { status: 'sent' } });
      await logEvent(staff, { type: 'send', summary: `ارسال حواله ${waybillOf(b.boxNo)} به ${dest} (${records.length} بسته)${recipientName ? ` · تحویل‌گیرنده: ${recipientName}` : ''}`, locationId: loc!.id, toLocationId: to, packages: records, text: `ارسال با حواله ${waybillOf(b.boxNo)} به ${dest}` });
    });
    return { ok: true, id: b.id };
  });

export const checkInbound = publicFn({ method: 'POST', description: 'Marks a scanned package as present while receiving a box one by one' })
  .validator(base.extend({ shipmentId: z.string(), code: z.string() }))
  .handler(async ({ data }) => {
    const { loc } = await requireStaff(data.token, { perm: 'box-receive', roles: WRITERS, loc: data.loc });
    const b = await zite.shipments.findOne({ id: data.shipmentId });
    if (!b || b.toLocationId !== loc!.id || b.status !== 'sent') throw new ZiteError('CONFLICT', 'این جعبه در انتظار دریافت نیست');
    const p = await findBySerial(data.code);
    if (p.shipmentId !== b.id) throw new ZiteError('CONFLICT', 'این بسته در این جعبه نیست');
    const checked = parseIds(b.checkedIds);
    if (!checked.includes(p.id)) checked.push(p.id);
    await zite.shipments.update({ id: b.id, record: { checkedIds: JSON.stringify(checked) } });
    return { serial: serialOf(p.serialNo) };
  });

export const receiveShipment = publicFn({ method: 'POST', description: 'Confirms receipt of a box: everything accepted by default, with explicit mismatched packages marked missing' })
  .validator(base.extend({ shipmentId: z.string(), mode: z.enum(['all', 'single', 'mark']), missingIds: z.array(z.string()).max(2000).optional() }))
  .handler(async ({ data }) => {
    const { staff, loc, locs } = await requireStaff(data.token, { perm: 'box-receive', roles: WRITERS, loc: data.loc });
    const b = await zite.shipments.findOne({ id: data.shipmentId });
    if (!b || b.toLocationId !== loc!.id || b.status !== 'sent') throw new ZiteError('CONFLICT', 'این جعبه در انتظار دریافت نیست');
    const records = await fetchAll(offset => zite.packages.findAll({ filters: { shipmentId: b.id }, limit: 2000, offset }));
    const checked = parseIds(b.checkedIds);
    const marked = new Set(data.mode === 'mark' ? data.missingIds ?? [] : []);
    if (data.mode === 'mark' && [...marked].some(id => !records.some(p => p.id === id))) throw new ZiteError('BAD_REQUEST', 'بستهٔ انتخابی برای مغایرت در این جعبه نیست');
    if (data.mode === 'single' && !checked.length) throw new ZiteError('BAD_REQUEST', 'هنوز بسته‌ای اسکن نشده است');
    const bad = records.find(p => !canTransition(p, 'receive'));
    if (bad) throw new ZiteError('CONFLICT', `وضعیت بسته ${serialOf(bad.serialNo)} با دریافت سازگار نیست`);
    const got = data.mode === 'all' ? records : data.mode === 'single' ? records.filter(p => checked.includes(p.id)) : records.filter(p => !marked.has(p.id));
    const miss = records.filter(p => !got.includes(p));
    await Promise.all([
      updatePackages(got.filter(p => transition(p, 'receive') === 'active').map(p => p.id), { status: 'active', locationId: loc!.id }, 'transit'),
      updatePackages(got.filter(p => transition(p, 'receive') === 'recalled').map(p => p.id), { status: 'recalled', locationId: loc!.id }, 'transit'),
      updatePackages(miss.map(p => p.id), { status: transition(miss[0] ?? { status: 'transit' }, 'receiveMissing'), locationId: loc!.id }),
    ]);
    await zite.shipments.update({ id: b.id, record: { status: miss.length ? 'partial' : 'done', receiveMode: data.mode, receivedAt: new Date().toISOString(), receiverName: staff.name ?? '', receiverRole: staff.roleTitle } });
    if (b.requestId) await zite.requests.update({ id: b.requestId, record: { status: 'done' } });
    const code = boxCodeOf(b.boxNo);
    await logEvent(staff, { type: 'receive', summary: `دریافت ${code} از ${locName(locs, b.fromLocationId)}${miss.length ? ` (${miss.length} مغایرت)` : ''}`, locationId: loc!.id, packages: got, text: `دریافت در ${loc!.name}` });
    if (miss.length) await logEvent(staff, { type: 'missing', summary: `مفقودی ${miss.length} بسته در دریافت ${code}`, locationId: loc!.id, packages: miss, text: `مفقود در دریافت ${code}` });
    return { missing: miss.length };
  });

export const getWaybill = publicFn({ method: 'GET', description: 'Printable waybill (A4) of a box: origin, destination, people and grouped contents with QR' })
  .validator(base.extend({ shipmentId: z.string(), reprint: z.boolean().optional() }))
  .handler(async ({ data }) => {
    const { staff, loc, locs } = await requireStaff(data.token, { loc: data.loc });
    const b = await zite.shipments.findOne({ id: data.shipmentId });
    if (!b || (b.fromLocationId !== loc!.id && b.toLocationId !== loc!.id)) throw new ZiteError('NOT_FOUND', 'حواله پیدا نشد');
    const [records, items] = await Promise.all([fetchAll(offset => zite.packages.findAll({ filters: { shipmentId: b.id }, limit: 2000, offset })), itemsById()]);
    const lines = new Map<string, { item: string; maker: string; supplier: string; batch: string; expiry: string; count: number }>();
    for (const p of records) {
      const k = `${p.itemId}|${p.batchNumber}`;
      const it = items.get(p.itemId ?? '');
      const l = lines.get(k) ?? { item: it?.name ?? '—', maker: '', supplier: '', batch: p.batchNumber ?? '', expiry: p.expiryDate ?? '', count: 0 };
      l.count++;
      lines.set(k, l);
    }
    const [makers, sups, batches] = await Promise.all([zite.manufacturers.findAll({ limit: 2000 }), zite.suppliers.findAll({ limit: 2000 }), zite.batches.findAll({ limit: 2000 })]);
    for (const [k, l] of lines) {
      const sample = records.find(p => `${p.itemId}|${p.batchNumber}` === k);
      l.maker = makers.records.find(m => m.id === items.get(k.split('|')[0])?.manufacturerId)?.name ?? '';
      const batch = (sample?.batchId ? batches.records.find(b => b.id === sample.batchId) : undefined) ?? batches.records.find(b => b.itemId === sample?.itemId && b.batchNumber === sample?.batchNumber);
      l.supplier = (batch?.supplierId ? (sups.records.find(s => s.id === batch.supplierId)?.name ?? '') : '') || batch?.supplier || '';
    }
    if (data.reprint) await logEvent(staff, { type: 'label_reprint', summary: `چاپ مجدد حواله ${waybillOf(b.boxNo, b.sentAt || b.createdAt)}`, locationId: loc!.id });
    return {
      waybill: waybillOf(b.boxNo, b.sentAt || b.createdAt),
      qr: await qrPayload(await signCode(boxCodeOf(b.boxNo))),
      from: locName(locs, b.fromLocationId),
      to: locName(locs, b.toLocationId),
      date: dateTimeFa(b.sentAt || b.createdAt),
      status: b.status ?? 'pack',
      sender: b.senderName ? `${b.senderName} (${b.senderRole ?? ''})` : `${staff.name} (${staff.roleTitle})`,
      recipient: b.recipientName ?? '',
      receiver: b.receiverName ? `${b.receiverName} (${b.receiverRole ?? ''})` : '',
      note: b.note ?? '',
      total: records.length,
      lines: [...lines.values()].sort((a, c) => a.item.localeCompare(c.item, 'fa')),
    };
  });
