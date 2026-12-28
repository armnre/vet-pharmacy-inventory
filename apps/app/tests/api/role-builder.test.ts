/* eslint-disable @typescript-eslint/no-explicit-any */
// PR-3c (C12 + C3): role builder — permission matrix, deny-by-default, no escalation, role location scope,
// soft delete (no physical delete) and the self-password-reset guard. Drives the real server functions on PostgreSQL.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o?: { data: Record<string, unknown> }) => Promise<any>;
const fn = (f: unknown) => f as Call;

describe.skipIf(!enabled)('C12 role builder + C3 self-reset guard', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool } = await import('../../standalone/platform/db/postgres');
  const { sha256, randomToken } = await import('../../src/lib/crypto.server');
  const admin = await import('../../src/lib/admin.functions');
  const auth = await import('../../src/lib/auth.functions');
  const ops = await import('../../src/lib/ops.functions');
  const ship = await import('../../src/lib/shipping.functions');
  const req = await import('../../src/lib/requests.functions');
  const { pagesFor, tabsFor } = await import('../../src/lib/nav');

  const tag = `rb-${Date.now() % 1e6}`;
  const central = { id: '' };
  const loc1 = { id: '' };
  const loc2 = { id: '' };
  let itemId = '';
  let adminId = '';
  let adminTok = '';
  const tok: Record<string, string> = {};

  const newSession = async (staffId: string) => {
    const t = randomToken();
    await zite.sessions.create({ record: { token: await sha256(t), staffId, expiresAt: new Date(Date.now() + 3600_000).toISOString() } as any });
    return t;
  };
  const makeStaff = async (key: string, role: string, locationIds: string[], extra: Record<string, unknown> = {}) => {
    const s = await zite.staff.create({ record: { name: `${tag}-${key}`, phone: null, role, locationIds: JSON.stringify(locationIds), active: true, username: null, passwordHash: null, ...extra } as any });
    tok[key] = await newSession(s.id);
    return s.id;
  };
  const roleIdByName = async (name: string) => (await zite.roles.findOne({ filters: { name } }))!.id;
  const makeRole = async (name: string, data: Record<string, unknown>) => {
    await fn(admin.saveRole)({ data: { token: adminTok, name, baseRole: 'branch', geoRequired: false, locationIds: [], description: '', active: true, ...data } });
    return roleIdByName(name);
  };
  const perms = async (token: string) => (await fn(auth.getMe)({ data: { token } })) as { permissions: string[]; role: string; roleTitle: string; allowed: { id: string }[] };

  beforeAll(async () => {
    central.id = (await zite.locations.create({ record: { name: `${tag}-central`, kind: 'warehouse', parentId: null, isCentral: true, active: true } as any })).id;
    loc1.id = (await zite.locations.create({ record: { name: `${tag}-branch1`, kind: 'branch', parentId: central.id, isCentral: false, active: true } as any })).id;
    loc2.id = (await zite.locations.create({ record: { name: `${tag}-branch2`, kind: 'branch', parentId: central.id, isCentral: false, active: true } as any })).id;
    itemId = (await zite.items.create({ record: { name: `${tag}-drug`, category: '', unit: '', minStock: 0, storage: '', withdrawalDays: 0, active: true } as any })).id;
    adminId = await makeStaff('admin', 'admin', []);
    adminTok = tok.admin;
    await makeStaff('keeper', 'keeper', [central.id]);
  });
  afterAll(async () => {
    await closePool();
  });

  it('lists four read-only system roles; they can never be edited, deactivated or deleted; role admin is admin-only', async () => {
    const list = (await fn(admin.listRoles)({ data: { token: adminTok } })) as any[];
    const system = list.filter(r => r.system);
    expect(system.map(r => r.id).sort()).toEqual(['system:admin', 'system:branch', 'system:keeper', 'system:viewer']);
    for (const r of system) {
      expect(r.deletable).toBe(false);
      expect(r.users).toBeGreaterThanOrEqual(0);
    }
    expect(system.find(r => r.id === 'system:admin').permissions.length).toBe(27);
    expect(system.find(r => r.id === 'system:keeper').attendanceTracked).toBe(true);
    expect(system.find(r => r.id === 'system:branch').attendanceTracked).toBe(true);
    expect(system.find(r => r.id === 'system:admin').attendanceTracked).toBe(false);
    expect(system.find(r => r.id === 'system:branch').permissions).toEqual(expect.arrayContaining(['consume', 'box-receive', 'request']));
    expect(system.find(r => r.id === 'system:branch').permissions).not.toContain('send');
    await expect(fn(admin.deleteRole)({ data: { token: adminTok, id: 'system:admin' } })).rejects.toThrow(/سیستمی/);
    await expect(fn(admin.saveRole)({ data: { token: adminTok, id: 'system:branch', name: 'xx', baseRole: 'branch', geoRequired: true, permissions: [], description: '', active: true } })).rejects.toThrow(/سیستمی/);
    await expect(fn(admin.listRoles)({ data: { token: tok.keeper } })).rejects.toThrow();
    await expect(fn(admin.saveRole)({ data: { token: tok.keeper, name: `${tag}-hack`, baseRole: 'branch', geoRequired: false, permissions: ['scan'], description: '', active: true } })).rejects.toThrow();
    await expect(fn(admin.deleteRole)({ data: { token: tok.keeper, id: 'system:viewer' } })).rejects.toThrow();
    expect(await zite.roles.findOne({ filters: { name: `${tag}-hack` } })).toBeUndefined();
  });

  it('explicit matrix: unchecked permissions are hidden from the menu and refused by the server', async () => {
    const rid = await makeRole(`${tag}-matrix`, { baseRole: 'branch', permissions: ['request', 'scan', 'stock-view'] });
    await makeStaff('matrix', 'branch', [loc1.id], { customRoleId: rid });
    const t = tok.matrix;
    const me = await perms(t);
    expect([...me.permissions].sort()).toEqual(['request', 'scan', 'stock-view']);
    expect(me.role).toBe('branch');
    expect(me.roleTitle).toBe(`${tag}-matrix`);
    const pages = pagesFor({ role: 'branch', permissions: me.permissions }).map(p => p.key);
    expect(pages).toEqual(['stock', 'scan', 'scan-diagnostics', 'request']);
    expect(tabsFor({ role: 'branch', permissions: me.permissions }).map(x => x.key)).toEqual(['home', 'request', 'scan', 'more']);
    // granted: stock + request
    await expect(fn(ops.getStock)({ data: { token: t, loc: loc1.id } })).resolves.toBeTruthy();
    await expect(fn(req.createRequest)({ data: { token: t, loc: loc1.id, toLocationId: central.id, lines: [{ itemId, quantity: 1 }] } })).resolves.toMatchObject({ ok: true, no: expect.any(Number) });
    // not granted: box-receive, consume
    await expect(fn(ship.checkInbound)({ data: { token: t, loc: loc1.id, shipmentId: 'x', code: 'x' } })).rejects.toThrow(/دسترسی ندارد/);
    await expect(fn(ship.receiveShipment)({ data: { token: t, loc: loc1.id, shipmentId: 'x', mode: 'all' } })).rejects.toThrow(/دسترسی ندارد/);
    await expect(fn(ops.consumePackages)({ data: { token: t, loc: loc1.id, packageIds: ['nope'], confirmWithdrawal: true, usedFor: 'تست', consumer: 'تست', reason: 'تست' } })).rejects.toThrow(/اجازهٔ ثبت مصرف ندارد/);
    expect(await zite.requests.findAll({ filters: { locationId: loc1.id }, limit: 5 })).toMatchObject({ records: [expect.objectContaining({ itemId })] });
  });

  it('no escalation: permissions outside the base pattern are refused with a clear message and nothing is saved', async () => {
    await expect(makeRole(`${tag}-esc1`, { baseRole: 'branch', permissions: ['send'] })).rejects.toThrow(/مجاز نیست/);
    await expect(makeRole(`${tag}-esc2`, { baseRole: 'viewer', permissions: ['consume'] })).rejects.toThrow(/مجاز نیست/);
    await expect(makeRole(`${tag}-esc3`, { baseRole: 'keeper', permissions: ['users-manage'] })).rejects.toThrow(/مجاز نیست/);
    for (const n of ['esc1', 'esc2', 'esc3']) expect(await zite.roles.findOne({ filters: { name: `${tag}-${n}` } })).toBeUndefined();
    // unknown permission keys are refused like any other key outside the base pattern
    await expect(makeRole(`${tag}-unknown`, { baseRole: 'branch', permissions: ['request', 'made-up-key'] })).rejects.toThrow(/مجاز نیست/);
    expect(await zite.roles.findOne({ filters: { name: `${tag}-unknown` } })).toBeUndefined();
  });

  it('deny-by-default: an empty matrix grants nothing', async () => {
    const rid = await makeRole(`${tag}-empty`, { baseRole: 'branch', permissions: [] });
    await makeStaff('empty', 'branch', [loc1.id], { customRoleId: rid });
    const t = tok.empty;
    const me = await perms(t);
    expect(me.permissions).toEqual([]);
    expect(pagesFor({ role: 'branch', permissions: me.permissions })).toEqual([]);
    expect(tabsFor({ role: 'branch', permissions: me.permissions }).map(x => x.key)).toEqual(['home', 'more']);
    await expect(fn(req.createRequest)({ data: { token: t, loc: loc1.id, toLocationId: central.id, lines: [{ itemId, quantity: 1 }] } })).rejects.toThrow(/دسترسی ندارد/);
    await expect(fn(ship.checkInbound)({ data: { token: t, loc: loc1.id, shipmentId: 'x', code: 'x' } })).rejects.toThrow(/دسترسی ندارد/);
    await expect(fn(ops.consumePackages)({ data: { token: t, loc: loc1.id, packageIds: ['nope'], confirmWithdrawal: true, usedFor: 'تست', consumer: 'تست', reason: 'تست' } })).rejects.toThrow(/اجازهٔ ثبت مصرف ندارد/);
  });

  it('role location scope narrows the user to the chosen locations; unknown locations are refused', async () => {
    const rid = await makeRole(`${tag}-scope`, { baseRole: 'branch', permissions: ['stock-view'], locationIds: [loc1.id] });
    await makeStaff('scoped', 'branch', [loc1.id, loc2.id], { customRoleId: rid });
    const me = await perms(tok.scoped);
    expect(me.allowed.map(l => l.id)).toEqual([loc1.id]);
    await expect(fn(ops.getStock)({ data: { token: tok.scoped, loc: loc1.id } })).resolves.toBeTruthy();
    await expect(fn(ops.getStock)({ data: { token: tok.scoped, loc: loc2.id } })).rejects.toThrow(/این محل دسترسی ندارید/);
    await expect(fn(admin.saveRole)({ data: { token: adminTok, name: `${tag}-badloc`, baseRole: 'branch', geoRequired: false, permissions: ['scan'], locationIds: ['no-such-loc'], description: '', active: true } })).rejects.toThrow(/معتبر نیست/);
    expect(await zite.roles.findOne({ filters: { name: `${tag}-badloc` } })).toBeUndefined();
  });

  it('soft delete keeps the row, refuses in-use roles and deactivated roles stop being assignable', async () => {
    const rid = await makeRole(`${tag}-gone`, { baseRole: 'branch', permissions: ['scan'] });
    await fn(admin.deleteRole)({ data: { token: adminTok, id: rid } });
    const row = await zite.roles.findOne({ id: rid });
    expect(row).toBeTruthy();
    expect(row!.active).toBe(false);
    expect(row!.deletedAt).toBeTruthy();
    const listed = ((await fn(admin.listRoles)({ data: { token: adminTok } })) as any[]).find(r => r.id === rid);
    expect(listed).toMatchObject({ active: false, deletable: false });
    await expect(fn(admin.deleteRole)({ data: { token: adminTok, id: rid } })).rejects.toThrow(/پیدا نشد/);
    await expect(fn(admin.saveStaff)({ data: { token: adminTok, staff: { name: 'xx', phone: '09120000001', role: 'branch', customRoleId: rid, locationIds: [loc1.id] } } })).rejects.toThrow(/معتبر نیست/);

    const used = await makeRole(`${tag}-used`, { baseRole: 'branch', permissions: ['scan'] });
    const uid = await makeStaff('used', 'branch', [loc1.id], { customRoleId: used });
    await expect(fn(admin.deleteRole)({ data: { token: adminTok, id: used } })).rejects.toThrow(/کاربرانی داده شده/);
    expect((await zite.roles.findOne({ id: used }))!.active).not.toBe(false);

    // deactivating the role drops its users back to the base pattern
    await fn(admin.saveRole)({ data: { token: adminTok, id: used, name: `${tag}-used`, baseRole: 'branch', geoRequired: false, permissions: ['scan'], description: '', active: false } });
    expect((await perms(tok.used)).permissions).toContain('consume');
    expect((await perms(tok.used)).roleTitle).not.toBe(`${tag}-used`);
    void uid;
  });

  it('changing the base pattern carries the assigned users along and every change is audited', async () => {
    const rid = await makeRole(`${tag}-sync`, { baseRole: 'branch', permissions: ['scan'] });
    await makeStaff('sync', 'branch', [loc1.id], { customRoleId: rid });
    expect((await perms(tok.sync)).role).toBe('branch');
    await fn(admin.saveRole)({ data: { token: adminTok, id: rid, name: `${tag}-sync`, baseRole: 'keeper', geoRequired: false, permissions: ['scan', 'receive-goods'], description: 'به‌روزرسانی', active: true } });
    const me = await perms(tok.sync);
    expect(me.role).toBe('keeper');
    expect([...me.permissions].sort()).toEqual(['receive-goods', 'scan']);
    expect(pagesFor({ role: 'keeper', permissions: me.permissions }).map(p => p.key)).toEqual(['receive', 'scan', 'scan-diagnostics']);
    const logs = (await zite.auditLog.findAll({ filters: { staffName: `${tag}-admin` }, limit: 50 })).records.map(l => l.summary ?? '');
    expect(logs.some(s => s.includes('ساخت نقش') && s.includes(`${tag}-sync`))).toBe(true);
    expect(logs.some(s => s.includes('ویرایش نقش') && s.includes('۲ مجوز'))).toBe(true);
  });

  it('legacy saveRole without a matrix keeps the old ticks semantics (megaprompt 3 compatibility)', async () => {
    const rid = await makeRole(`${tag}-legacy`, { baseRole: 'branch', canConsume: false, canRequest: true });
    expect((await zite.roles.findOne({ id: rid }))!.permissions ?? null).toBeNull();
    await makeStaff('legacy', 'branch', [loc1.id], { customRoleId: rid });
    const me = await perms(tok.legacy);
    expect(me.permissions).not.toContain('consume');
    expect(me.permissions).toEqual(expect.arrayContaining(['request', 'box-receive', 'scan']));
    await expect(fn(ops.consumePackages)({ data: { token: tok.legacy, loc: loc1.id, packageIds: ['nope'], confirmWithdrawal: true, usedFor: 'تست', consumer: 'تست', reason: 'تست' } })).rejects.toThrow(/اجازهٔ ثبت مصرف ندارد/);
  });

  it('C3: admin cannot reset their own password from the users screen, but can still reset someone else', async () => {
    await expect(fn(admin.resetStaffPassword)({ data: { token: adminTok, id: adminId } })).rejects.toThrow(/رمز خودتان/);
    const victim = await makeStaff('victim', 'branch', [loc1.id], { phone: `0912${String(Date.now() % 1e7).padStart(7, '0')}` });
    const r = await fn(admin.resetStaffPassword)({ data: { token: adminTok, id: victim } });
    expect(r.password.length).toBeGreaterThanOrEqual(8);
    expect(r.username).toBeTruthy();
  });
});
