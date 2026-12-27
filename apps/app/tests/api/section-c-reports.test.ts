/* eslint-disable @typescript-eslint/no-explicit-any */
// Section C sweep (C4, C8/C10, C9/C15, C11/C14): role snapshots on boxes/waybills/receive, partial receipt with
// missing packages, request reject-with-reason / cancel / notifications, and the reports (requests, receives,
// consumption filters, Tehran-day date range, goods-only movements, admin-only system log). Real server functions on PostgreSQL.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o?: { data: Record<string, unknown> }) => Promise<any>;

describe.skipIf(!enabled)('section C sweep — reports, role snapshots and request decisions', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool, getPool } = await import('../../standalone/platform/db/postgres');
  const { sha256, randomToken } = await import('../../src/lib/crypto.server');
  const { fa } = await import('../../src/lib/jalali');
  const rep = await import('../../src/lib/reports.functions');
  const ship = await import('../../src/lib/shipping.functions');
  const req = await import('../../src/lib/requests.functions');
  const fn = (f: unknown) => f as Call;

  const tag = `cs-${Date.now() % 1e6}`;
  let central = '';
  let branch = '';
  let itemId = '';
  let itemName = '';
  let item2Id = '';
  const tok: Record<string, string> = {};
  const box = { id: '', no: 0, p1: 0, p2: 0 };
  const reqIds: { rej: string; cancel: string } = { rej: '', cancel: '' };

  const session = async (key: string, name: string, role: string, locs: string[]) => {
    const s = await zite.staff.create({ record: { name: `${tag}-${name}`, phone: null, role, locationIds: JSON.stringify(locs), active: true, username: null, passwordHash: null } as any });
    const t = randomToken();
    await zite.sessions.create({ record: { token: await sha256(t), staffId: s.id, expiresAt: new Date(Date.now() + 3600_000).toISOString() } as any });
    tok[key] = t;
    return s.id;
  };
  const mkPkg = async () =>
    zite.packages.create({ record: { itemId, batchId: null, batchNumber: `${tag}-b`, expiryDate: '2031-01-01', locationId: central, status: 'active', recallFlag: false } as any });

  beforeAll(async () => {
    central = (await zite.locations.create({ record: { name: `${tag}-central`, kind: 'warehouse', parentId: null, isCentral: true, active: true } as any })).id;
    branch = (await zite.locations.create({ record: { name: `${tag}-branch`, kind: 'branch', parentId: null, isCentral: false, active: true } as any })).id;
    itemName = `${tag}-دارو`;
    itemId = (await zite.items.create({ record: { name: itemName, category: '', unit: '', minStock: 0, storage: '', withdrawalDays: 0, active: true } as any })).id;
    item2Id = (await zite.items.create({ record: { name: `${tag}-دارو۲`, category: '', unit: '', minStock: 0, storage: '', withdrawalDays: 0, active: true } as any })).id;
    await session('admin', 'admin', 'admin', [central]);
    await session('keeper', 'keeper', 'keeper', [central]);
    await session('branch', 'branch', 'branch', [branch]);
    await session('viewer', 'viewer', 'viewer', [central]);
  });
  afterAll(async () => {
    await closePool();
  });

  it('C4 / C8 / C10: the box snapshots sender and receiver name + role; a mismatch marks the unscanned package missing', async () => {
    const p1 = await mkPkg();
    const p2 = await mkPkg();
    box.p1 = p1.serialNo ?? 0;
    box.p2 = p2.serialNo ?? 0;
    const b = await fn(ship.createShipment)({ data: { token: tok.keeper, loc: central, to: branch } });
    box.id = b.id;
    await fn(ship.addToShipment)({ data: { token: tok.keeper, loc: central, shipmentId: box.id, code: `P-${p1.serialNo}` } });
    await fn(ship.addToShipment)({ data: { token: tok.keeper, loc: central, shipmentId: box.id, code: `P-${p2.serialNo}` } });
    // nothing moves before the send; nothing moves before the receive
    expect((await zite.packages.findOne({ id: p1.id }))).toMatchObject({ status: 'boxed', locationId: central });
    await fn(ship.sendShipment)({ data: { token: tok.keeper, loc: central, shipmentId: box.id, to: branch } });
    expect((await zite.packages.findOne({ id: p1.id }))).toMatchObject({ status: 'transit', locationId: central });
    const sent = await zite.shipments.findOne({ id: box.id });
    box.no = sent!.boxNo!;
    expect(sent).toMatchObject({ status: 'sent', senderName: `${tag}-keeper`, senderRole: 'انباردار' });

    const incoming = await fn(ship.getShipping)({ data: { token: tok.branch, loc: branch } });
    const inc = incoming.incoming.find((x: any) => x.id === box.id);
    expect(inc.sender).toBe(`${tag}-keeper (انباردار)`);
    expect(inc.waybill).toMatch(/^S-\d{4}-\d+$/);
    const wbBefore = await fn(ship.getWaybill)({ data: { token: tok.keeper, loc: central, shipmentId: box.id } });
    expect(wbBefore).toMatchObject({ waybill: inc.waybill, sender: `${tag}-keeper (انباردار)`, receiver: '', total: 2, status: 'sent' });

    // branch scans one of two packages and confirms → the other is recorded as missing, never silently added to stock
    await fn(ship.checkInbound)({ data: { token: tok.branch, loc: branch, shipmentId: box.id, code: `P-${p1.serialNo}` } });
    const res = await fn(ship.receiveShipment)({ data: { token: tok.branch, loc: branch, shipmentId: box.id, mode: 'single' } });
    expect(res.missing).toBe(1);
    expect((await zite.packages.findOne({ id: p1.id }))).toMatchObject({ status: 'active', locationId: branch });
    expect((await zite.packages.findOne({ id: p2.id }))).toMatchObject({ status: 'missing', locationId: branch });
    expect(await zite.shipments.findOne({ id: box.id })).toMatchObject({ status: 'partial', receiveMode: 'single', receiverName: `${tag}-branch`, receiverRole: 'کاربر شعبه/مزرعه' });
    const wbAfter = await fn(ship.getWaybill)({ data: { token: tok.keeper, loc: central, shipmentId: box.id } });
    expect(wbAfter).toMatchObject({ receiver: `${tag}-branch (کاربر شعبه/مزرعه)`, sender: `${tag}-keeper (انباردار)` });
  });

  it('C11: the receive report lists the missing package and both roles; the shipments report carries the role snapshots', async () => {
    const rec = await fn(rep.getReport)({ data: { token: tok.admin, kind: 'receives', locationId: branch } });
    expect(rec.columns).toEqual(expect.arrayContaining(['مفقود', 'سریال‌های مفقود', 'فرستنده', 'دریافت‌کننده']));
    const row = rec.rows.find((r: any[]) => r[1] === `BOX-${box.no}`);
    expect(row).toBeTruthy();
    expect(row).toEqual(expect.arrayContaining(['دریافت ناقص', 'تکی', 1, `P-${box.p2}`, `${tag}-keeper (انباردار)`, `${tag}-branch (کاربر شعبه/مزرعه)`]));
    // date filter excluding the receipt → nothing
    const empty = await fn(rep.getReport)({ data: { token: tok.admin, kind: 'receives', locationId: branch, from: '2020-01-01', to: '2020-01-02' } });
    expect(empty.rows.some((r: any[]) => r[1] === `BOX-${box.no}`)).toBe(false);

    const ships = await fn(rep.getReport)({ data: { token: tok.keeper, kind: 'shipments', locationId: central } });
    expect(ships.columns).toEqual(expect.arrayContaining(['فرستنده', 'دریافت‌کننده']));
    const srow = ships.rows.find((r: any[]) => r[0] === `BOX-${box.no}`);
    expect(srow).toEqual(expect.arrayContaining([`${tag}-keeper (انباردار)`, `${tag}-branch (کاربر شعبه/مزرعه)`, 'دریافت ناقص', 1]));
  });

  it('C9 / C15: a rejected request keeps the reason and notifies the requester; the requester can cancel a pending one; both reach the report', async () => {
    const r1 = await fn(req.createRequest)({ data: { token: tok.branch, loc: branch, toLocationId: central, lines: [{ itemId, quantity: 2 }, { itemId: item2Id, quantity: 1 }], note: 'چندقلمی' } });
    expect(r1.nos).toHaveLength(2);
    const first = await zite.requests.findOne({ filters: { requestNo: r1.nos[0] } });
    reqIds.rej = first!.id;
    await expect(fn(req.decideRequest)({ data: { token: tok.keeper, loc: central, requestId: reqIds.rej, decision: 'reject' } })).rejects.toThrow(/علت رد/);
    await fn(req.decideRequest)({ data: { token: tok.keeper, loc: central, requestId: reqIds.rej, decision: 'reject', note: 'موجودی کافی نیست' } });
    const rejected = await zite.requests.findOne({ id: reqIds.rej });
    expect(rejected).toMatchObject({ status: 'rej', decisionNote: 'موجودی کافی نیست', decidedBy: `${tag}-keeper` });
    expect(rejected!.approvedQty ?? null).toBeNull();
    const notif = await zite.notifications.findOne({ filters: { title: `درخواست #${r1.nos[0]} رد شد` } });
    expect(notif).toMatchObject({ kind: 'request', severity: 'bad', body: 'موجودی کافی نیست', locationId: branch });

    const r2 = await fn(req.createRequest)({ data: { token: tok.branch, loc: branch, toLocationId: central, lines: [{ itemId, quantity: 4 }] } });
    const second = await zite.requests.findOne({ filters: { requestNo: r2.no } });
    reqIds.cancel = second!.id;
    await fn(req.editRequest)({ data: { token: tok.branch, loc: branch, requestId: reqIds.cancel, cancel: true } });
    expect(await zite.requests.findOne({ id: reqIds.cancel })).toMatchObject({ status: 'cancel' });
    // a decided request can no longer be cancelled by the requester
    await expect(fn(req.editRequest)({ data: { token: tok.branch, loc: branch, requestId: reqIds.rej, cancel: true } })).rejects.toThrow(/بررسی شده/);
    const cancelNotif = await zite.notifications.findOne({ filters: { title: `درخواست #${r2.no} لغو شد` } });
    expect(cancelNotif).toBeTruthy();

    const report = await fn(rep.getReport)({ data: { token: tok.keeper, kind: 'requests', locationId: central } });
    expect(report.columns).toEqual(expect.arrayContaining(['وضعیت', 'تعداد درخواستی', 'تصمیم‌گیرنده', 'یادداشت تصمیم']));
    const rrow = report.rows.find((r: any[]) => r[0] === fa(r1.nos[0]));
    expect(rrow).toEqual(expect.arrayContaining([itemName, 2, 'ردشده', `${tag}-keeper`, 'موجودی کافی نیست']));
    const crow = report.rows.find((r: any[]) => r[0] === fa(r2.no));
    expect(crow).toEqual(expect.arrayContaining(['لغو توسط درخواست‌کننده']));
    // location filter: the requester's own location sees its requests too; an unrelated allowed location does not
    const atBranch = await fn(rep.getReport)({ data: { token: tok.admin, kind: 'requests', locationId: branch } });
    expect(atBranch.rows.some((r: any[]) => r[0] === fa(r1.nos[0]))).toBe(true);
  });

  it('C11: consumption report filters by consumer and reason, and its date range follows Tehran days', async () => {
    const pool = getPool();
    const addUsage = async (consumer: string, reason: string, at: string) => {
      // 2026-01-10 20:00Z = 2026-01-10 23:30 Tehran; 2026-01-10 21:00Z = 2026-01-11 00:30 Tehran
      await pool.query(
        `INSERT INTO "Usages" ("summary","locationId","staffName","roleTitle","consumer","reason","usedFor","packageCount","packageIds","note","hasVideo","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false,$11)`,
        [`${tag}-${consumer}`, central, `${tag}-keeper`, 'انباردار', consumer, reason, 'سالن', 1, '[]', '', at],
      );
    };
    await addUsage(`دکتر ${tag}`, `درمان ${tag}`, '2026-01-10T20:00:00Z');
    await addUsage(`دکتر ${tag}`, `پیشگیری ${tag}`, '2026-01-10T21:00:00Z');
    await addUsage(`دکتر دیگر ${tag}`, `درمان ${tag}`, '2026-01-10T20:30:00Z');

    const all = await fn(rep.getReport)({ data: { token: tok.keeper, kind: 'usage', locationId: central } });
    expect(all.rows.filter((r: any[]) => String(r[2] ?? '').includes(tag))).toHaveLength(3);
    const byConsumer = await fn(rep.getReport)({ data: { token: tok.keeper, kind: 'usage', locationId: central, consumer: `دکتر ${tag}` } });
    expect(byConsumer.rows).toHaveLength(2);
    expect(byConsumer.rows.every((r: any[]) => r[4] === `دکتر ${tag}`)).toBe(true);
    const byReason = await fn(rep.getReport)({ data: { token: tok.keeper, kind: 'usage', locationId: central, consumer: `دکتر ${tag}`, reason: `پیشگیری ${tag}` } });
    expect(byReason.rows).toHaveLength(1);
    expect(byReason.rows[0][5]).toBe(`پیشگیری ${tag}`);
    const none = await fn(rep.getReport)({ data: { token: tok.keeper, kind: 'usage', locationId: central, consumer: 'ناموجود-xyz' } });
    expect(none.rows).toHaveLength(0);

    // Tehran day 10 is [Jan 9 20:30Z, Jan 10 20:30Z): 20:00Z is 23:30 on day 10; 20:30Z is exactly 00:00 on day 11.
    const day10 = await fn(rep.getReport)({ data: { token: tok.keeper, kind: 'usage', locationId: central, from: '2026-01-10', to: '2026-01-10' } });
    const d10 = day10.rows.filter((r: any[]) => String(r[2] ?? '').includes(tag));
    expect(d10).toHaveLength(1);
    expect(d10[0][5]).toBe(`درمان ${tag}`);
    const day11 = await fn(rep.getReport)({ data: { token: tok.keeper, kind: 'usage', locationId: central, from: '2026-01-11', to: '2026-01-11' } });
    const d11 = day11.rows.filter((r: any[]) => String(r[2] ?? '').includes(tag));
    expect(d11).toHaveLength(2);
    expect(d11.map((r: any[]) => r[5]).sort()).toEqual([`درمان ${tag}`, `پیشگیری ${tag}`].sort());

    // outflow shares the date range but not the consumer/reason parameters (regression: 5 bind params for 3 placeholders)
    const out = await fn(rep.getReport)({ data: { token: tok.keeper, kind: 'outflow', locationId: central, consumer: 'x', reason: 'y', from: '2026-01-11', to: '2026-01-11' } });
    expect(out.columns).toContain('نوع خروج');
    expect(Array.isArray(out.rows)).toBe(true);
  });

  it('C8 / C10: several open drafts to different destinations coexist; sending one leaves the other draft untouched', async () => {
    const dest2 = (await zite.locations.create({ record: { name: `${tag}-farm`, kind: 'farm', parentId: null, isCentral: false, active: true } as any })).id;
    const pa = await mkPkg();
    const pb = await mkPkg();
    const d1 = await fn(ship.createShipment)({ data: { token: tok.keeper, loc: central, to: branch } });
    const d2 = await fn(ship.createShipment)({ data: { token: tok.keeper, loc: central, to: dest2 } });
    expect(d2.id).not.toBe(d1.id);
    // asking again for the same destination returns the same open draft
    expect((await fn(ship.createShipment)({ data: { token: tok.keeper, loc: central, to: branch } })).id).toBe(d1.id);
    await fn(ship.addToShipment)({ data: { token: tok.keeper, loc: central, shipmentId: d1.id, code: `P-${pa.serialNo}` } });
    await fn(ship.addToShipment)({ data: { token: tok.keeper, loc: central, shipmentId: d2.id, code: `P-${pb.serialNo}` } });
    await fn(ship.sendShipment)({ data: { token: tok.keeper, loc: central, shipmentId: d1.id } });
    expect(await zite.packages.findOne({ id: pa.id })).toMatchObject({ status: 'transit' });
    expect(await zite.packages.findOne({ id: pb.id })).toMatchObject({ status: 'boxed', shipmentId: d2.id, locationId: central });
    expect(await zite.shipments.findOne({ id: d2.id })).toMatchObject({ status: 'pack' });
  });

  it('C14: «گردش کالا» lists goods events only; sign-ins and admin changes live in the system log, which is admin-only', async () => {
    const at = new Date().toISOString();
    await zite.auditLog.create({ record: { type: 'use', summary: `مصرف کالایی ${tag}`, locationId: central, staffName: `${tag}-keeper`, packageCount: 1, createdAt: at } as any });
    await zite.auditLog.create({ record: { type: 'login_password', summary: `ورود با رمز عبور ${tag}`, staffName: `${tag}-admin`, packageCount: 0, createdAt: at } as any });
    await zite.auditLog.create({ record: { type: 'admin', summary: `تغییر مدیریتی ${tag}`, staffName: `${tag}-admin`, packageCount: 0, createdAt: at } as any });

    const mv = await fn(rep.getReport)({ data: { token: tok.keeper, kind: 'movements', locationId: central } });
    const summaries = mv.rows.map((r: any[]) => String(r[2] ?? ''));
    expect(summaries).toContain(`مصرف کالایی ${tag}`);
    expect(summaries.some(s => s.includes(`ورود با رمز عبور ${tag}`))).toBe(false);
    expect(summaries.some(s => s.includes(`تغییر مدیریتی ${tag}`))).toBe(false);
    expect(mv.rows.find((r: any[]) => r[2] === `مصرف کالایی ${tag}`)[1]).toBe('مصرف');

    for (const key of ['keeper', 'viewer']) await expect(fn(rep.getReport)({ data: { token: tok[key], kind: 'system' } })).rejects.toThrow(/فقط برای مدیر/);
    await expect(fn(rep.getReport)({ data: { token: tok.branch, kind: 'system' } })).rejects.toThrow(/دسترسی ندارید/);
    const sys = await fn(rep.getReport)({ data: { token: tok.admin, kind: 'system' } });
    const sysText = sys.rows.map((r: any[]) => `${r[2]}`).join('\n');
    expect(sysText).toContain(`ورود با رمز عبور ${tag}`);
    expect(sysText).toContain(`تغییر مدیریتی ${tag}`);
    expect(sysText).not.toContain(`مصرف کالایی ${tag}`);
    const loginRow = sys.rows.find((r: any[]) => String(r[2]).includes(`ورود با رمز عبور ${tag}`));
    expect(loginRow?.[1]).toBe('ورود کاربر');
  });
});
