/**
 * Phase A end-to-end behaviour of the settings, geofences and geofenced consumption —
 * through the real server functions, on real PostgreSQL (DATABASE_URL required).
 *
 * Covered: settings RBAC + validation, geofence CRUD RBAC, role-over-site precedence,
 * admin exemption, out-of-range refusal, bad accuracy, missing permission, exception
 * with a reason, record-only mode, operations outside geoOps, the dispose-approval
 * switch, the stock-value switch, and the map API (RBAC, time range, SQL aggregation,
 * outside list, drug filter, TILE_URL).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o: { data: Record<string, unknown> }) => Promise<unknown>;

describe.skipIf(!enabled)('settings + geofences + geofenced operations (Phase A)', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool, getPool } = await import('../../standalone/platform/db/postgres');
  const { sha256 } = await import('../../src/lib/crypto.server');
  const settingsFn = await import('../../src/lib/settings.functions');
  const fenceFn = await import('../../src/lib/geofence.functions');
  const ops = await import('../../src/lib/ops.functions');
  const mapFn = await import('../../src/lib/map.functions');
  const { SETTINGS_DEFAULTS } = await import('../../src/lib/constants');

  const tag = `geo${Date.now().toString(36)}`;
  const tok = {
    admin: `${tag}-tok-admin`,
    keeper: `${tag}-tok-keeper`,
    branch: `${tag}-tok-branch`,
    viewer: `${tag}-tok-viewer`,
  };
  const staffIds: string[] = [];
  let siteA = '';
  let siteB = '';
  let itemId = '';
  let itemId2 = '';
  let batchId = '';
  let batchId2 = '';

  // Coordinates: the role fence sits on site A; the site fence is far away on purpose,
  // so "inside" can only happen if the role fence wins.
  const IN = { lat: 35.69, lng: 51.39, accuracy: 12, at: () => new Date().toISOString() };
  const OUT = { lat: 35.0, lng: 51.0, accuracy: 12, at: () => new Date().toISOString() };
  const SITE_FENCE = { lat: 36.5, lng: 52.5, radiusM: 20 };

  /** Patches the current settings row (a fresh object every time, so switches do not silently reset). */
  const save = async (patch: Partial<typeof SETTINGS_DEFAULTS>) => {
    const cur = (await (settingsFn.getSystemSettings as Call)({ data: { token: tok.admin } })) as typeof SETTINGS_DEFAULTS;
    return (settingsFn.saveSystemSettings as Call)({ data: { token: tok.admin, settings: { ...cur, ...patch } } });
  };
  const reset = () => save({ ...SETTINGS_DEFAULTS });

  const consume = (data: Record<string, unknown>) => (ops.consumePackages as Call)({ data: { token: tok.keeper, loc: siteA, confirmWithdrawal: true, usedFor: 'سالن تست', consumer: 'دکتر تست', reason: 'درمان', ...data } });

  const newPackage = async (which: 1 | 2 = 1, loc = siteA) =>
    (
      await zite.packages.create({
        record: {
          itemId: which === 1 ? itemId : itemId2,
          batchId: which === 1 ? batchId : batchId2,
          batchNumber: tag,
          expiryDate: '2099-01-01',
          locationId: loc,
          status: 'active',
          recallFlag: false,
        },
      })
    ).id;

  const auditCount = async () => (await getPool().query(`SELECT count(*)::int AS n FROM "AuditLog" WHERE "locationId" = ANY($1)`, [[siteA, siteB]])).rows[0].n as number;

  beforeAll(async () => {
    const loc = async (name: string, kind: string) => (await zite.locations.create({ record: { name, kind, active: true } })).id;
    siteA = await loc(`${tag}-siteA`, 'warehouse');
    siteB = await loc(`${tag}-siteB`, 'branch');

    const staff = async (name: string, role: string, locationIds: string[]) => {
      const s = await zite.staff.create({ record: { name, phone: `09${String(Date.now()).slice(-8)}${staffIds.length}`, role, locationIds: JSON.stringify(locationIds), active: true } });
      staffIds.push(s.id);
      await zite.sessions.create({ record: { token: await sha256(tok[name as keyof typeof tok]), staffId: s.id, expiresAt: new Date(Date.now() + 3600_000).toISOString() } });
      return s.id;
    };
    await staff('admin', 'admin', []);
    await staff('keeper', 'keeper', [siteA]);
    await staff('branch', 'branch', [siteA]);
    await staff('viewer', 'viewer', []);

    itemId = (await zite.items.create({ record: { name: `${tag}-drug1`, minStock: 0, withdrawalDays: 0, active: true, unitPrice: 1000 } })).id;
    itemId2 = (await zite.items.create({ record: { name: `${tag}-drug2`, minStock: 0, withdrawalDays: 0, active: true, unitPrice: 500 } })).id;
    batchId = (await zite.batches.create({ record: { itemId, batchNumber: `${tag}-b1`, expiryDate: '2099-01-01', recalled: false } })).id;
    batchId2 = (await zite.batches.create({ record: { itemId: itemId2, batchNumber: `${tag}-b2`, expiryDate: '2099-01-01', recalled: false } })).id;

    // role fence (keeper @ site A) + site fence (far away) + a site fence on site B for the fallback test
    await (fenceFn.saveGeofence as Call)({ data: { token: tok.admin, fence: { name: `${tag}-role`, scopeType: 'role', scopeId: 'keeper', lat: IN.lat, lng: IN.lng, radiusM: 100, active: true } } });
    await (fenceFn.saveGeofence as Call)({ data: { token: tok.admin, fence: { name: `${tag}-siteA`, scopeType: 'site', scopeId: siteA, ...SITE_FENCE, active: true } } });
    await (fenceFn.saveGeofence as Call)({ data: { token: tok.admin, fence: { name: `${tag}-siteB`, scopeType: 'site', scopeId: siteB, lat: IN.lat, lng: IN.lng, radiusM: 100, active: true } } });
  });

  afterAll(async () => {
    await reset().catch(() => {});
    await getPool().query(`DELETE FROM "Geofences" WHERE "name" LIKE $1`, [`${tag}%`]);
    await getPool().query(`DELETE FROM "PackageEvents" WHERE "locationId" = ANY($1)`, [[siteA, siteB]]);
    await getPool().query(`DELETE FROM "AuditLog" WHERE "locationId" = ANY($1) OR "staffId" = ANY($2)`, [[siteA, siteB], staffIds]);
    await getPool().query(`DELETE FROM "Packages" WHERE "batchNumber" = $1`, [tag]);
    await getPool().query(`DELETE FROM "Batches" WHERE "batchNumber" LIKE $1`, [`${tag}%`]);
    await getPool().query(`DELETE FROM "Items" WHERE "name" LIKE $1`, [`${tag}%`]);
    await getPool().query(`DELETE FROM "Sessions" WHERE "staffId" = ANY($1)`, [staffIds]);
    await getPool().query(`DELETE FROM "Staff" WHERE id = ANY($1)`, [staffIds]);
    await getPool().query(`DELETE FROM "Locations" WHERE "name" LIKE $1`, [`${tag}%`]);
    await closePool();
  });

  // ------------------------------------------------------------------ settings
  it('any signed-in user can read the settings; only an admin can save them', async () => {
    await reset();
    const read = (await (settingsFn.getSystemSettings as Call)({ data: { token: tok.viewer } })) as Record<string, unknown>;
    expect(read.nearDays).toBe(SETTINGS_DEFAULTS.nearDays);
    expect(read.geoEnforce).toBe(false);
    await expect(
      (settingsFn.saveSystemSettings as Call)({ data: { token: tok.keeper, settings: { ...SETTINGS_DEFAULTS, geoOps: ['use'] } } }),
    ).rejects.toThrow(/دسترسی/);
    await save({ nearDays: 120 });
    const after = (await (settingsFn.getSystemSettings as Call)({ data: { token: tok.viewer } })) as Record<string, unknown>;
    expect(after.nearDays).toBe(120);
    await save({ nearDays: SETTINGS_DEFAULTS.nearDays });
  });

  it('rejects nonsense settings (threshold order, no operations selected)', async () => {
    await expect(save({ nearDays: 30, criticalDays: 60 })).rejects.toThrow(/آستانهٔ بحران/);
    await expect(save({ geoEnforce: true, geoOps: [] })).rejects.toThrow(/حداقل یک نوع عملیات/);
  });

  // ------------------------------------------------------------------ geofences
  it('geofence CRUD is admin-only and validates its scope', async () => {
    await expect((fenceFn.listGeofences as Call)({ data: { token: tok.keeper } })).rejects.toThrow(/دسترسی/);
    await expect(
      (fenceFn.saveGeofence as Call)({ data: { token: tok.keeper, fence: { name: 'x', scopeType: 'site', scopeId: siteA, lat: 1, lng: 1, radiusM: 50, active: true } } }),
    ).rejects.toThrow(/دسترسی/);
    await expect(
      (fenceFn.saveGeofence as Call)({ data: { token: tok.admin, fence: { name: 'x', scopeType: 'site', scopeId: 'nope', lat: 1, lng: 1, radiusM: 50, active: true } } }),
    ).rejects.toThrow(/معتبر نیست/);
    await expect(
      (fenceFn.saveGeofence as Call)({ data: { token: tok.admin, fence: { name: 'x', scopeType: 'role', scopeId: 'nope', lat: 1, lng: 1, radiusM: 50, active: true } } }),
    ).rejects.toThrow(/معتبر نیست/);
    const list = (await (fenceFn.listGeofences as Call)({ data: { token: tok.admin } })) as { name: string; scopeLabel: string; radiusM: number }[];
    expect(list.find(f => f.name === `${tag}-role`)?.scopeLabel).toContain('انباردار');
    expect(list.find(f => f.name === `${tag}-siteA`)?.radiusM).toBe(SITE_FENCE.radiusM);
  });

  // ------------------------------------------------------------------ consumption
  it('inside the role fence → the operation is stored with its position (role beats site)', async () => {
    await save({ geoRecord: true, geoEnforce: true, geoAdminExempt: false, geoAllowException: false });
    const id = await newPackage();
    await consume({ packageIds: [id], geo: { ...IN, at: IN.at() } });
    expect((await zite.packages.findOne({ id }))?.status).toBe('used');
    const row = (await getPool().query(`SELECT lat, lng, accuracy, "distanceFromCenter", "insideFlag", "exceptionReason" FROM "AuditLog" WHERE "locationId" = $1 ORDER BY "createdAt" DESC LIMIT 1`, [siteA])).rows[0];
    expect(row.insideFlag).toBe(true);
    expect(row.distanceFromCenter).toBeLessThanOrEqual(100);
    expect(row.accuracy).toBe(12);
    expect(row.lat).toBeCloseTo(IN.lat, 5);
    expect(row.exceptionReason).toBeNull();
    const ev = (await getPool().query(`SELECT count(*)::int AS n, min("auditLogId") AS lid FROM "PackageEvents" WHERE "packageId" = $1`, [id])).rows[0];
    expect(ev.n).toBe(1);
    expect(ev.lid).toBeTruthy();
  });

  it('outside the fence → refused with a clear Persian message and the package stays active', async () => {
    await save({ geoRecord: true, geoEnforce: true, geoAdminExempt: false, geoAllowException: false });
    const id = await newPackage();
    const before = await auditCount();
    await expect(consume({ packageIds: [id], geo: { ...OUT, at: OUT.at() } })).rejects.toThrow(/خارج از محدوده/);
    expect((await zite.packages.findOne({ id }))?.status).toBe('active');
    expect(await auditCount()).toBe(before);
  });

  it('site fence applies when the role has none (branch user)', async () => {
    await save({ geoRecord: true, geoEnforce: true, geoAdminExempt: false, geoAllowException: false });
    const inside = await newPackage();
    await consume({ token: tok.branch, packageIds: [inside], geo: { lat: SITE_FENCE.lat, lng: SITE_FENCE.lng, accuracy: 8, at: new Date().toISOString() } });
    expect((await zite.packages.findOne({ id: inside }))?.status).toBe('used');
    const outside = await newPackage();
    await expect(consume({ token: tok.branch, packageIds: [outside], geo: { ...IN, at: IN.at() } })).rejects.toThrow(/خارج از محدوده/);
    expect((await zite.packages.findOne({ id: outside }))?.status).toBe('active');
  });

  it('admin exemption is a setting: on → allowed anywhere, off → refused', async () => {
    await save({ geoRecord: true, geoEnforce: true, geoAdminExempt: true, geoAllowException: false });
    const a = await newPackage();
    await consume({ token: tok.admin, packageIds: [a], geo: { ...OUT, at: OUT.at() } });
    expect((await zite.packages.findOne({ id: a }))?.status).toBe('used');
    const row = (await getPool().query(`SELECT "insideFlag", "distanceFromCenter" FROM "AuditLog" WHERE "id" = (SELECT "auditLogId" FROM "PackageEvents" WHERE "packageId" = $1)`, [a])).rows[0];
    expect(row.insideFlag).toBe(false); // stored honestly even though exempt
    expect(row.distanceFromCenter).toBeGreaterThan(SITE_FENCE.radiusM);

    await save({ geoAdminExempt: false });
    const b = await newPackage();
    await expect(consume({ token: tok.admin, packageIds: [b], geo: { ...OUT, at: OUT.at() } })).rejects.toThrow(/خارج از محدوده/);
    expect((await zite.packages.findOne({ id: b }))?.status).toBe('active');
  });

  it('accuracy worse than the threshold is refused (and retried by the operator)', async () => {
    await save({ geoRecord: true, geoEnforce: true, geoAdminExempt: false, geoAllowException: false, geoAccuracyM: 150 });
    const id = await newPackage();
    await expect(consume({ packageIds: [id], geo: { ...IN, accuracy: 500, at: IN.at() } })).rejects.toThrow(/دقت موقعیت/);
    expect((await zite.packages.findOne({ id }))?.status).toBe('active');
  });

  it('no permission from the browser → refused with a clear message', async () => {
    await save({ geoRecord: true, geoEnforce: true, geoAdminExempt: false, geoAllowException: false });
    const id = await newPackage();
    await expect(consume({ packageIds: [id] })).rejects.toThrow(/در دسترس نیست/);
    expect((await zite.packages.findOne({ id }))?.status).toBe('active');
  });

  it('an exception with a reason is only accepted when the setting allows it, and it lands in the audit log', async () => {
    await save({ geoRecord: true, geoEnforce: true, geoAdminExempt: false, geoAllowException: false });
    const refused = await newPackage();
    await expect(consume({ packageIds: [refused], geo: { exceptionReason: 'GPS خاموش بود' } })).rejects.toThrow(/در دسترس نیست/);

    await save({ geoAllowException: true });
    const id = await newPackage();
    await consume({ packageIds: [id], geo: { exceptionReason: 'داخل سالن، آنتن ضعیف' } });
    expect((await zite.packages.findOne({ id }))?.status).toBe('used');
    const row = (await getPool().query(`SELECT summary, "insideFlag", "exceptionReason" FROM "AuditLog" WHERE "id" = (SELECT "auditLogId" FROM "PackageEvents" WHERE "packageId" = $1)`, [id])).rows[0];
    expect(row.exceptionReason).toBe('داخل سالن، آنتن ضعیف');
    expect(row.insideFlag).toBeNull();
    expect(row.summary).toContain('استثنای موقعیت');

    // outside position + exception reason → accepted, but honestly marked outside
    const outsideEx = await newPackage();
    await consume({ packageIds: [outsideEx], geo: { ...OUT, at: OUT.at(), exceptionReason: 'خارج محوطه بود' } });
    const row2 = (await getPool().query(`SELECT "insideFlag", "exceptionReason", "distanceFromCenter" FROM "AuditLog" WHERE "id" = (SELECT "auditLogId" FROM "PackageEvents" WHERE "packageId" = $1)`, [outsideEx])).rows[0];
    expect(row2.insideFlag).toBe(false);
    expect(row2.exceptionReason).toBe('خارج محوطه بود');
    expect(row2.distanceFromCenter).toBeGreaterThan(0);
  });

  it('record-only mode stores outside positions but never refuses', async () => {
    await save({ geoRecord: true, geoEnforce: false, geoAdminExempt: false, geoAllowException: false });
    const id = await newPackage();
    await consume({ packageIds: [id], geo: { ...OUT, at: OUT.at() } });
    expect((await zite.packages.findOne({ id }))?.status).toBe('used');
    const row = (await getPool().query(`SELECT lat, "insideFlag" FROM "AuditLog" WHERE "id" = (SELECT "auditLogId" FROM "PackageEvents" WHERE "packageId" = $1)`, [id])).rows[0];
    expect(row.insideFlag).toBe(false);
    expect(Number(row.lat)).toBeCloseTo(OUT.lat, 5);
  });

  it('operation types outside geoOps are not affected', async () => {
    await save({ geoRecord: true, geoEnforce: true, geoOps: ['send'], geoAdminExempt: false, geoAllowException: false });
    const id = await newPackage();
    await consume({ packageIds: [id] }); // no position, but `use` is not in geoOps
    expect((await zite.packages.findOne({ id }))?.status).toBe('used');
    await save({ geoOps: ['use'] });
  });

  it('dispose needs an admin when the approval switch is on', async () => {
    await save({ disposeNeedsApproval: true });
    const id = await newPackage();
    await expect((ops.disposePackage as Call)({ data: { token: tok.keeper, loc: siteA, packageId: id, reason: 'تست' } })).rejects.toThrow(/تایید مدیر/);
    expect((await zite.packages.findOne({ id }))?.status).toBe('active');
    await (ops.disposePackage as Call)({ data: { token: tok.admin, loc: siteA, packageId: id, reason: 'تست' } });
    expect((await zite.packages.findOne({ id }))?.status).toBe('disposed');
    await save({ disposeNeedsApproval: false });
  });

  it('stock value is computed from the unit price only when the switch is on', async () => {
    await save({ showStockValue: true });
    const id = await newPackage(1);
    const stock = (await (ops.getStock as Call)({ data: { token: tok.keeper, loc: siteA } })) as { itemId: string; value: number; total: number }[];
    const g = stock.find(x => x.itemId === itemId);
    expect(g).toBeTruthy();
    expect(g!.value).toBe(g!.total * 1000);
    const catalog = (await (ops.getCatalog as Call)({ data: { token: tok.keeper } })) as { id: string; unitPrice: number }[];
    expect(catalog.find(i => i.id === itemId)?.unitPrice).toBe(1000);
    await save({ showStockValue: false });
    void id;
  });

  // ------------------------------------------------------------------ map API
  it('the map is visible to admins and viewers only', async () => {
    await expect((mapFn.getMapData as Call)({ data: { token: tok.keeper } })).rejects.toThrow(/دسترسی/);
    const data = (await (mapFn.getMapData as Call)({ data: { token: tok.viewer } })) as { points: unknown[]; outside: unknown[] };
    expect(Array.isArray(data.points)).toBe(true);
    expect(Array.isArray(data.outside)).toBe(true);
  });

  it('aggregates in SQL: same rounded cell + type + location collapse into one counted point', async () => {
    const before = (await (mapFn.getMapData as Call)({ data: { token: tok.admin, from: new Date(Date.now() - 864e5).toISOString(), to: new Date().toISOString() } })) as { points: { n: number }[] };
    const beforeTotal = before.points.reduce((s, p) => s + p.n, 0);
    const a = await newPackage(1);
    const b = await newPackage(1);
    await consume({ packageIds: [a], geo: { ...IN, at: IN.at() } });
    await consume({ packageIds: [b], geo: { ...IN, at: IN.at() } });
    const after = (await (mapFn.getMapData as Call)({ data: { token: tok.admin, from: new Date(Date.now() - 864e5).toISOString(), to: new Date().toISOString() } })) as { points: { lat: number; lng: number; type: string; n: number }[]; total: number };
    const afterTotal = after.points.reduce((s, p) => s + p.n, 0);
    expect(afterTotal).toBe(beforeTotal + 2);
    const cell = after.points.find(p => Math.abs(p.lat - IN.lat) < 0.01 && Math.abs(p.lng - IN.lng) < 0.01 && p.type === 'use');
    expect(cell).toBeTruthy();
    expect(cell!.n).toBeGreaterThanOrEqual(2);
    expect(after.points.length).toBeLessThan(beforeTotal + 2); // grouping actually happened
  });

  it('the time-range filter excludes older operations', async () => {
    const oldAt = new Date(Date.now() - 40 * 864e5).toISOString();
    await getPool().query(
      `INSERT INTO "AuditLog" (summary, type, "locationId", "staffName", "packageCount", lat, lng, "insideFlag", "createdAt") VALUES ($1,'use',$2,'ghost',1,$3,$4,false,$5)`,
      [`${tag}-old-row`, siteA, SITE_FENCE.lat, SITE_FENCE.lng, oldAt],
    );
    const last30 = (await (mapFn.getMapData as Call)({ data: { token: tok.admin, from: new Date(Date.now() - 30 * 864e5).toISOString(), to: new Date().toISOString() } })) as { total: number };
    const last60 = (await (mapFn.getMapData as Call)({ data: { token: tok.admin, from: new Date(Date.now() - 60 * 864e5).toISOString(), to: new Date().toISOString() } })) as { total: number };
    expect(last60.total).toBe(last30.total + 1);
    // Jalali range expressed as ISO instants works the same way (the UI converts with +03:30)
    const exact = (await (mapFn.getMapData as Call)({ data: { token: tok.admin, from: `${oldAt.slice(0, 10)}T00:00:00.000Z`, to: `${oldAt.slice(0, 10)}T23:59:59.999Z` } })) as { total: number };
    expect(exact.total).toBe(1);
  });

  it('outside list, drug filter and TILE_URL', async () => {
    await save({ geoRecord: true, geoEnforce: true, geoAdminExempt: false, geoAllowException: true });
    const far = await newPackage(2);
    await consume({ packageIds: [far], geo: { ...OUT, at: OUT.at(), exceptionReason: 'تست استثنا' } });

    const all = (await (mapFn.getMapData as Call)({ data: { token: tok.admin, from: new Date(Date.now() - 864e5).toISOString(), to: new Date().toISOString() } })) as { outside: { summary: string; insideFlag: boolean | null; exceptionReason: string | null }[] };
    expect(all.outside.some(o => o.exceptionReason === 'تست استثنا')).toBe(true);
    expect(all.outside.some(o => o.insideFlag === false)).toBe(true);
    expect(all.outside.some(o => o.exceptionReason !== null)).toBe(true);

    const only2 = (await (mapFn.getMapData as Call)({ data: { token: tok.admin, from: new Date(Date.now() - 864e5).toISOString(), to: new Date().toISOString(), itemId: itemId2 } })) as { total: number; points: { n: number }[] };
    expect(only2.total).toBe(1); // only the drug-2 operation

    const locOnly = (await (mapFn.getMapData as Call)({ data: { token: tok.admin, from: new Date(Date.now() - 864e5).toISOString(), to: new Date().toISOString(), locationId: siteB } })) as { total: number };
    expect(locOnly.total).toBe(0);

    process.env.TILE_URL = 'https://tiles.example/{z}/{x}/{y}.png';
    const meta = (await (mapFn.getMapMeta as Call)({ data: { token: tok.viewer } })) as { tileUrl: string };
    expect(meta.tileUrl).toBe('https://tiles.example/{z}/{x}/{y}.png');
    delete process.env.TILE_URL;
    const meta2 = (await (mapFn.getMapMeta as Call)({ data: { token: tok.viewer } })) as { tileUrl: string };
    expect(meta2.tileUrl).toBe('');
  });
});
