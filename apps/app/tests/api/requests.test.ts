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

  it('multi-drug request: one record per drug, shared group, merged duplicates, shared prescription, independent decisions', async () => {
    const item2 = (await zite.items.create({ record: { name: 'rq-drug-2', category: '', unit: '', minStock: 0, storage: '', withdrawalDays: 0, active: true } as any })).id;
    const c = await fn(rq.createRequest)({ data: { token: branchUser, loc: branch, toLocationId: central, lines: [{ itemId, quantity: 2 }, { itemId: item2, quantity: 3 }, { itemId, quantity: 1 }], files: [{ name: 'p.png', data: PNG }] } });
    expect(c.nos).toHaveLength(2);
    const inc = (await fn(rq.getRequests)({ data: { token: keeper, loc: central } })).incoming.filter((x: any) => c.nos.includes(x.no));
    expect(inc).toHaveLength(2);
    expect(new Set(inc.map((x: any) => x.groupId)).size).toBe(1);
    expect(inc[0].groupId).toBeTruthy();
    expect(inc.find((x: any) => x.itemId === itemId).quantity).toBe(3);
    for (const r of inc) {
      const files = await fn(rq.listRequestFiles)({ data: { token: keeper, loc: central, requestId: r.id } });
      expect(files).toHaveLength(1);
      expect((await fn(rq.getRequestFile)({ data: { token: keeper, loc: central, requestId: r.id, fileId: files[0].id } })).data).toBe(PNG);
    }
    const a = inc.find((x: any) => x.itemId === itemId), b = inc.find((x: any) => x.itemId === item2);
    await fn(rq.decideRequest)({ data: { token: keeper, loc: central, requestId: a.id, decision: 'approve', approvedQty: 1 } });
    await fn(rq.decideRequest)({ data: { token: keeper, loc: central, requestId: b.id, decision: 'reject', note: 'نداریم' } });
    const after = (await fn(rq.getRequests)({ data: { token: branchUser, loc: branch } })).mine;
    expect(after.find((x: any) => x.id === a.id)).toMatchObject({ status: 'ok', approvedQty: 1, partial: true });
    expect(after.find((x: any) => x.id === b.id).status).toBe('rej');
    await expect(fn(rq.createRequest)({ data: { token: branchUser, loc: branch, toLocationId: central, lines: [] } })).rejects.toThrow(/حداقل/);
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
