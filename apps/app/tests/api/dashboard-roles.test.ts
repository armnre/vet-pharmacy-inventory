/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o?: { data: Record<string, unknown> }) => Promise<any>;

describe.skipIf(!enabled)('home dashboard per role on PostgreSQL', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool } = await import('../../standalone/platform/db/postgres');
  const { sha256, randomToken } = await import('../../src/lib/crypto.server');
  const ops = await import('../../src/lib/ops.functions');
  const rq = await import('../../src/lib/requests.functions');
  const fn = (f: unknown) => f as Call;
  let central = '', branch = '', itemId = '';
  let admin = '', keeper = '', branchUser = '', viewer = '';

  const session = async (role: string, locs: string[]) => {
    const s = await zite.staff.create({ record: { name: `db-${role}`, phone: null, role, locationIds: JSON.stringify(locs), active: true, username: null, passwordHash: null } as any });
    const t = randomToken();
    await zite.sessions.create({ record: { token: await sha256(t), staffId: s.id, expiresAt: new Date(Date.now() + 3600_000).toISOString() } as any });
    return t;
  };

  beforeAll(async () => {
    central = (await zite.locations.create({ record: { name: 'db-central', kind: 'warehouse', parentId: null, isCentral: true, active: true } })).id;
    branch = (await zite.locations.create({ record: { name: 'db-branch', kind: 'branch', parentId: central, isCentral: false, active: true } })).id;
    itemId = (await zite.items.create({ record: { name: 'db-drug', category: '', unit: '', minStock: 0, storage: '', withdrawalDays: 0, active: true } as any })).id;
    admin = await session('admin', [central, branch]);
    keeper = await session('keeper', [central]);
    branchUser = await session('branch', [branch]);
    viewer = await session('viewer', [central]);
    await fn(rq.createRequest)({ data: { token: branchUser, loc: branch, toLocationId: central, itemId, quantity: 3 } });
    const b = await fn(rq.createRequest)({ data: { token: branchUser, loc: branch, toLocationId: central, itemId, quantity: 2 } });
    const inc = (await fn(rq.getRequests)({ data: { token: keeper, loc: central } })).incoming;
    await fn(rq.decideRequest)({ data: { token: keeper, loc: central, requestId: inc.find((x: any) => x.no === b.no).id, decision: 'approve' } });
    await zite.usages.create({ record: { summary: 't', locationId: branch, staffId: 'x', insideFlag: false } as any });
  });
  afterAll(async () => closePool());

  it('keeper sees requests to decide and to prepare at the source warehouse', async () => {
    const d = await fn(ops.getDashboard)({ data: { token: keeper, loc: central } });
    expect(d.toDecide).toBe(1);
    expect(d.toPrepare).toBe(1);
    expect(d.outOfRangeToday).toBe(0);
  });

  it('branch user sees only their own latest requests, newest first, and no manager counts', async () => {
    const d = await fn(ops.getDashboard)({ data: { token: branchUser, loc: branch } });
    expect(d.myRequests.map((r: any) => r.quantity)).toEqual([2, 3]);
    expect(d.myRequests[0]).toMatchObject({ itemName: 'db-drug', status: 'ok' });
    expect(d.toDecide).toBe(0);
    expect(d.toPrepare).toBe(0);
    expect(Array.isArray(d.incomingBoxes)).toBe(true);
  });

  it("admin sees today's out-of-range usages; viewer sees none of the personal/manager data", async () => {
    expect((await fn(ops.getDashboard)({ data: { token: admin, loc: central } })).outOfRangeToday).toBeGreaterThanOrEqual(1);
    const v = await fn(ops.getDashboard)({ data: { token: viewer, loc: central } });
    expect(v.myRequests).toEqual([]);
    expect(v.toDecide).toBe(0);
    expect(v.outOfRangeToday).toBe(0);
  });
});
