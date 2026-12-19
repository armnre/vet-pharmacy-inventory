/**
 * Concurrency through the real server functions (not just the DB adapter), on real PostgreSQL.
 * Skipped unless DATABASE_URL is set. Run `npm run db:migrate` first.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o: { data: Record<string, unknown> }) => Promise<unknown>;

describe.skipIf(!enabled)('server functions under concurrency (B8/B9)', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool, getPool } = await import('../../standalone/platform/db/postgres');
  const { sha256 } = await import('../../src/lib/crypto.server');
  const ops = await import('../../src/lib/ops.functions');
  const ship = await import('../../src/lib/shipping.functions');
  const tag = `cc${Date.now()}`;
  const token = `tok-${tag}`;
  let loc = '';
  let dest = '';
  let itemId = '';
  let batchId = '';

  const settle = async (n: number, f: () => Promise<unknown>) => {
    const r = await Promise.allSettled(Array.from({ length: n }, f));
    return { ok: r.filter(x => x.status === 'fulfilled').length, failed: r.filter(x => x.status === 'rejected') as PromiseRejectedResult[] };
  };
  const newPackage = async (b = batchId) =>
    (await zite.packages.create({ record: { itemId, batchId: b, batchNumber: tag, expiryDate: '2099-01-01', locationId: loc, status: 'active', recallFlag: false } })).id;

  beforeAll(async () => {
    loc = (await zite.locations.create({ record: { name: `${tag}-wh`, kind: 'warehouse', isCentral: true, active: true } })).id;
    dest = (await zite.locations.create({ record: { name: `${tag}-br`, kind: 'branch', active: true } })).id;
    itemId = (await zite.items.create({ record: { name: `${tag}-drug`, minStock: 0, withdrawalDays: 0, active: true } })).id;
    batchId = (await zite.batches.create({ record: { itemId, batchNumber: tag, expiryDate: '2099-01-01', recalled: false } })).id;
    const staff = await zite.staff.create({ record: { name: 'tester', phone: `0912${String(Date.now()).slice(-7)}`, role: 'admin', locationIds: JSON.stringify([loc, dest]), active: true } });
    await zite.sessions.create({ record: { token: await sha256(token), staffId: staff.id, expiresAt: new Date(Date.now() + 3600_000).toISOString() } });
  });
  afterAll(async () => {
    await getPool().query(`DELETE FROM "Packages" WHERE "batchNumber" = $1`, [tag]);
    await closePool();
  });

  it('receive → labels carry PK-<publicId>; lookup accepts QR and serial+control, refuses bare serial in strict mode', async () => {
    const receive = ops.receiveGoods as unknown as Call;
    const lookup = ops.lookupCode as unknown as Call;
    const r = (await receive({ data: { token, loc, itemId, batchNumber: `${tag}-L`, expiryDate: '2099-01-01', count: 2 } })) as {
      batchCode: string;
      serials: { qr: string; serial: string; manual: string }[];
    };
    expect(r.serials[0].qr).toMatch(/^PK-[A-Z2-9]{16}$/);
    process.env.QR_REQUIRE_SIGNED = 'true';
    try {
      const byQr = (await lookup({ data: { token, code: r.serials[0].qr } })) as { pkg: { serial: string } };
      expect(byQr.pkg.serial).toBe(r.serials[0].serial);
      const byManual = (await lookup({ data: { token, code: r.serials[1].manual } })) as { pkg: { serial: string } };
      expect(byManual.pkg.serial).toBe(r.serials[1].serial);
      await expect(lookup({ data: { token, code: r.serials[0].serial } })).rejects.toThrow();
      const batch = (await lookup({ data: { token, code: r.batchCode } })) as { kind: string; batch: { packages: unknown[] } };
      expect(batch.kind).toBe('batch');
      expect(batch.batch.packages).toHaveLength(2);
    } finally {
      delete process.env.QR_REQUIRE_SIGNED;
    }
  });

  it('20 concurrent consume requests on one package → exactly one succeeds', async () => {
    const id = await newPackage();
    const consume = ops.consumePackages as unknown as Call;
    const r = await settle(20, () => consume({ data: { token, loc, packageIds: [id], confirmWithdrawal: true, usedFor: 'سالن ۱', consumer: 'دکتر تست', reason: 'درمان' } }));
    console.log(`consume x20 → ok=${r.ok} rejected=${r.failed.length} (${String(r.failed[0]?.reason?.message ?? '')})`);
    expect(r.ok).toBe(1);
    // Every loser lost the race (409), none was refused by input validation.
    expect(r.failed.map(f => (f.reason as { code?: string }).code)).toEqual(Array(19).fill('CONFLICT'));
    expect((await zite.packages.findOne({ id }))?.status).toBe('used');
    const usages = await getPool().query(`SELECT count(*)::int AS n FROM "Usages" WHERE "packageIds" LIKE $1`, [`%${id}%`]);
    expect(usages.rows[0].n).toBe(1);
  });

  it('consume rolls back completely when a write fails midway', async () => {
    const ids = [await newPackage(), await newPackage()];
    const consume = ops.consumePackages as unknown as Call;
    const spy = vi.spyOn(zite.usages, 'create').mockRejectedValueOnce(new Error('injected failure'));
    try {
      await expect(consume({ data: { token, loc, packageIds: ids, confirmWithdrawal: true, usedFor: 'سالن ۳', consumer: 'دکتر تست', reason: 'درمان' } })).rejects.toThrow('injected failure');
    } finally {
      spy.mockRestore();
    }
    for (const id of ids) expect((await zite.packages.findOne({ id }))?.status).toBe('active');
    const ev = await getPool().query(`SELECT count(*)::int AS n FROM "PackageEvents" WHERE "packageId" = ANY($1)`, [ids]);
    expect(ev.rows[0].n).toBe(0);
  });

  it('concurrent consume and recall → the package ends either used or recalled, never both', async () => {
    const own = (await zite.batches.create({ record: { itemId, batchNumber: `${tag}-r`, expiryDate: '2099-01-01', recalled: false } })).id;
    const id = await newPackage(own);
    const consume = ops.consumePackages as unknown as Call;
    const recall = ops.recallBatch as unknown as Call;
    const r = await Promise.allSettled([
      consume({ data: { token, loc, packageIds: [id], confirmWithdrawal: true, usedFor: 'سالن ۲', consumer: 'دکتر تست', reason: 'درمان' } }),
      recall({ data: { token, packageId: id, reason: 'test recall' } }),
    ]);
    const p = await zite.packages.findOne({ id });
    console.log(`consume+recall → ${r.map(x => x.status).join(',')} final=${p?.status} recallFlag=${p?.recallFlag}`);
    expect(['used', 'recalled']).toContain(p?.status);
    expect(p?.recallFlag).toBe(true);
    if (p?.status === 'recalled') expect(r[0].status).toBe('rejected');
    for (const x of r) if (x.status === 'rejected') expect((x.reason as { code?: string }).code).toBe('CONFLICT');
  });

  it('a box sent twice concurrently is sent once', async () => {
    const create = ship.createShipment as unknown as Call;
    const add = ship.addToShipment as unknown as Call;
    const send = ship.sendShipment as unknown as Call;
    const box = (await create({ data: { token, loc, to: dest } })) as { id: string; qr?: string };
    const id = await newPackage();
    const serial = (await zite.packages.findOne({ id }))!.serialNo;
    await add({ data: { token, loc, shipmentId: box.id, code: `P-${serial}` } });
    const b = await zite.shipments.findOne({ id: box.id });
    expect(b?.status).toBe('pack');
    const labels = (await (ship.generateBoxLabels as unknown as Call)({ data: { token, count: 1 } })) as { code: string; qr: string }[];
    const r = await settle(10, () => send({ data: { token, loc, shipmentId: box.id, to: dest, labelCode: labels[0].qr, note: 'تست' } }));
    console.log(`send x10 → ok=${r.ok} rejected=${r.failed.length} (${String(r.failed[0]?.reason?.message ?? '')})`);
    expect(r.ok).toBe(1);
    expect((await zite.packages.findOne({ id }))?.status).toBe('transit');
    const sent = await zite.shipments.findOne({ id: box.id });
    expect(sent?.labelCode).toBe(labels[0].code);
    expect(sent?.toLocationId).toBe(dest);
    expect(sent?.senderName).toBeTruthy();
    // the same raw label can't go on a second box
    const box2 = (await create({ data: { token, loc, to: dest } })) as { id: string };
    await add({ data: { token, loc, shipmentId: box2.id, code: `P-${(await zite.packages.findOne({ id: await newPackage() }))!.serialNo}` } });
    await expect(send({ data: { token, loc, shipmentId: box2.id, to: dest, labelCode: labels[0].qr } })).rejects.toThrow();
  });

  it('send rolls back completely when a write fails midway', async () => {
    const create = ship.createShipment as unknown as Call;
    const add = ship.addToShipment as unknown as Call;
    const send = ship.sendShipment as unknown as Call;
    // the previous test leaves one open box at this location: send it first
    const left = await zite.shipments.findOne({ filters: { fromLocationId: loc, status: 'pack' } });
    if (left) await send({ data: { token, loc, shipmentId: left.id, to: dest } });
    const box = (await create({ data: { token, loc, to: dest } })) as { id: string };
    const ids = [await newPackage(), await newPackage(), await newPackage()];
    for (const id of ids) await add({ data: { token, loc, shipmentId: box.id, code: `P-${(await zite.packages.findOne({ id }))!.serialNo}` } });
    // Fail at the audit row, after the box and the packages were already written in the transaction.
    const spy = vi.spyOn(zite.auditLog, 'create').mockRejectedValueOnce(new Error('injected failure'));
    try {
      await expect(send({ data: { token, loc, shipmentId: box.id, to: dest } })).rejects.toThrow('injected failure');
    } finally {
      spy.mockRestore();
    }
    expect((await zite.shipments.findOne({ id: box.id }))?.status).toBe('pack');
    for (const id of ids) expect((await zite.packages.findOne({ id }))?.status).toBe('boxed');
    // and it still sends normally afterwards
    await send({ data: { token, loc, shipmentId: box.id, to: dest } });
    for (const id of ids) expect((await zite.packages.findOne({ id }))?.status).toBe('transit');
  });
});
