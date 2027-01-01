/* eslint-disable @typescript-eslint/no-explicit-any */
// D5 — media on disk: UPLOAD_DIR storage with DB fallback, authenticated /api/media streaming (GET/HEAD/Range/RBAC),
// video quota + free-disk guards with admin notifications, retention cleanup (file removed, row kept), and the
// migrate-media / maintenance / attendance-maintenance scripts.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o: { data: Record<string, unknown> }) => Promise<any>;
const fn = (f: unknown) => f as Call;
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe.skipIf(!enabled)('D5 — media on disk', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool, getPool } = await import('../../standalone/platform/db/postgres');
  const { sha256 } = await import('../../src/lib/crypto.server');
  const settingsFn = await import('../../src/lib/settings.functions');
  const att = await import('../../src/lib/attendance.functions');
  const ops = await import('../../src/lib/ops.functions');
  const { handleMediaHttp } = await import('../../src/lib/media-http.server');

  const tag = `md${Date.now().toString(36)}`;
  const tok: Record<string, string> = { admin: `${tag}-admin`, keeper: `${tag}-keeper`, keeperB: `${tag}-keeperB`, branch: `${tag}-branch` };
  const ids: Record<string, string> = {};
  let locA = '';
  let locB = '';
  let itemId = '';
  let batchId = '';
  let point: { id: string; code: string; link: string } = { id: '', code: '', link: '' };
  let tmp = '';
  let uploadRoot = '';
  let savedSettings: any;
  const savedEnv: Record<string, string | undefined> = {};
  const envKeys = ['UPLOAD_DIR', 'VIDEO_QUOTA_MB', 'MEDIA_MIN_FREE_MB'] as const;
  let testStart = '';
  const usageIds: string[] = [];
  const packageIds: string[] = [];

  const sql = (query: string, params: unknown[] = []) => getPool().query(query, params);
  const save = async (patch: Record<string, unknown>) => {
    const cur = await fn(settingsFn.getSystemSettings)({ data: { token: tok.admin } });
    return fn(settingsFn.saveSystemSettings)({ data: { token: tok.admin, settings: { ...cur, ...patch } } });
  };
  const restoreEnv = (key: (typeof envKeys)[number], value: string | undefined) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };

  const bytesOf = (len: number, seed: number) => Buffer.from(Array.from({ length: len }, (_, i) => (i * seed + 17) % 256));
  const dataUrl = (mime: string, b: Buffer) => `data:${mime};base64,${b.toString('base64')}`;
  const hashOf = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  const absOf = (root: string, rel: string) => path.join(root, ...rel.split('/'));
  const req = (method: string, mediaKind: string, id: string, token?: string, headers: Record<string, string> = {}) =>
    new Request(`http://localhost/api/media/${mediaKind}/${id}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers } });
  const msgOf = async (res: Response) => ((await res.json()) as { message: string }).message;

  const mkStaff = async (key: string, role: string, locationIds: string[]) => {
    const s = await zite.staff.create({ record: { name: `${tag}-${key}`, phone: null, role, locationIds: JSON.stringify(locationIds), active: true, username: null, passwordHash: null } as any });
    ids[key] = s.id;
    await zite.sessions.create({ record: { token: await sha256(tok[key]), staffId: s.id, expiresAt: new Date(Date.now() + 3600_000).toISOString() } as any });
  };
  const pkg = async () => {
    const id = (await zite.packages.create({ record: { itemId, batchId, batchNumber: tag, expiryDate: '2031-01-01', locationId: locA, status: 'active', recallFlag: false, publicId: `${tag}${Math.random().toString(36).slice(2, 10)}`.toUpperCase() } as any })).id as string;
    packageIds.push(id);
    return id;
  };
  const consume = async (id: string, videoField?: unknown) => {
    const r = await fn(ops.consumePackages)({ data: { token: tok.keeper, loc: locA, packageIds: [id], confirmWithdrawal: true, usedFor: 'سالن ۲', consumer: 'دکتر آزمون', reason: 'درمان', ...(videoField === undefined ? {} : { video: videoField }) } });
    usageIds.push(r.usageId);
    return r;
  };
  const scan = (extra: Record<string, unknown> = {}) =>
    fn(att.checkAttendance)({ data: { token: tok.branch, code: point.code, lat: 35.69, lng: 51.39, accuracy: 12, ...extra } });

  beforeAll(async () => {
    testStart = new Date(Date.now() - 2000).toISOString();
    for (const k of envKeys) savedEnv[k] = process.env[k];
    tmp = await mkdtemp(path.join(os.tmpdir(), 'vet-media-'));
    uploadRoot = path.join(tmp, 'uploads');
    await mkdir(uploadRoot, { recursive: true });
    locA = (await zite.locations.create({ record: { name: `${tag}-A`, kind: 'warehouse', parentId: null, isCentral: false, active: true } as any })).id;
    locB = (await zite.locations.create({ record: { name: `${tag}-B`, kind: 'branch', parentId: null, isCentral: false, active: true } as any })).id;
    await mkStaff('admin', 'admin', []);
    await mkStaff('keeper', 'keeper', [locA]);
    await mkStaff('keeperB', 'keeper', [locB]);
    await mkStaff('branch', 'branch', [locA]);
    itemId = (await zite.items.create({ record: { name: `${tag}-drug`, category: '', unit: '', minStock: 0, storage: '', withdrawalDays: 0, active: true } as any })).id;
    batchId = (await zite.batches.create({ record: { batchNumber: tag, itemId, expiryDate: '2031-01-01', supplier: `${tag} پخش`, recalled: false } as any })).id;
    savedSettings = await fn(settingsFn.getSystemSettings)({ data: { token: tok.admin } });
    await save({ attendanceEnabled: true, attendanceEnforceGeofence: false, attendanceDeviceBinding: false, attendanceProofRequired: true, attendanceMinIntervalSec: 10, attendanceAutoCloseHours: 14, attendanceRetentionDays: 365, attendanceLateSyncHours: 24, videoRequired: false, videoKeepDays: 90 });
    point = await fn(att.saveAttendancePoint)({ data: { token: tok.admin, locationId: locA, name: 'درب اصلی', mode: 'fixed' } });
    process.env.UPLOAD_DIR = uploadRoot;
    process.env.MEDIA_MIN_FREE_MB = '0';
    delete process.env.VIDEO_QUOTA_MB;
  });

  afterAll(async () => {
    try {
      if (savedSettings) await fn(settingsFn.saveSystemSettings)({ data: { token: tok.admin, settings: savedSettings } });
    } catch { /* ignore */ }
    const staffIds = Object.values(ids);
    const locs = [locA, locB].filter(Boolean);
    try {
      await sql(`DELETE FROM "UsageVideos" WHERE "usageId" = ANY($1)`, [usageIds]);
      await sql(`DELETE FROM "Usages" WHERE "locationId" = ANY($1)`, [locs]);
      await sql(`DELETE FROM "attendance_proofs" WHERE "staffId" = ANY($1)`, [staffIds]);
      await sql(`DELETE FROM "attendance_events" WHERE "staffId" = ANY($1) OR "locationId" = ANY($2)`, [staffIds, locs]);
      await sql(`DELETE FROM "attendance_sessions" WHERE "staffId" = ANY($1) OR "locationId" = ANY($2)`, [staffIds, locs]);
      await sql(`DELETE FROM "attendance_points" WHERE "locationId" = ANY($1)`, [locs]);
      await sql(`DELETE FROM "Notifications" WHERE "dedupeKey" LIKE 'media_guard:%' AND "createdAt" >= $1::timestamptz`, [testStart]);
      await sql(`DELETE FROM "AuditLog" WHERE ("locationId" = ANY($1) OR "staffId" = ANY($2)) AND "createdAt" >= $3::timestamptz`, [locs, staffIds, testStart]);
      await sql(`DELETE FROM "AuditLog" WHERE "createdAt" >= $1::timestamptz AND "summary" ILIKE '%پاک‌سازی%'`, [testStart]);
      await sql(`DELETE FROM "Packages" WHERE "id" = ANY($1)`, [packageIds]);
      if (batchId) await sql(`DELETE FROM "Batches" WHERE "id" = $1`, [batchId]);
      if (itemId) await sql(`DELETE FROM "Items" WHERE "id" = $1`, [itemId]);
      await sql(`DELETE FROM "Sessions" WHERE "staffId" = ANY($1)`, [staffIds]);
      await sql(`DELETE FROM "Staff" WHERE "id" = ANY($1)`, [staffIds]);
      await sql(`DELETE FROM "Locations" WHERE "id" = ANY($1)`, [locs]);
    } catch (e) {
      console.error('D5 test cleanup failed:', e);
    }
    for (const k of envKeys) restoreEnv(k, savedEnv[k]);
    if (tmp) await rm(tmp, { recursive: true, force: true }).catch(() => {});
    await closePool();
  });

  it('writes a consumption video to UPLOAD_DIR and streams it with GET / HEAD / Range and RBAC', async () => {
    const raw = bytesOf(300, 7);
    const r = await consume(await pkg(), { name: 'd5-usage.webm', data: dataUrl('video/webm', raw), durationSec: 3 });
    expect(r).toMatchObject({ count: 1, hasVideo: true });
    const row = await zite.usageVideos.findOne({ filters: { usageId: r.usageId } });
    expect(row).toMatchObject({ storage: 'disk', mimeType: 'video/webm', durationSec: 3, size: 300 });
    expect(row!.data ?? null).toBeNull();
    expect(String(row!.path)).toMatch(/^videos\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.webm$/);
    expect(row!.sha256).toBe(hashOf(raw));
    const abs = absOf(uploadRoot, String(row!.path));
    expect(existsSync(abs)).toBe(true);
    expect((await readFile(abs)).equals(raw)).toBe(true);

    const id = String(r.usageId);
    const full = await handleMediaHttp('video', id, req('GET', 'video', id, tok.keeper));
    expect(full.status).toBe(200);
    expect(full.headers.get('content-type')).toBe('video/webm');
    expect(full.headers.get('content-length')).toBe('300');
    expect(full.headers.get('accept-ranges')).toBe('bytes');
    expect(full.headers.get('cache-control')).toBe('private, no-store');
    expect(full.headers.get('x-content-type-options')).toBe('nosniff');
    expect(full.headers.get('content-disposition')).toBe('inline');
    expect(full.headers.get('x-media-kind')).toBe('video');
    expect(full.headers.get('x-media-duration-sec')).toBe('3');
    expect(Date.parse(String(full.headers.get('x-media-created-at')))).toBeGreaterThan(0);
    expect(Buffer.from(await full.arrayBuffer()).equals(raw)).toBe(true);

    const get = (range: string) => handleMediaHttp('video', id, req('GET', 'video', id, tok.keeper, { range }));
    const r1 = await get('bytes=10-19');
    expect(r1.status).toBe(206);
    expect(r1.headers.get('content-range')).toBe('bytes 10-19/300');
    expect(r1.headers.get('content-length')).toBe('10');
    expect(Buffer.from(await r1.arrayBuffer()).equals(raw.subarray(10, 20))).toBe(true);
    const r2 = await get('bytes=290-');
    expect(r2.status).toBe(206);
    expect(r2.headers.get('content-range')).toBe('bytes 290-299/300');
    expect(r2.headers.get('content-length')).toBe('10');
    expect(Buffer.from(await r2.arrayBuffer()).equals(raw.subarray(290))).toBe(true);
    const r3 = await get('bytes=-16');
    expect(r3.status).toBe(206);
    expect(r3.headers.get('content-range')).toBe('bytes 284-299/300');
    expect(Buffer.from(await r3.arrayBuffer()).equals(raw.subarray(284))).toBe(true);
    const r4 = await get('bytes=0-999999');
    expect(r4.status).toBe(206);
    expect(r4.headers.get('content-range')).toBe('bytes 0-299/300');
    expect((await r4.arrayBuffer()).byteLength).toBe(300);
    for (const bad of ['bytes=300-', 'bytes=9-3']) {
      const x = await get(bad);
      expect(x.status).toBe(416);
      expect(x.headers.get('content-range')).toBe('bytes */300');
    }

    const head = await handleMediaHttp('video', id, req('HEAD', 'video', id, tok.keeper));
    expect(head.status).toBe(200);
    expect(head.headers.get('content-length')).toBe('300');
    expect((await head.arrayBuffer()).byteLength).toBe(0);
    const headRange = await handleMediaHttp('video', id, req('HEAD', 'video', id, tok.keeper, { range: 'bytes=0-9' }));
    expect(headRange.status).toBe(206);
    expect(headRange.headers.get('content-range')).toBe('bytes 0-9/300');
    expect(headRange.headers.get('content-length')).toBe('10');
    expect((await headRange.arrayBuffer()).byteLength).toBe(0);

    const post = await handleMediaHttp('video', id, req('POST', 'video', id, tok.keeper));
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, HEAD');
    const anon = await handleMediaHttp('video', id, req('GET', 'video', id));
    expect(anon.status).toBe(401);
    expect(await msgOf(anon)).toMatch(/نشست شما/);
    const badTok = await handleMediaHttp('video', id, req('GET', 'video', id, `${tag}-no-such-token`));
    expect(badTok.status).toBe(401);

    const otherLoc = await handleMediaHttp('video', id, req('GET', 'video', id, tok.keeperB));
    expect(otherLoc.status).toBe(404);
    expect(await msgOf(otherLoc)).toMatch(/فیلم پیدا نشد/);
    expect((await handleMediaHttp('video', id, req('GET', 'video', id, tok.admin))).status).toBe(200);
  });

  it('stores attendance proof photo and video on disk and serves them with RBAC, metadata and retention', async () => {
    const photoRaw = bytesOf(180, 5);
    const inRes = await scan({ proof: { kind: 'photo', data: dataUrl('image/png', photoRaw) } });
    expect(inRes).toMatchObject({ type: 'in', status: 'ok', proofKind: 'photo' });
    const evIn = String(inRes.eventId);
    const p1 = (await zite.attendanceProofs.findAll({ filters: { eventId: evIn }, limit: 5 })).records[0] as any;
    expect(p1).toMatchObject({ kind: 'photo', mimeType: 'image/png', storage: 'disk' });
    expect(p1.data ?? null).toBeNull();
    expect(p1.durationSec ?? null).toBeNull();
    expect(String(p1.path)).toMatch(/^attendance\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.png$/);
    expect(p1.sha256).toBe(hashOf(photoRaw));
    const abs1 = absOf(uploadRoot, String(p1.path));
    expect(existsSync(abs1)).toBe(true);
    expect((await readFile(abs1)).equals(photoRaw)).toBe(true);

    const getP = (token: string, id = evIn, method = 'GET', headers: Record<string, string> = {}) => handleMediaHttp('proof', id, req(method, 'proof', id, token, headers));
    const ok = await getP(tok.keeper);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/png');
    expect(ok.headers.get('x-media-kind')).toBe('photo');
    expect(ok.headers.get('x-media-duration-sec')).toBeNull();
    expect(Date.parse(String(ok.headers.get('x-media-created-at')))).toBeGreaterThan(0);
    expect(Buffer.from(await ok.arrayBuffer()).equals(photoRaw)).toBe(true);
    const range = await getP(tok.keeper, evIn, 'GET', { range: 'bytes=0-4' });
    expect(range.status).toBe(206);
    expect(range.headers.get('content-range')).toBe('bytes 0-4/180');
    expect(Buffer.from(await range.arrayBuffer()).equals(photoRaw.subarray(0, 5))).toBe(true);
    const head = await getP(tok.keeper, evIn, 'HEAD');
    expect(head.status).toBe(200);
    expect(head.headers.get('content-length')).toBe('180');
    expect((await head.arrayBuffer()).byteLength).toBe(0);
    const self = await getP(tok.branch);
    expect(self.status).toBe(403);
    expect(await msgOf(self)).toMatch(/دسترسی ندارد/);
    const other = await getP(tok.keeperB);
    expect(other.status).toBe(403);
    expect(await msgOf(other)).toMatch(/به این محل دسترسی ندارید/);
    expect((await getP(tok.admin)).status).toBe(200);
    const unk = await handleMediaHttp('foo', evIn, req('GET', 'foo', evIn, tok.admin));
    expect(unk.status).toBe(404);
    expect(await msgOf(unk)).toMatch(/نوع رسانه ناشناخته است/);
    const miss = await getP(tok.admin, `${tag}-missing-event`);
    expect(miss.status).toBe(404);
    expect(await msgOf(miss)).toMatch(/رویداد حضور پیدا نشد/);

    const videoRaw = bytesOf(260, 3);
    await sql(`UPDATE "attendance_events" SET "at" = "at" - interval '5 minutes' WHERE "staffId" = $1`, [ids.branch]);
    await sql(`UPDATE "attendance_sessions" SET "checkInAt" = "checkInAt" - interval '5 minutes' WHERE "staffId" = $1`, [ids.branch]);
    const outRes = await scan({ proof: { kind: 'video', data: dataUrl('video/webm', videoRaw), durationSec: 2 } });
    expect(outRes).toMatchObject({ type: 'out', status: 'ok', proofKind: 'video' });
    const evOut = String(outRes.eventId);
    const p2 = (await zite.attendanceProofs.findAll({ filters: { eventId: evOut }, limit: 5 })).records[0] as any;
    expect(p2).toMatchObject({ kind: 'video', mimeType: 'video/webm', storage: 'disk', durationSec: 2 });
    expect(p2.data ?? null).toBeNull();
    expect(String(p2.path)).toMatch(/^attendance\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.webm$/);
    expect(p2.sha256).toBe(hashOf(videoRaw));
    const abs2 = absOf(uploadRoot, String(p2.path));
    expect((await readFile(abs2)).equals(videoRaw)).toBe(true);
    const v = await getP(tok.keeper, evOut);
    expect(v.status).toBe(200);
    expect(v.headers.get('content-type')).toBe('video/webm');
    expect(v.headers.get('x-media-kind')).toBe('video');
    expect(v.headers.get('x-media-duration-sec')).toBe('2');
    expect(Buffer.from(await v.arrayBuffer()).equals(videoRaw)).toBe(true);

    // retention: file removed, content cleared, row kept with purgedAt
    await sql(`UPDATE "attendance_proofs" SET "createdAt" = now() - interval '400 days' WHERE "eventId" = ANY($1)`, [[evIn, evOut]]);
    const m = await fn(att.runAttendanceMaintenance)({ data: { token: tok.admin } });
    expect(m.purgedProofs).toBeGreaterThanOrEqual(2);
    expect(existsSync(abs1)).toBe(false);
    expect(existsSync(abs2)).toBe(false);
    const after = (await sql(`SELECT "purgedAt", "path", "data", "kind", "size" FROM "attendance_proofs" WHERE "eventId" = ANY($1)`, [[evIn, evOut]])).rows;
    expect(after.length).toBe(2);
    for (const row of after) {
      expect(row.path).toBeNull();
      expect(row.data).toBeNull();
      expect(row.purgedAt).toBeTruthy();
      expect(row.kind).toBeTruthy();
      expect(Number(row.size)).toBeGreaterThan(0);
    }
    const gone = await getP(tok.keeper);
    expect(gone.status).toBe(404);
    expect(await msgOf(gone)).toMatch(/پیدا نشد یا پس از مدت نگهداری/);
  });

  it('refuses new media when the video quota or the free-disk floor is hit, notifies admins and leaves packages/events untouched', async () => {
    const keepQuota = process.env.VIDEO_QUOTA_MB;
    const keepFloor = process.env.MEDIA_MIN_FREE_MB;
    const day = new Date().toISOString().slice(0, 10);
    const { videoBytesUsed } = await import('../../src/lib/videos.server');
    const countEvents = async () => Number((await sql(`SELECT count(*)::int AS n FROM "attendance_events" WHERE "staffId" = $1`, [ids.branch])).rows[0].n);
    const eventsBefore = await countEvents();
    try {
      process.env.VIDEO_QUOTA_MB = String(((await videoBytesUsed()) + 100) / 1048576);
      const pOver = await pkg();
      await expect(consume(pOver, { name: 'over.webm', data: dataUrl('video/webm', bytesOf(600, 11)), durationSec: 2 })).rejects.toThrow(/فضای ذخیره/);
      expect((await zite.packages.findOne({ id: pOver }))!.status).toBe('active');
      const n1 = await zite.notifications.findOne({ filters: { dedupeKey: `media_guard:quota:${day}` } });
      expect(n1).toMatchObject({ kind: 'storage', severity: 'bad', title: 'پر شدن سهمیهٔ ذخیرهٔ ویدئو' });
      await expect(scan({ proof: { kind: 'video', data: dataUrl('video/webm', bytesOf(400, 13)), durationSec: 2 } })).rejects.toThrow(/فضای ذخیرهٔ فیلم پر است/);
      expect(await countEvents()).toBe(eventsBefore);

      restoreEnv('VIDEO_QUOTA_MB', keepQuota);
      process.env.MEDIA_MIN_FREE_MB = '999999999';
      const pDisk = await pkg();
      await expect(consume(pDisk, { name: 'disk.webm', data: dataUrl('video/webm', bytesOf(300, 17)), durationSec: 2 })).rejects.toThrow(/فضای دیسک سرور/);
      expect((await zite.packages.findOne({ id: pDisk }))!.status).toBe('active');
      const n2 = await zite.notifications.findOne({ filters: { dedupeKey: `media_guard:disk:${day}` } });
      expect(n2).toMatchObject({ kind: 'storage', severity: 'bad', title: 'کمبود فضای دیسک برای ذخیرهٔ مدرک' });
      await expect(scan({ proof: { kind: 'photo', data: dataUrl('image/jpeg', bytesOf(200, 19)) } })).rejects.toThrow(/فضای دیسک سرور/);
      expect(await countEvents()).toBe(eventsBefore);
    } finally {
      restoreEnv('VIDEO_QUOTA_MB', keepQuota);
      restoreEnv('MEDIA_MIN_FREE_MB', keepFloor);
    }
  });

  it('falls back to the database row when UPLOAD_DIR is unset or the disk write fails, and still serves the media', async () => {
    const keep = process.env.UPLOAD_DIR;
    try {
      delete process.env.UPLOAD_DIR;
      const raw1 = bytesOf(240, 23);
      const url1 = dataUrl('video/webm', raw1);
      const r1 = await consume(await pkg(), { name: 'db.webm', data: url1, durationSec: 2 });
      const row1 = await zite.usageVideos.findOne({ filters: { usageId: r1.usageId } });
      expect(row1).toMatchObject({ storage: 'db', data: url1, mimeType: 'video/webm', durationSec: 2 });
      expect(row1!.path ?? null).toBeNull();
      expect(row1!.sha256).toBe(hashOf(raw1));
      const g1 = await handleMediaHttp('video', String(r1.usageId), req('GET', 'video', String(r1.usageId), tok.keeper));
      expect(g1.status).toBe(200);
      expect(g1.headers.get('content-type')).toBe('video/webm');
      expect(Buffer.from(await g1.arrayBuffer()).equals(raw1)).toBe(true);

      // a regular file where the upload directory should be makes the disk write fail → DB row fallback
      const blocker = path.join(tmp, 'blocker');
      await writeFile(blocker, 'x');
      process.env.UPLOAD_DIR = path.join(blocker, 'uploads');
      const raw2 = bytesOf(220, 29);
      const url2 = dataUrl('video/webm', raw2);
      const r2 = await consume(await pkg(), { name: 'fallback.webm', data: url2, durationSec: 2 });
      const row2 = await zite.usageVideos.findOne({ filters: { usageId: r2.usageId } });
      expect(row2).toMatchObject({ storage: 'db', data: url2 });
      expect(row2!.path ?? null).toBeNull();
      const g2 = await handleMediaHttp('video', String(r2.usageId), req('GET', 'video', String(r2.usageId), tok.keeper));
      expect(g2.status).toBe(200);
      expect(Buffer.from(await g2.arrayBuffer()).equals(raw2)).toBe(true);
    } finally {
      process.env.UPLOAD_DIR = keep ?? uploadRoot;
    }
  });

  it('migrate-media moves legacy base64 rows to files, verifies checksums and is idempotent', async () => {
    const migRoot = path.join(tmp, 'migrate-uploads');
    await mkdir(migRoot, { recursive: true });
    const rawV = bytesOf(210, 31);
    const urlV = dataUrl('video/webm', rawV);
    const vRow = await zite.usageVideos.create({ record: { usageId: `${tag}-legacy-usage`, name: 'legacy.webm', mimeType: 'video/webm', size: 210, durationSec: 2, data: urlV, storage: null, path: null } as any });
    const rawP = bytesOf(190, 37);
    const urlP = dataUrl('image/jpeg', rawP);
    const pRow = await zite.attendanceProofs.create({ record: { eventId: `${tag}-legacy-event`, staffId: ids.branch, kind: 'photo', mimeType: 'image/jpeg', size: 190, data: urlP, storage: null, path: null } as any });

    const run = (dryRun = false) => {
      const out = execFileSync(process.execPath, [path.join(appRoot, 'scripts', 'migrate-media.mjs'), ...(dryRun ? ['--dry-run'] : [])], {
        cwd: appRoot,
        env: { ...process.env, UPLOAD_DIR: migRoot },
        encoding: 'utf8',
      });
      return JSON.parse(out.trim().split(/\r?\n/).pop()!) as any;
    };

    const dry = run(true);
    expect(dry.dryRun).toBe(true);
    expect(dry.uploadDir).toBe(migRoot);
    expect(dry.videos.migrated).toBeGreaterThanOrEqual(1);
    expect(dry.proofs.migrated).toBeGreaterThanOrEqual(1);
    expect((await zite.usageVideos.findOne({ id: vRow.id }))!.data).toBe(urlV);

    const first = run();
    expect(first.dryRun).toBe(false);
    expect(first.videos.migrated).toBeGreaterThanOrEqual(1);
    expect(first.videos.failed).toBe(0);
    expect(first.proofs.migrated).toBeGreaterThanOrEqual(1);
    expect(first.proofs.failed).toBe(0);
    expect(first.remaining).toEqual({ proofs: 0, videos: 0 });
    const vAfter = await zite.usageVideos.findOne({ id: vRow.id });
    expect(vAfter).toMatchObject({ storage: 'disk', mimeType: 'video/webm' });
    expect(vAfter!.data ?? null).toBeNull();
    expect(String(vAfter!.path)).toMatch(/^videos\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.webm$/);
    expect(vAfter!.sha256).toBe(hashOf(rawV));
    expect((await readFile(absOf(migRoot, String(vAfter!.path)))).equals(rawV)).toBe(true);
    const pAfter = await zite.attendanceProofs.findOne({ id: pRow.id });
    expect(pAfter).toMatchObject({ storage: 'disk' });
    expect(pAfter!.data ?? null).toBeNull();
    expect(String(pAfter!.path)).toMatch(/^attendance\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.jpg$/);
    expect(pAfter!.sha256).toBe(hashOf(rawP));
    expect((await readFile(absOf(migRoot, String(pAfter!.path)))).equals(rawP)).toBe(true);

    const second = run();
    expect(second.videos).toMatchObject({ migrated: 0, failed: 0 });
    expect(second.proofs).toMatchObject({ migrated: 0, failed: 0 });
    expect(second.remaining).toEqual({ proofs: 0, videos: 0 });

    await sql(`DELETE FROM "UsageVideos" WHERE "id" = $1`, [vRow.id]);
    await sql(`DELETE FROM "attendance_proofs" WHERE "id" = $1`, [pRow.id]);
  });

  it('cron scripts delete disk files: maintenance removes expired usage videos, attendance-maintenance purges old proofs', async () => {
    const usage = await zite.usages.create({ record: { summary: `${tag}-old usage`, locationId: locA, staffId: ids.keeper, staffName: `${tag}-keeper`, roleTitle: 'انباردار', consumer: 'x', reason: 'y', usedFor: 'z', packageCount: 0, packageIds: '[]', hasVideo: true, note: null } as any });
    usageIds.push(usage.id);
    const relV = `videos/2020/01/${tag}-old.webm`;
    await mkdir(path.dirname(absOf(uploadRoot, relV)), { recursive: true });
    await writeFile(absOf(uploadRoot, relV), bytesOf(50, 41));
    const oldVideo = await zite.usageVideos.create({ record: { usageId: usage.id, name: 'old.webm', mimeType: 'video/webm', size: 50, durationSec: 2, data: null, storage: 'disk', path: relV } as any });
    await sql(`UPDATE "UsageVideos" SET "createdAt" = now() - interval '400 days' WHERE "id" = $1`, [oldVideo.id]);
    const mOut = JSON.parse(execFileSync(process.execPath, [path.join(appRoot, 'scripts', 'maintenance.mjs')], { cwd: appRoot, env: { ...process.env, UPLOAD_DIR: uploadRoot }, encoding: 'utf8' }).trim().split(/\r?\n/).pop()!) as any;
    expect(mOut.videosDeleted).toBeGreaterThanOrEqual(1);
    expect(mOut.filesDeleted).toBeGreaterThanOrEqual(1);
    expect(existsSync(absOf(uploadRoot, relV))).toBe(false);
    expect(await zite.usageVideos.findOne({ id: oldVideo.id })).toBeFalsy();
    expect((await zite.usages.findOne({ id: usage.id }))!.hasVideo).toBe(false);

    const relP = `attendance/2020/01/${tag}-old.jpg`;
    await mkdir(path.dirname(absOf(uploadRoot, relP)), { recursive: true });
    await writeFile(absOf(uploadRoot, relP), bytesOf(60, 43));
    const oldProof = await zite.attendanceProofs.create({ record: { eventId: `${tag}-old-event`, staffId: ids.branch, kind: 'photo', mimeType: 'image/jpeg', size: 60, data: null, storage: 'disk', path: relP } as any });
    await sql(`UPDATE "attendance_proofs" SET "createdAt" = now() - interval '400 days' WHERE "id" = $1`, [oldProof.id]);
    const aOut = JSON.parse(execFileSync(process.execPath, [path.join(appRoot, 'scripts', 'attendance-maintenance.mjs')], { cwd: appRoot, env: { ...process.env, UPLOAD_DIR: uploadRoot }, encoding: 'utf8' }).trim().split(/\r?\n/).pop()!) as any;
    expect(aOut.purgedProofs).toBeGreaterThanOrEqual(1);
    expect(aOut.filesDeleted).toBeGreaterThanOrEqual(1);
    expect(existsSync(absOf(uploadRoot, relP))).toBe(false);
    const kept = await zite.attendanceProofs.findOne({ id: oldProof.id });
    expect(kept).toMatchObject({ kind: 'photo' });
    expect(kept!.path ?? null).toBeNull();
    expect(kept!.data ?? null).toBeNull();
    expect(kept!.purgedAt).toBeTruthy();
  });
});
