/* eslint-disable @typescript-eslint/no-explicit-any */
// C5 — «ثبت مصرف» with the mandatory-video setting: server-side enforcement, inline video storage, quota guard, audit log.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o?: { data: Record<string, unknown> }) => Promise<any>;
const fn = (f: unknown) => f as Call;

describe.skipIf(!enabled)('C5 — mandatory usage video setting', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool } = await import('../../standalone/platform/db/postgres');
  const { sha256, randomToken } = await import('../../src/lib/crypto.server');
  const ops = await import('../../src/lib/ops.functions');
  const settingsFn = await import('../../src/lib/settings.functions');
  const tag = `uv-${Date.now() % 1e6}`;
  let loc = '';
  let itemId = '';
  let batchId = '';
  const tok: Record<string, string> = {};
  let savedSettings: any;
  const video = (bytes: number) => `data:video/webm;base64,${Buffer.alloc(bytes, 9).toString('base64')}`;

  const session = async (key: string, role: string) => {
    const s = await zite.staff.create({ record: { name: `${tag}-${key}`, phone: null, role, locationIds: JSON.stringify([loc]), active: true, username: null, passwordHash: null } as any });
    const t = randomToken();
    await zite.sessions.create({ record: { token: await sha256(t), staffId: s.id, expiresAt: new Date(Date.now() + 3600_000).toISOString() } as any });
    tok[key] = t;
  };
  const pkg = async () =>
    (await zite.packages.create({ record: { itemId, batchId, batchNumber: tag, expiryDate: '2031-01-01', locationId: loc, status: 'active', recallFlag: false, publicId: `${tag}${Math.random().toString(36).slice(2, 10)}`.toUpperCase() } as any })).id as string;
  const consume = (id: string, videoField?: unknown) =>
    fn(ops.consumePackages)({ data: { token: tok.keeper, loc, packageIds: [id], confirmWithdrawal: true, usedFor: 'سالن ۲', consumer: 'دکتر آزمون', reason: 'درمان', ...(videoField === undefined ? {} : { video: videoField }) } });
  const saveSettings = (patch: Record<string, unknown>) => fn(settingsFn.saveSystemSettings)({ data: { token: tok.admin, settings: { ...savedSettings, ...patch } } });

  beforeAll(async () => {
    loc = (await zite.locations.create({ record: { name: `${tag}-loc`, kind: 'warehouse', parentId: null, isCentral: false, active: true } })).id;
    await session('admin', 'admin');
    await session('keeper', 'keeper');
    itemId = (await zite.items.create({ record: { name: `${tag}-drug`, category: '', unit: '', minStock: 0, storage: '', withdrawalDays: 0, active: true } as any })).id;
    batchId = (await zite.batches.create({ record: { batchNumber: tag, itemId, expiryDate: '2031-01-01', supplier: `${tag} پخش`, recalled: false } as any })).id;
    savedSettings = await fn(settingsFn.getSystemSettings)({ data: { token: tok.admin } });
  });
  afterAll(async () => {
    delete process.env.VIDEO_QUOTA_MB;
    if (savedSettings) await fn(settingsFn.saveSystemSettings)({ data: { token: tok.admin, settings: savedSettings } });
    await closePool();
  });

  it('is optional by default: consumption without a video succeeds and stores hasVideo=false', async () => {
    expect(savedSettings.videoRequired).toBe(false);
    const id = await pkg();
    const r = await consume(id);
    expect(r).toMatchObject({ count: 1, hasVideo: false });
    const u = await zite.usages.findOne({ id: r.usageId });
    expect(u!.hasVideo).toBe(false);
    expect(await zite.usageVideos.findOne({ filters: { usageId: r.usageId } })).toBeFalsy();
  });

  it('only an admin can switch it on, and the change is written to the audit log', async () => {
    await saveSettings({ videoRequired: true });
    await expect(fn(settingsFn.saveSystemSettings)({ data: { token: tok.keeper, settings: { ...savedSettings, videoRequired: true } } })).rejects.toThrow();
    await expect(fn(settingsFn.saveSystemSettings)({ data: { token: tok.keeper, settings: { ...savedSettings, videoRequired: false } } })).rejects.toThrow();
    expect((await fn(settingsFn.getSystemSettings)({ data: { token: tok.keeper } })).videoRequired).toBe(true);
    const log = await zite.auditLog.findAll({ filters: { type: 'admin' }, limit: 2000 });
    expect((log.records as any[]).some(e => String(e.summary ?? '').includes('فیلم مصرف اجباری'))).toBe(true);
  });

  it('rejects consumption without a video and leaves the package untouched', async () => {
    const before = await zite.auditLog.findAll({ filters: { type: 'use' }, limit: 2000 });
    const id = await pkg();
    await expect(consume(id)).rejects.toThrow(/بدون فیلم مجاز نیست/);
    expect((await zite.auditLog.findAll({ filters: { type: 'use' }, limit: 2000 })).records).toHaveLength((before.records as any[]).length);
    expect((await zite.packages.findOne({ id }))!.status).toBe('active');
  });

  it('rejects a bad video (wrong format / too long) before claiming the package', async () => {
    const bad = await pkg();
    await expect(consume(bad, { name: 'x.webm', data: 'data:text/plain;base64,aGVsbG8=', durationSec: 3 })).rejects.toThrow(/فرمت فیلم/);
    await expect(consume(bad, { name: 'x.webm', data: video(1000), durationSec: 120 })).rejects.toThrow(/حداکثر 30 ثانیه/);
    expect((await zite.packages.findOne({ id: bad }))!.status).toBe('active');
  });

  it('stores the video together with the consumption in one call', async () => {
    const id = await pkg();
    const v = video(2048);
    const r = await consume(id, { name: 'usage-test.webm', data: v, durationSec: 4 });
    expect(r).toMatchObject({ count: 1, hasVideo: true });
    const u = await zite.usages.findOne({ id: r.usageId });
    expect(u!.hasVideo).toBe(true);
    const row = await zite.usageVideos.findOne({ filters: { usageId: r.usageId } });
    expect(row).toMatchObject({ mimeType: 'video/webm', name: 'usage-test.webm', durationSec: 4 });
    expect(row!.size).toBe(2048);
    const { handleMediaHttp } = await import('../../src/lib/media-http.server');
    const got = await handleMediaHttp('video', String(r.usageId), new Request(`http://localhost/api/media/video/${r.usageId}`, { headers: { authorization: `Bearer ${tok.keeper}` } }));
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('video/webm');
    expect(Buffer.from(await got.arrayBuffer()).equals(Buffer.from(v.split(',')[1], 'base64'))).toBe(true);
    expect((await zite.packages.findOne({ id }))!.status).toBe('used');
    const list = await fn(ops.listUsages)({ data: { token: tok.keeper, loc } });
    expect(list.find((x: any) => x.id === r.usageId)).toMatchObject({ hasVideo: true, consumer: 'دکتر آزمون' });
  });

  it('when the video quota is full in required mode it refuses and does not record the consumption', async () => {
    const { videoBytesUsed } = await import('../../src/lib/videos.server');
    const keepQuota = process.env.VIDEO_QUOTA_MB;
    process.env.VIDEO_QUOTA_MB = String(((await videoBytesUsed()) + 100) / 1048576);
    try {
      const id = await pkg();
      await expect(consume(id, { name: 'big.webm', data: video(8_000), durationSec: 3 })).rejects.toThrow(/فضای ذخیره.*بدون فیلم مجاز نیست/);
      expect((await zite.packages.findOne({ id }))!.status).toBe('active');
    } finally {
      if (keepQuota === undefined) delete process.env.VIDEO_QUOTA_MB;
      else process.env.VIDEO_QUOTA_MB = keepQuota;
    }
  });

  it('turning the setting off again allows consumption without a video and logs the change', async () => {
    await saveSettings({ videoRequired: false });
    const id = await pkg();
    await expect(consume(id)).resolves.toMatchObject({ count: 1, hasVideo: false });
    const log = await zite.auditLog.findAll({ filters: { type: 'admin' }, limit: 2000 });
    expect((log.records as any[]).some(e => String(e.summary ?? '').includes('فیلم مصرف اختیاری'))).toBe(true);
  });
});
