import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { MANAGERS, WRITERS, locName, requireStaff } from './auth.server';
import type { Loc } from './auth.server';
import { itemsById, logEvent } from './inventory.server';
import { FILE_RE, MAX_FILE_BYTES, fileBytes } from './invoices.server';
import { boxCodeOf } from './constants';
import { pushNotifications } from './compliance.server';

const notify = (r: { id: string; requestNo?: number }, step: string, locationId: string, title: string, body: string, severity: 'bad' | 'warn' | 'info' = 'info') =>
  pushNotifications([{ kind: 'request', severity, title, body, dedupeKey: `req:${r.id}:${step}`, locationId }]).catch(e => console.error('request notify failed', e));

const base = z.object({ token: z.string(), loc: z.string() });
const file = z.object({ name: z.string().max(200), data: z.string().max(9_000_000) });
const qty = z.number().int().min(1).max(1000);
const now = () => new Date().toISOString();

/** Where a location may ask for drugs: any central warehouse, plus its own parent. */
const sourcesFor = (locs: Loc[], from: Loc) => locs.filter(l => l.active && l.id !== from.id && (l.isCentral || l.id === from.parentId));
/** Legacy requests had no source; they belong to central warehouses. */
const isSource = (r: { toLocationId?: string }, loc: Loc) => (r.toLocationId ? r.toLocationId === loc.id : loc.isCentral);

function toFiles(files: z.infer<typeof file>[]) {
  return files.map(f => {
    const m = FILE_RE.exec(f.data);
    if (!m) throw new ZiteError('BAD_REQUEST', `فایل «${f.name}» باید عکس یا PDF باشد`);
    const size = fileBytes(m[2]);
    if (size > MAX_FILE_BYTES) throw new ZiteError('BAD_REQUEST', `فایل «${f.name}» بزرگ‌تر از ۶ مگابایت است`);
    return { name: f.name, mimeType: m[1], size, data: f.data };
  });
}

async function loadRequest(id: string) {
  const r = await zite.requests.findOne({ id });
  if (!r) throw new ZiteError('NOT_FOUND', 'درخواست پیدا نشد');
  return r;
}

export const getRequests = publicFn({ method: 'GET', description: 'Drug requests sent by a location and those sent to it, with their full history' })
  .validator(base)
  .handler(async ({ data }) => {
    const { loc, locs, staff } = await requireStaff(data.token, { loc: data.loc });
    const [mine, incoming, items] = await Promise.all([
      zite.requests.findAll({ filters: { locationId: loc!.id }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 200 }),
      zite.sql({
        query: `SELECT "id" FROM "Requests" WHERE "toLocationId" = $1 OR ("toLocationId" IS NULL AND $2) ORDER BY "createdAt" DESC LIMIT 200`,
        params: [loc!.id, loc!.isCentral],
      }),
      itemsById(),
    ]);
    const inIds = (incoming.rows as { id: string }[]).map(r => r.id);
    const inRecs = inIds.length ? (await zite.requests.findAll({ filters: { id: { in: inIds } }, sort: [{ field: 'createdAt', direction: 'desc' }], limit: 200 })).records : [];
    const allIds = [...new Set([...mine.records.map(r => r.id), ...inRecs.map(r => r.id)])];
    const boxes = allIds.length ? (await zite.shipments.findAll({ filters: { requestId: { in: allIds }, status: 'pack' }, limit: 200, fields: ['id', 'requestId'] })).records : [];
    const boxOf = new Map(boxes.map(b => [b.requestId ?? '', b.id]));
    const view = (r: (typeof mine.records)[number]) => ({
      id: r.id,
      no: r.requestNo ?? 0,
      from: locName(locs, r.locationId),
      to: r.toLocationId ? locName(locs, r.toLocationId) : 'انبار مرکزی',
      itemId: r.itemId ?? '',
      itemName: items.get(r.itemId ?? '')?.name ?? '—',
      quantity: r.quantity ?? 0,
      approvedQty: r.approvedQty ?? null,
      status: r.status ?? 'new',
      note: r.note ?? '',
      staffName: r.staffName ?? '',
      staffId: r.staffId ?? '',
      groupId: r.groupId ?? '',
      partial: r.approvedQty != null && r.approvedQty < (r.quantity ?? 0),
      decidedBy: r.decidedBy ?? '',
      decidedAt: r.decidedAt ?? '',
      decisionNote: r.decisionNote ?? '',
      fileCount: Number(r.fileCount ?? 0),
      boxId: boxOf.get(r.id) ?? '',
      createdAt: r.createdAt ?? '',
      updatedAt: r.updatedAt ?? '',
    });
    const writer = staff.role !== 'viewer';
    return {
      mine: mine.records.map(view),
      incoming: inRecs.map(view),
      sources: sourcesFor(locs, loc!).map(l => ({ id: l.id, name: l.name, isParent: l.id === loc!.parentId })),
      canRequest: writer && !loc!.isCentral,
      meId: staff.id,
      canDecide: (MANAGERS as readonly string[]).includes(staff.role),
    };
  });

