/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o?: { data: Record<string, unknown> }) => Promise<any>;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe.skipIf(!enabled)('drug request flow on PostgreSQL', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool } = await import('../../standalone/platform/db/postgres');
  const { sha256, randomToken } = await import('../../src/lib/crypto.server');
  const rq = await import('../../src/lib/requests.functions');
  const fn = (f: unknown) => f as Call;
  let central = '', parent = '', branch = '', other = '', itemId = '';
  let keeper = '', parentKeeper = '', branchUser = '', otherUser = '';

  const session = async (role: string, locs: string[]) => {
    const s = await zite.staff.create({ record: { name: `rq-${role}`, phone: null, role, locationIds: JSON.stringify(locs), active: true, username: null, passwordHash: null } as any });
    const t = randomToken();
    await zite.sessions.create({ record: { token: await sha256(t), staffId: s.id, expiresAt: new Date(Date.now() + 3600_000).toISOString() } as any });
    return t;
  };

  beforeAll(async () => {
    const mk = async (name: string, isCentral: boolean, parentId: string | null) => (await zite.locations.create({ record: { name, kind: 'warehouse', parentId, isCentral, active: true } })).id;
    central = await mk('rq-central', true, null);
    parent = await mk('rq-parent', false, null);
    branch = await mk('rq-branch', false, parent);
    other = await mk('rq-other', false, null);
    itemId = (await zite.items.create({ record: { name: 'rq-drug', category: '', unit: '', minStock: 0, storage: '', withdrawalDays: 0, active: true } as any })).id;
    keeper = await session('keeper', [central]);
    parentKeeper = await session('keeper', [parent]);
    branchUser = await session('branch', [branch]);
    otherUser = await session('branch', [other]);
  });
  afterAll(async () => closePool());

  it('offers central warehouses and the parent as sources, not unrelated branches', async () => {
    const r = await fn(rq.getRequests)({ data: { token: branchUser, loc: branch } });
    const ids = r.sources.map((s: any) => s.id);
    expect(ids).toContain(central);
    expect(ids).toContain(parent);
    expect(ids).not.toContain(other);
    await expect(fn(rq.createRequest)({ data: { token: branchUser, loc: branch, toLocationId: other, itemId, quantity: 2 } })).rejects.toThrow();
  });

  it('request to the parent with a prescription: edit, approve with new qty, prepare', async () => {
    const c = await fn(rq.createRequest)({ data: { token: branchUser, loc: branch, toLocationId: parent, itemId, quantity: 5, note: 'نسخه', files: [{ name: 'p.png', data: PNG }] } });
    let mine = (await fn(rq.getRequests)({ data: { token: branchUser, loc: branch } })).mine;
    const id = mine.find((x: any) => x.no === c.no).id;
    await fn(rq.editRequest)({ data: { token: branchUser, loc: branch, requestId: id, quantity: 6 } });
    const inc = (await fn(rq.getRequests)({ data: { token: parentKeeper, loc: parent } })).incoming;
    expect(inc.find((x: any) => x.id === id).quantity).toBe(6);
    expect((await fn(rq.getRequests)({ data: { token: keeper, loc: central } })).incoming.find((x: any) => x.id === id)).toBeUndefined();
    await expect(fn(rq.decideRequest)({ data: { token: keeper, loc: central, requestId: id, decision: 'approve' } })).rejects.toThrow();
    const files = await fn(rq.listRequestFiles)({ data: { token: parentKeeper, loc: parent, requestId: id } });
    expect((await fn(rq.getRequestFile)({ data: { token: parentKeeper, loc: parent, requestId: id, fileId: files[0].id } })).data).toBe(PNG);
    await expect(fn(rq.listRequestFiles)({ data: { token: otherUser, loc: other, requestId: id } })).rejects.toThrow();
    await fn(rq.decideRequest)({ data: { token: parentKeeper, loc: parent, requestId: id, decision: 'approve', approvedQty: 4 } });
    await expect(fn(rq.editRequest)({ data: { token: branchUser, loc: branch, requestId: id, quantity: 9 } })).rejects.toThrow();
    await fn(rq.prepareRequest)({ data: { token: parentKeeper, loc: parent, requestId: id } });
    mine = (await fn(rq.getRequests)({ data: { token: branchUser, loc: branch } })).mine;
    const r = mine.find((x: any) => x.id === id);
    expect(r.status).toBe('prep');
    expect(r.approvedQty).toBe(4);
    expect(r.decidedBy).toBe('rq-keeper');
  });

  it('reject needs a reason; requester can cancel a pending one', async () => {
    const a = await fn(rq.createRequest)({ data: { token: branchUser, loc: branch, toLocationId: central, itemId, quantity: 1 } });
    const b = await fn(rq.createRequest)({ data: { token: branchUser, loc: branch, toLocationId: central, itemId, quantity: 1 } });
    const mine = (await fn(rq.getRequests)({ data: { token: branchUser, loc: branch } })).mine;
    const ida = mine.find((x: any) => x.no === a.no).id;
    const idb = mine.find((x: any) => x.no === b.no).id;
    await expect(fn(rq.decideRequest)({ data: { token: keeper, loc: central, requestId: ida, decision: 'reject' } })).rejects.toThrow(/علت/);
    await fn(rq.decideRequest)({ data: { token: keeper, loc: central, requestId: ida, decision: 'reject', note: 'موجودی نداریم' } });
    await fn(rq.editRequest)({ data: { token: branchUser, loc: branch, requestId: idb, cancel: true } });
    const after = (await fn(rq.getRequests)({ data: { token: branchUser, loc: branch } })).mine;
    expect(after.find((x: any) => x.id === ida)).toMatchObject({ status: 'rej', decisionNote: 'موجودی نداریم' });
    expect(after.find((x: any) => x.id === idb).status).toBe('cancel');
  });

  it('single-drug only: a second drug is rejected, duplicate lines merge into one request, a drug is required', async () => {
    const item2 = (await zite.items.create({ record: { name: 'rq-drug-2', category: '', unit: '', minStock: 0, storage: '', withdrawalDays: 0, active: true } as any })).id;
    await expect(fn(rq.createRequest)({ data: { token: branchUser, loc: branch, toLocationId: central, lines: [{ itemId, quantity: 2 }, { itemId: item2, quantity: 3 }] } })).rejects.toThrow(/یک دارو/);
    const c = await fn(rq.createRequest)({ data: { token: branchUser, loc: branch, toLocationId: central, lines: [{ itemId, quantity: 2 }, { itemId, quantity: 1 }], files: [{ name: 'p.png', data: PNG }] } });
    expect(c.nos).toHaveLength(1);
    const inc = (await fn(rq.getRequests)({ data: { token: keeper, loc: central } })).incoming.filter((x: any) => c.nos.includes(x.no));
    expect(inc).toHaveLength(1);
    expect(inc[0]).toMatchObject({ itemId, quantity: 3, groupId: '' });
    const files = await fn(rq.listRequestFiles)({ data: { token: keeper, loc: central, requestId: inc[0].id } });
    expect(files).toHaveLength(1);
    expect((await fn(rq.getRequestFile)({ data: { token: keeper, loc: central, requestId: inc[0].id, fileId: files[0].id } })).data).toBe(PNG);
    await fn(rq.decideRequest)({ data: { token: keeper, loc: central, requestId: inc[0].id, decision: 'approve', approvedQty: 1 } });
    const after = (await fn(rq.getRequests)({ data: { token: branchUser, loc: branch } })).mine;
    expect(after.find((x: any) => x.id === inc[0].id)).toMatchObject({ status: 'ok', approvedQty: 1, partial: true });
    await expect(fn(rq.createRequest)({ data: { token: branchUser, loc: branch, toLocationId: central, lines: [] } })).rejects.toThrow(/دارو/);
    await expect(fn(rq.createRequest)({ data: { token: branchUser, loc: branch, toLocationId: central, lines: [{ itemId: '', quantity: 1 }] } })).rejects.toThrow(/دارو/);
  });

  it('prepare approves a new request, owns its box, and manual/request boxes for one destination coexist', async () => {
    const ship = await import('../../src/lib/shipping.functions');
    const manual = await fn(ship.createShipment)({ data: { token: keeper, loc: central, to: branch } });
    const mk = async (quantity: number) => {
      const c = await fn(rq.createRequest)({ data: { token: branchUser, loc: branch, toLocationId: central, itemId, quantity } });
      return (await fn(rq.getRequests)({ data: { token: branchUser, loc: branch } })).mine.find((x: any) => x.no === c.no).id;
    };
    const id = await mk(2);
    const p1 = await fn(rq.prepareRequest)({ data: { token: keeper, loc: central, requestId: id } });
    expect(p1.boxId).toBeTruthy();
    expect(p1.boxId).not.toBe(manual.id);
    // preparing the same request again reuses its own box
    expect((await fn(rq.prepareRequest)({ data: { token: keeper, loc: central, requestId: id } })).boxId).toBe(p1.boxId);
    const r = (await fn(rq.getRequests)({ data: { token: branchUser, loc: branch } })).mine.find((x: any) => x.id === id);
    expect(r).toMatchObject({ status: 'prep', approvedQty: 2, boxId: p1.boxId, decidedBy: 'rq-keeper' });
    // manual createShipment still returns the manual draft, never the request's box
    expect((await fn(ship.createShipment)({ data: { token: keeper, loc: central, to: branch } })).id).toBe(manual.id);
    // a second request while the first box is still open gets its own box
    const id2 = await mk(1);
    const p3 = await fn(rq.prepareRequest)({ data: { token: keeper, loc: central, requestId: id2 } });
    expect(p3.boxId).not.toBe(p1.boxId);
    const open = await zite.shipments.findAll({ filters: { fromLocationId: central, toLocationId: branch, status: 'pack' }, limit: 20 });
    expect(open.records.map(s => s.id)).toEqual(expect.arrayContaining([manual.id, p1.boxId, p3.boxId]));
    // a rejected request cannot be prepared
    const id3 = await mk(1);
    await fn(rq.decideRequest)({ data: { token: keeper, loc: central, requestId: id3, decision: 'reject', note: 'نداریم' } });
    await expect(fn(rq.prepareRequest)({ data: { token: keeper, loc: central, requestId: id3 } })).rejects.toThrow(/رد یا لغو/);
  });

  it('box receipt defaults to accepting everything; only explicitly marked packages become missing', async () => {
    const ship = await import('../../src/lib/shipping.functions');
    const src = (await zite.locations.create({ record: { name: 'rq-src', kind: 'warehouse', parentId: null, isCentral: false, active: true } as any })).id;
    const dst = (await zite.locations.create({ record: { name: 'rq-dst', kind: 'branch', parentId: null, isCentral: false, active: true } as any })).id;
    const srcTok = await session('keeper', [src]);
    const dstTok = await session('branch', [dst]);
    const mkPkg = async () => zite.packages.create({ record: { itemId, batchId: null, batchNumber: 'rq-b', expiryDate: '2031-01-01', locationId: src, status: 'active', recallFlag: false } as any });
    const sendBox = async (pkgs: Awaited<ReturnType<typeof mkPkg>>[]) => {
      const b = await fn(ship.createShipment)({ data: { token: srcTok, loc: src, to: dst } });
      for (const p of pkgs) await fn(ship.addToShipment)({ data: { token: srcTok, loc: src, shipmentId: b.id, code: `P-${p.serialNo}` } });
      await fn(ship.sendShipment)({ data: { token: srcTok, loc: src, shipmentId: b.id } });
      return b.id as string;
    };
    // one marked package: the other two are accepted by default
    const a = await mkPkg(), b = await mkPkg(), c = await mkPkg();
    const box1 = await sendBox([a, b, c]);
    await expect(fn(ship.receiveShipment)({ data: { token: dstTok, loc: dst, shipmentId: box1, mode: 'mark', missingIds: ['not-in-box'] } })).rejects.toThrow(/مغایرت/);
    expect((await fn(ship.receiveShipment)({ data: { token: dstTok, loc: dst, shipmentId: box1, mode: 'mark', missingIds: [c.id] } })).missing).toBe(1);
    expect(await zite.packages.findOne({ id: a.id })).toMatchObject({ status: 'active', locationId: dst });
    expect(await zite.packages.findOne({ id: b.id })).toMatchObject({ status: 'active', locationId: dst });
    expect(await zite.packages.findOne({ id: c.id })).toMatchObject({ status: 'missing', locationId: dst });
    expect(await zite.shipments.findOne({ id: box1 })).toMatchObject({ status: 'partial', receiveMode: 'mark' });
    // no marks at all: everything is accepted
    const d = await mkPkg(), e = await mkPkg();
    const box2 = await sendBox([d, e]);
    expect((await fn(ship.receiveShipment)({ data: { token: dstTok, loc: dst, shipmentId: box2, mode: 'mark', missingIds: [] } })).missing).toBe(0);
    expect(await zite.packages.findOne({ id: d.id })).toMatchObject({ status: 'active', locationId: dst });
    expect(await zite.packages.findOne({ id: e.id })).toMatchObject({ status: 'active', locationId: dst });
    expect(await zite.shipments.findOne({ id: box2 })).toMatchObject({ status: 'done', receiveMode: 'mark' });
  });

  it('reviewer can both lower and raise the quantity', async () => {
    const mk = async () => {
      const c = await fn(rq.createRequest)({ data: { token: branchUser, loc: branch, toLocationId: central, itemId, quantity: 5 } });
      return (await fn(rq.getRequests)({ data: { token: branchUser, loc: branch } })).mine.find((x: any) => x.no === c.no).id;
    };
    const down = await mk(), up = await mk();
    await fn(rq.decideRequest)({ data: { token: keeper, loc: central, requestId: down, decision: 'approve', approvedQty: 2 } });
    await fn(rq.decideRequest)({ data: { token: keeper, loc: central, requestId: up, decision: 'approve', approvedQty: 9 } });
    const m = (await fn(rq.getRequests)({ data: { token: branchUser, loc: branch } })).mine;
    expect(m.find((x: any) => x.id === down)).toMatchObject({ approvedQty: 2, partial: true });
    expect(m.find((x: any) => x.id === up)).toMatchObject({ approvedQty: 9, partial: false });
    const notes = await zite.notifications.findAll({ filters: { locationId: branch, kind: 'request' }, limit: 50 });
    expect(notes.records.some(n => (n.title ?? '').includes('جزئی'))).toBe(true);
  });
});
