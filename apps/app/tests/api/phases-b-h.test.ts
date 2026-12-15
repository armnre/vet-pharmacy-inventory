/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Phases B–H through the real server functions on real PostgreSQL: suppliers, purchase-order
 * lifecycle, reorder suggestions, cold-chain alert, controlled-drug guard, API keys and scopes.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { suggestQty } from '../../src/lib/procurement.server';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o?: { data: Record<string, unknown> }) => Promise<any>;

describe('reorder policy', () => {
  it('orders up to max, else reorderQty, else back to 2×min', () => {
    expect(suggestQty({ minStock: 5 }, 6, 0)).toBe(0);
    expect(suggestQty({ minStock: 5 }, 3, 0)).toBe(7);
    expect(suggestQty({ reorderPoint: 10, reorderQty: 20 }, 4, 0)).toBe(20);
    expect(suggestQty({ reorderPoint: 10, maxStock: 30 }, 4, 2)).toBe(24);
    expect(suggestQty({ reorderPoint: 10, reorderQty: 20 }, 4, 8)).toBe(0);
  });
});

describe.skipIf(!enabled)('phases B–H on PostgreSQL', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool } = await import('../../standalone/platform/db/postgres');
  const { sha256, randomToken } = await import('../../src/lib/crypto.server');
  const proc = await import('../../src/lib/procurement.functions');
  const comp = await import('../../src/lib/compliance.functions');
  const keys = await import('../../src/lib/apikeys.functions');
  const admin = await import('../../src/lib/admin.functions');
  const { requireApiKey } = await import('../../src/lib/apikeys.server');
  const fn = (f: unknown) => f as Call;
  const tok: Record<string, string> = {};
  let loc = '';
  let itemId = '';

  beforeAll(async () => {
    const l = await zite.locations.create({ record: { name: 'phB-loc', kind: 'warehouse', parentId: null, isCentral: true, active: true } });
    loc = l.id;
    for (const role of ['admin', 'keeper', 'viewer']) {
      const s = await zite.staff.create({ record: { name: `phB-${role}`, phone: null, role, locationIds: JSON.stringify([loc]), active: true, username: null, passwordHash: null } as any });
      tok[role] = randomToken();
      await zite.sessions.create({ record: { token: await sha256(tok[role]), staffId: s.id, expiresAt: new Date(Date.now() + 3600e3).toISOString() } });
    }
  });
  afterAll(() => closePool());

  it('supplier + PO lifecycle with guarded transitions', async () => {
    await fn(proc.saveSupplier)({ data: { token: tok.keeper, name: 'پخش البرز', phone: '021', contact: '', notes: '', active: true } });
    const sup = (await fn(proc.listSuppliers)({ data: { token: tok.viewer } })).find((s: any) => s.name === 'پخش البرز');
    const it0 = await zite.items.create({ record: { name: 'phB-drug', category: '', unit: '', minStock: 5, storage: '', withdrawalDays: 0, active: true, unitPrice: 1000, reorderPoint: 5, reorderQty: 12, supplierId: sup.id } });
    itemId = it0.id;
    await expect(fn(proc.saveSupplier)({ data: { token: tok.viewer, name: 'x y', phone: '', contact: '', notes: '', active: true } })).rejects.toThrow();
    const sug = await fn(proc.getReorderSuggestions)({ data: { token: tok.keeper } });
    expect(sug.find((s: any) => s.itemId === itemId)?.qty).toBe(12);
    const { count } = await fn(proc.createDraftsFromSuggestions)({ data: { token: tok.keeper, locationId: loc, picks: [{ itemId, qty: 12, supplierId: sup.id }] } });
    expect(count).toBe(1);
    const po = (await fn(proc.listPurchaseOrders)({ data: { token: tok.keeper } })).find((p: any) => p.lines.some((l: any) => l.itemId === itemId));
    expect(po.status).toBe('draft');
    expect(po.total).toBe(12000);
    await expect(fn(proc.setPurchaseOrderStatus)({ data: { token: tok.keeper, id: po.id, status: 'received' } })).rejects.toThrow('مجاز نیست');
    await fn(proc.setPurchaseOrderStatus)({ data: { token: tok.keeper, id: po.id, status: 'ordered' } });
    const after = await fn(proc.getReorderSuggestions)({ data: { token: tok.keeper } });
    expect(after.find((s: any) => s.itemId === itemId)).toBeUndefined();
    await expect(fn(proc.savePurchaseOrder)({ data: { token: tok.keeper, id: po.id, supplierId: sup.id, locationId: loc, lines: [{ itemId, qty: 1, unitPrice: 0 }], note: '', expectedDate: '' } })).rejects.toThrow('پیش‌نویس');
  });

  it('only admins flag a drug as controlled', async () => {
    const base = { name: 'phB-drug', category: '', unit: '', minStock: 5, storage: '', withdrawalDays: 0, active: true, id: itemId };
    await expect(fn(admin.saveItem)({ data: { token: tok.keeper, ...base, controlled: true } })).rejects.toThrow('فقط مدیر');
    await fn(admin.saveItem)({ data: { token: tok.admin, ...base, controlled: true } });
    const reg = await fn(comp.getControlledRegister)({ data: { token: tok.viewer } });
    expect(reg).toHaveProperty('stock');
  });

  it('out-of-range fridge reading raises one notification', async () => {
    expect((await fn(comp.addColdReading)({ data: { token: tok.keeper, loc, tempC: 5, note: '' } })).outOfRange).toBe(false);
    expect((await fn(comp.addColdReading)({ data: { token: tok.keeper, loc, tempC: 11, note: 'در باز ماند' } })).outOfRange).toBe(true);
    const notes = await fn(comp.listNotifications)({ data: { token: tok.keeper } });
    expect(notes.filter((n: any) => n.kind === 'cold').length).toBeGreaterThanOrEqual(1);
    await fn(comp.markNotificationsRead)({ data: { token: tok.keeper, ids: [notes[0].id] } });
  });

  it('API keys: admin-only, shown once, scoped, revocable', async () => {
    await expect(fn(keys.createApiKey)({ data: { token: tok.keeper, name: 'acc', scopes: ['stock:read'] } })).rejects.toThrow();
    const { key } = await fn(keys.createApiKey)({ data: { token: tok.admin, name: 'acc', scopes: ['stock:read'] } });
    const req = (k: string) => new Request('http://x/api/v1/stock', { headers: { authorization: `Bearer ${k}` } });
    expect(await requireApiKey(req(key), 'stock:read')).toBeNull();
    expect((await requireApiKey(req(key), 'items:read'))?.status).toBe(403);
    expect((await requireApiKey(req('vp_' + '0'.repeat(40)), 'stock:read'))?.status).toBe(401);
    const k = (await fn(keys.listApiKeys)({ data: { token: tok.admin } })).find((x: any) => x.name === 'acc');
    expect(JSON.stringify(k)).not.toContain(key);
    await fn(keys.revokeApiKey)({ data: { token: tok.admin, id: k.id } });
    expect((await requireApiKey(req(key), 'stock:read'))?.status).toBe(401);
  });
});