const line = z.object({ itemId: z.string().min(1, { error: 'دارو را انتخاب کنید' }), quantity: qty });

export const createRequest = publicFn({ method: 'POST', description: 'Sends a drug request for a single drug to a chosen source warehouse, optionally with a prescription attached' })
  .validator(base.extend({ toLocationId: z.string().min(1, { error: 'مقصد درخواست را انتخاب کنید' }), lines: z.array(line).max(20).optional(), itemId: z.string().optional(), quantity: qty.optional(), note: z.string().max(1000).optional(), files: z.array(file).max(3).default([]) }))
  .handler(async ({ data }) => {
    const { staff, loc, locs } = await requireStaff(data.token, { perm: 'request', roles: WRITERS, loc: data.loc });
    if (!staff.canRequest) throw new ZiteError('FORBIDDEN', `نقش «${staff.roleTitle}» اجازهٔ ثبت درخواست دارو ندارد`);
    if (loc!.isCentral) throw new ZiteError('BAD_REQUEST', 'انبار مرکزی درخواست ثبت نمی‌کند');
    const to = sourcesFor(locs, loc!).find(l => l.id === data.toLocationId);
    if (!to) throw new ZiteError('BAD_REQUEST', 'از این محل نمی‌توان درخواست کرد');
    const raw = data.lines?.length ? data.lines : data.itemId && data.quantity ? [{ itemId: data.itemId, quantity: data.quantity }] : [];
    if (!raw.length) throw new ZiteError('BAD_REQUEST', 'دارو را انتخاب کنید');
    const merged = new Map<string, number>();
    for (const l of raw) merged.set(l.itemId, (merged.get(l.itemId) ?? 0) + l.quantity);
    if (merged.size > 1) throw new ZiteError('BAD_REQUEST', 'هر درخواست فقط برای یک دارو ثبت می‌شود؛ برای داروی دیگر درخواست جدا بفرستید');
    const items = await itemsById();
    const lines = [...merged].map(([itemId, quantity]) => {
      const item = items.get(itemId);
      if (!item) throw new ZiteError('NOT_FOUND', 'دارو پیدا نشد');
      if (quantity > 1000) throw new ZiteError('BAD_REQUEST', `تعداد ${item.name} بیش از ۱۰۰۰ است`);
      return { item, quantity };
    });
    const files = toFiles(data.files);
    const note = data.note?.trim() ?? '';
    const { records } = await zite.requests.bulkCreate({
      records: lines.map(l => ({ locationId: loc!.id, toLocationId: to.id, itemId: l.item.id, quantity: l.quantity, status: 'new', note, staffId: staff.id, staffName: staff.name, fileCount: files.length, groupId: null, updatedAt: now() })),
    });
    const first = records[0];
    if (files.length) await zite.requestFiles.bulkCreate({ records: files.map(f => ({ ...f, requestId: first.id })) });
    const what = lines.map(l => `${l.quantity} بسته ${l.item.name}`).join('، ');
    const nos = records.map(r => `#${r.requestNo}`).join(' ');
    await notify(first, 'new', to.id, `درخواست تازه ${nos} از ${loc!.name}`, what, 'warn');
    await logEvent(staff, { type: 'request', summary: `درخواست ${nos}: ${what} از ${loc!.name} به ${to.name}`, locationId: loc!.id, toLocationId: to.id });
    return { ok: true, no: first.requestNo, nos: records.map(r => r.requestNo) };
  });

