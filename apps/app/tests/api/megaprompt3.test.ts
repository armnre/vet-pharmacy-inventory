/* eslint-disable @typescript-eslint/no-explicit-any */
// Megaprompt 3, T7–T12, end to end on PostgreSQL: each test drives the real server functions.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o?: { data: Record<string, unknown> }) => Promise<any>;
const fn = (f: unknown) => f as Call;

describe.skipIf(!enabled)('megaprompt 3 — T7..T12', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool } = await import('../../standalone/platform/db/postgres');
  const { sha256, randomToken } = await import('../../src/lib/crypto.server');
  const admin = await import('../../src/lib/admin.functions');
  const auth = await import('../../src/lib/auth.functions');
  const labels = await import('../../src/lib/labels.functions');
  const proc = await import('../../src/lib/procurement.functions');
  const ops = await import('../../src/lib/ops.functions');
  const rep = await import('../../src/lib/reports.functions');
  const arch = await import('../../src/lib/archive.functions');
  const settingsFn = await import('../../src/lib/settings.functions');
  const tag = `m3-${Date.now() % 1e6}`;
  let loc = '', itemId = '', batchId = '';
  const tok: Record<string, string> = {};
  let savedSettings: any;

  const staff = async (key: string, role: string, extra: Record<string, unknown> = {}) => {
    const s = await zite.staff.create({ record: { name: `${tag}-${key}`, phone: null, role, locationIds: JSON.stringify([loc]), active: true, username: null, passwordHash: null, ...extra } as any });
    const t = randomToken();
    await zite.sessions.create({ record: { token: await sha256(t), staffId: s.id, expiresAt: new Date(Date.now() + 3600_000).toISOString() } as any });
    tok[key] = t;
    return s.id;
  };
  const pkgs = async (n: number) => {
    const out: string[] = [];
    for (let i = 0; i < n; i++) out.push((await zite.packages.create({ record: { itemId, batchId, batchNumber: tag, expiryDate: '2031-01-01', locationId: loc, status: 'active', recallFlag: false, publicId: `${tag}${i}${Math.random().toString(36).slice(2, 8)}`.toUpperCase() } as any })).id);
    return out;
  };
  const consume = (who: string, ids: string[], geo?: unknown) =>
    fn(ops.consumePackages)({ data: { token: tok[who], loc, packageIds: ids, confirmWithdrawal: true, usedFor: 'سالن ۲', consumer: 'دکتر آزمون', reason: 'درمان', geo } });

  beforeAll(async () => {
    loc = (await zite.locations.create({ record: { name: `${tag}-loc`, kind: 'warehouse', parentId: null, isCentral: false, active: true } })).id;
    await staff('admin', 'admin');
    await staff('keeper', 'keeper');
    savedSettings = await fn(settingsFn.getSystemSettings)({ data: { token: tok.admin } });
  });
  afterAll(async () => {
    await fn(settingsFn.saveSystemSettings)({ data: { token: tok.admin, settings: savedSettings } });
    delete process.env.VIDEO_QUOTA_MB;
    await closePool();
  });

  it('T7 — admin reset gives a temporary password, ends old sessions and forces a change before any work', async () => {
    const id = await staff('victim', 'keeper', { phone: `0912${Date.now() % 1e7}`.padEnd(11, '0') });
    const old = tok.victim;
    const r = await fn(admin.resetStaffPassword)({ data: { token: tok.admin, id } });
    expect(r.username).toBeTruthy();
    expect(r.password.length).toBeGreaterThanOrEqual(8);
    await expect(fn(auth.getMe)({ data: { token: old } })).rejects.toThrow();
    const s = await fn(auth.passwordSignIn)({ data: { username: r.username, password: r.password } });
    await expect(fn(ops.getStock)({ data: { token: s.token, loc } })).rejects.toThrow(/رمز موقت/);
    await expect(fn(admin.resetStaffPassword)({ data: { token: tok.keeper, id } })).rejects.toThrow();
    await fn(admin.changeMyPassword)({ data: { token: s.token, current: r.password, username: `${tag}-new`, password: 'NewPass!2345' } });
    await expect(fn(ops.getStock)({ data: { token: s.token, loc } })).resolves.toBeTruthy();
    await expect(fn(auth.passwordSignIn)({ data: { username: r.username, password: r.password } })).rejects.toThrow();
  });

  it('T9 — the brand (manufacturer) is separate from the supplier and both reach the label', async () => {
    const m = await fn(proc.saveManufacturer)({ data: { token: tok.admin, name: `${tag} برند`, country: 'ایران', phone: '', notes: '', active: true } });
    const mId = m.id ?? (await zite.manufacturers.findOne({ filters: { name: `${tag} برند` } }))!.id;
    itemId = (await zite.items.create({ record: { name: `${tag}-drug`, category: '', unit: '', minStock: 0, storage: '', withdrawalDays: 0, active: true, manufacturerId: mId } as any })).id;
    batchId = (await zite.batches.create({ record: { batchNumber: tag, itemId, expiryDate: '2031-01-01', supplier: `${tag} پخش`, recalled: false } as any })).id;
    await pkgs(2);
    const sheets = await fn(labels.getReprintLabels)({ data: { token: tok.keeper, loc, batchId } });
    expect(sheets[0]).toMatchObject({ manufacturer: `${tag} برند`, supplier: `${tag} پخش` });
  });

  it('T8 — reprint rebuilds the same QR labels for a batch, is logged, and is managers-only', async () => {
    const a = await fn(labels.getReprintLabels)({ data: { token: tok.keeper, loc, batchId } });
    const b = await fn(labels.getReprintLabels)({ data: { token: tok.keeper, loc, batchId } });
    expect(a[0].serials.length).toBe(2);
    expect(b[0].serials).toEqual(a[0].serials); // reprint = identical codes, not new packages
    const log = await zite.auditLog.findAll({ filters: { staffName: `${tag}-keeper` }, limit: 20 });
    expect(log.records.filter(l => (l.summary ?? '').includes('چاپ مجدد')).length).toBeGreaterThanOrEqual(2);
    await staff('viewer', 'viewer');
    await expect(fn(labels.getReprintLabels)({ data: { token: tok.viewer, loc, batchId } })).rejects.toThrow();
    const st = await fn(settingsFn.getSystemSettings)({ data: { token: tok.keeper } });
    expect(st).toMatchObject({ labelWidthMm: expect.any(Number), labelColumns: expect.any(Number) });
  });

  it('T10 — dynamic roles: "must be inside the fence" is enforced per role on the server', async () => {
    const strict = await fn(admin.saveRole)({ data: { token: tok.admin, name: `${tag} سخت`, baseRole: 'branch', geoRequired: true, canRequest: true, canConsume: true, description: '', active: true } });
    const loose = await fn(admin.saveRole)({ data: { token: tok.admin, name: `${tag} آزاد`, baseRole: 'branch', geoRequired: false, canRequest: true, canConsume: true, description: '', active: true } });
    const idOf = async (x: any, name: string) => x?.id ?? (await zite.roles.findOne({ filters: { name } }))!.id;
    await staff('strict', 'branch', { customRoleId: await idOf(strict, `${tag} سخت`) });
    await staff('loose', 'branch', { customRoleId: await idOf(loose, `${tag} آزاد`) });
    await fn(settingsFn.saveSystemSettings)({ data: { token: tok.admin, settings: { ...savedSettings, geoEnforce: true, geoRecord: true, geoOps: ['use'], geoAllowException: false } } });
    const [p1, p2] = await pkgs(2);
    await expect(consume('strict', [p1])).rejects.toThrow();
    expect((await zite.packages.findOne({ id: p1 }))!.status).toBe('active'); // a refused use leaves no trace
    await expect(consume('loose', [p2])).resolves.toMatchObject({ count: 1 });
    await fn(settingsFn.saveSystemSettings)({ data: { token: tok.admin, settings: savedSettings } });
  });

  it('T11 — usage + evidence video: disk guard refuses past the quota, cleanup frees space and clears the flag', async () => {
    const { videoBytesUsed } = await import('../../src/lib/videos.server');
    // room for exactly one 600 KB video on top of whatever is already stored
    process.env.VIDEO_QUOTA_MB = String(((await videoBytesUsed()) + 900_000) / 1048576);
    const video = `data:video/webm;base64,${Buffer.alloc(600_000, 7).toString('base64')}`;
    const [a, b] = await pkgs(2);
    const u1 = await consume('keeper', [a]);
    const u2 = await consume('keeper', [b]);
    await fn(ops.attachUsageVideo)({ data: { token: tok.keeper, loc, usageId: u1.usageId, name: 'a.webm', data: video, durationSec: 5 } });
    await expect(fn(ops.attachUsageVideo)({ data: { token: tok.keeper, loc, usageId: u2.usageId, name: 'b.webm', data: video, durationSec: 5 } })).rejects.toThrow(/فضای ذخیره/);
    expect((await zite.usages.findOne({ id: u2.usageId }))!.hasVideo).not.toBe(true); // the usage itself stayed
    // the first video ages past "keep videos": the guard makes room by itself
    const keep = savedSettings.videoKeepDays as number;
    const { getPool } = await import('../../standalone/platform/db/postgres');
    await getPool().query(`UPDATE "UsageVideos" SET "createdAt" = now() - make_interval(days => $1) WHERE "usageId" = $2`, [keep + 1, u1.usageId]);
    await fn(ops.attachUsageVideo)({ data: { token: tok.keeper, loc, usageId: u2.usageId, name: 'b.webm', data: video, durationSec: 5 } });
    expect((await zite.usages.findOne({ id: u1.usageId }))!.hasVideo).toBe(false);
    expect((await zite.usages.findOne({ id: u2.usageId }))!.hasVideo).toBe(true);
    const r = await fn(arch.runArchive)({ data: { token: tok.admin } });
    expect(r.videos).toBe(0);
    delete process.env.VIDEO_QUOTA_MB;
  });

  it('T12 — outflow and usage reports list the consumption; the system log stays admin-only', async () => {
    const out = await fn(rep.getReport)({ data: { token: tok.keeper, kind: 'outflow', locationId: loc } });
    expect(out.rows.some((r: any[]) => r[1] === 'مصرف' && r[2] === `${tag}-drug`)).toBe(true);
    const use = await fn(rep.getReport)({ data: { token: tok.keeper, kind: 'usage', locationId: loc } });
    expect(use.rows.some((r: any[]) => r.includes('دکتر آزمون') && r.includes('درمان'))).toBe(true);
    await expect(fn(rep.getReport)({ data: { token: tok.keeper, kind: 'system' } })).rejects.toThrow();
    await expect(fn(rep.getReport)({ data: { token: tok.admin, kind: 'system' } })).resolves.toBeTruthy();
  });
});