export const editRequest = publicFn({ method: 'POST', description: 'Lets the requester change or cancel a request that has not been reviewed yet' })
  .validator(base.extend({ requestId: z.string(), quantity: qty.optional(), note: z.string().max(1000).optional(), cancel: z.boolean().optional() }))
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { perm: 'request', roles: WRITERS, loc: data.loc });
    const r = await loadRequest(data.requestId);
    if (r.locationId !== loc!.id) throw new ZiteError('FORBIDDEN', 'این درخواست مربوط به این محل نیست');
    if (r.status !== 'new') throw new ZiteError('CONFLICT', 'درخواست بررسی شده و دیگر قابل تغییر نیست');
    if (data.cancel) {
      await zite.requests.update({ id: r.id, record: { status: 'cancel', updatedAt: now() } });
      await notify(r, 'cancel', r.toLocationId ?? '', `درخواست #${r.requestNo} لغو شد`, `${loc!.name} · ${staff.name}`);
      await logEvent(staff, { type: 'request', summary: `لغو درخواست #${r.requestNo}`, locationId: loc!.id });
      return { ok: true };
    }
    await zite.requests.update({ id: r.id, record: { quantity: data.quantity ?? r.quantity ?? 1, note: data.note ?? r.note ?? '', updatedAt: now() } });
    await logEvent(staff, { type: 'request', summary: `ویرایش درخواست #${r.requestNo}`, locationId: loc!.id });
    return { ok: true };
  });

export const decideRequest = publicFn({ method: 'POST', description: 'The source warehouse approves (optionally with a changed quantity) or rejects a request with a reason' })
  .validator(base.extend({ requestId: z.string(), decision: z.enum(['approve', 'reject']), approvedQty: qty.optional(), note: z.string().max(1000).optional() }))
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { perm: 'requests-review', roles: MANAGERS, loc: data.loc });
    const r = await loadRequest(data.requestId);
    if (!isSource(r, loc!)) throw new ZiteError('FORBIDDEN', 'این درخواست به این محل ارسال نشده');
    if (r.status !== 'new' && r.status !== 'ok') throw new ZiteError('CONFLICT', 'این درخواست دیگر قابل بررسی نیست');
    const note = data.note?.trim() ?? '';
    if (data.decision === 'reject' && !note) throw new ZiteError('BAD_REQUEST', 'علت رد را بنویسید');
    const approved = data.approvedQty ?? r.quantity ?? 1;
    await zite.requests.update({
      id: r.id,
      record: { status: data.decision === 'approve' ? 'ok' : 'rej', approvedQty: data.decision === 'approve' ? approved : null, decidedBy: staff.name, decidedAt: now(), decisionNote: note, updatedAt: now() },
    });
    const what = data.decision === 'approve' ? `تایید درخواست #${r.requestNo}${approved !== r.quantity ? ` با تعداد ${approved} (درخواستی ${r.quantity})` : ''}` : `رد درخواست #${r.requestNo}: ${note}`;
    await notify(r, data.decision, r.locationId ?? '', data.decision === 'approve' ? (approved < (r.quantity ?? 0) ? `درخواست #${r.requestNo} جزئی تایید شد` : `درخواست #${r.requestNo} تایید شد`) : `درخواست #${r.requestNo} رد شد`, data.decision === 'approve' ? `${approved} از ${r.quantity} بسته · ${staff.name}` : note, data.decision === 'approve' ? 'info' : 'bad');
    await logEvent(staff, { type: 'request', summary: what, locationId: loc!.id, toLocationId: r.locationId });
    return { ok: true };
  });

export const prepareRequest = publicFn({ method: 'POST', description: 'Approves (if still new) and starts preparing a request by opening its own box addressed to the requester' })
  .validator(base.extend({ requestId: z.string() }))
  .handler(async ({ data }) => {
    const { staff, loc, locs } = await requireStaff(data.token, { perm: 'requests-review', roles: MANAGERS, loc: data.loc });
    const r = await loadRequest(data.requestId);
    if (!isSource(r, loc!)) throw new ZiteError('FORBIDDEN', 'این درخواست به این محل ارسال نشده');
    if (r.status === 'rej' || r.status === 'cancel') throw new ZiteError('CONFLICT', 'این درخواست رد یا لغو شده و قابل آماده‌سازی نیست');
    if (r.status === 'sent' || r.status === 'done') throw new ZiteError('CONFLICT', 'این درخواست قبلاً ارسال شده است');
    // Each request owns its box; other open boxes for the same destination stay untouched.
    const open = await zite.shipments.findAll({ filters: { fromLocationId: loc!.id, toLocationId: r.locationId, status: 'pack' }, limit: 50 });
    const mine = open.records.find(s => s.requestId === r.id);
    if (mine) {
      if (r.status !== 'prep') await zite.requests.update({ id: r.id, record: { status: 'prep', toLocationId: loc!.id, updatedAt: now() } });
      return { ok: true, boxId: mine.id };
    }
    const b = await zite.shipments.create({ record: { fromLocationId: loc!.id, toLocationId: r.locationId, status: 'pack', checkedIds: '[]', requestId: r.id } });
    await zite.requests.update({
      id: r.id,
      record: { status: 'prep', toLocationId: loc!.id, approvedQty: r.approvedQty ?? r.quantity, decidedBy: r.decidedBy || staff.name, decidedAt: r.decidedAt || now(), updatedAt: now() },
    });
    await notify(r, 'prep', r.locationId ?? '', `درخواست #${r.requestNo} در حال آماده‌سازی است`, `${loc!.name} · ${staff.name}`);
    await logEvent(staff, { type: 'box', summary: `آماده‌سازی درخواست #${r.requestNo} با ${boxCodeOf(b.boxNo)} برای ${locName(locs, r.locationId)}`, locationId: loc!.id, toLocationId: r.locationId });
    return { ok: true, boxId: b.id };
  });

async function canSee(token: string, loc: string, requestId: string) {
  const { loc: l } = await requireStaff(token, { loc });
  const r = await loadRequest(requestId);
  if (r.locationId !== l!.id && !isSource(r, l!)) throw new ZiteError('FORBIDDEN', 'دسترسی به این درخواست ندارید');
  return r;
}

/** Prescriptions are stored once, on the first line of a multi-drug request. */
async function groupIds(r: { id: string; groupId?: string }) {
  if (!r.groupId) return [r.id];
  const { records } = await zite.requests.findAll({ filters: { groupId: r.groupId }, fields: ['id'], limit: 50 });
  return records.map(x => x.id);
}

export const listRequestFiles = publicFn({ method: 'GET', description: 'Lists the prescriptions attached to a request' })
  .validator(base.extend({ requestId: z.string() }))
  .handler(async ({ data }) => {
    const ids = await groupIds(await canSee(data.token, data.loc, data.requestId));
    const { records } = await zite.requestFiles.findAll({ filters: { requestId: { in: ids } }, fields: ['name', 'mimeType', 'size'], limit: 10 });
    return records.map(f => ({ id: f.id, name: f.name ?? '', mimeType: f.mimeType ?? '' }));
  });

export const getRequestFile = publicFn({ method: 'GET', description: 'Returns one attached prescription' })
  .validator(base.extend({ requestId: z.string(), fileId: z.string() }))
  .handler(async ({ data }) => {
    const ids = await groupIds(await canSee(data.token, data.loc, data.requestId));
    const f = await zite.requestFiles.findOne({ id: data.fileId });
    if (!f || !ids.includes(f.requestId ?? '')) throw new ZiteError('NOT_FOUND', 'فایل پیدا نشد');
    return { name: f.name ?? 'file', mimeType: f.mimeType ?? '', data: f.data ?? '' };
  });
