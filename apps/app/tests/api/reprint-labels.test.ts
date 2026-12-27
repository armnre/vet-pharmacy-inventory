/* eslint-disable @typescript-eslint/no-explicit-any */
// C1/C2 — reprint labels (copies, package-only, chosen serials, audit log) and label print settings.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o?: { data: Record<string, unknown> }) => Promise<any>;
const fn = (f: unknown) => f as Call;

describe.skipIf(!enabled)('C1/C2 — label reprint and print settings', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool } = await import('../../standalone/platform/db/postgres');
  const { sha256, randomToken } = await import('../../src/lib/crypto.server');
  const labels = await import('../../src/lib/labels.functions');
  const settingsFn = await import('../../src/lib/settings.functions');
  const tag = `rl-${Date.now() % 1e6}`;
  let loc = '';
  let loc2 = '';
  let itemId = '';
  let batchId = '';
  let keeper = '';
  let viewer = '';
  let admin = '';
  let savedSettings: any;
  const serials: string[] = [];
  let other = 0;
  const pid = (ch: string) => (`${tag}${ch}`.toUpperCase().replace(/[^A-Z2-9]/g, 'X') + 'XXXXXXXXXXXXXXXX').slice(0, 16);

  const session = async (role: string, locs: string[]) => {
    const s = await zite.staff.create({ record: { name: `${tag}-${role}-${Math.random().toString(36).slice(2, 6)}`, phone: null, role, locationIds: JSON.stringify(locs), active: true, username: null, passwordHash: null } as any });
    const t = randomToken();
    await zite.sessions.create({ record: { token: await sha256(t), staffId: s.id, expiresAt: new Date(Date.now() + 3600_000).toISOString() } as any });
    return t;
  };

  beforeAll(async () => {
    loc = (await zite.locations.create({ record: { name: `${tag}-loc`, kind: 'warehouse', parentId: null, isCentral: false, active: true } })).id;
    loc2 = (await zite.locations.create({ record: { name: `${tag}-loc2`, kind: 'warehouse', parentId: null, isCentral: false, active: true } })).id;
    keeper = await session('keeper', [loc, loc2]);
    viewer = await session('viewer', [loc]);
    admin = await session('admin', [loc]);
    itemId = (await zite.items.create({ record: { name: `${tag}-drug`, category: '', unit: '', minStock: 0, storage: '', withdrawalDays: 0, active: true } as any })).id;
    batchId = (await zite.batches.create({ record: { batchNumber: tag, itemId, expiryDate: '2031-01-01', supplier: `${tag} پخش`, recalled: false } as any })).id;
    for (let i = 1; i <= 5; i++) {
      const p = await zite.packages.create({ record: { itemId, batchId, batchNumber: tag, expiryDate: '2031-01-01', locationId: loc, status: 'active', recallFlag: false, publicId: pid(String(i)) } as any });
      serials.push(`P-${p.serialNo}`);
    }
    // one package of the same batch sits at another location and must never be included for `loc`
    other = (await zite.packages.create({ record: { itemId, batchId, batchNumber: tag, expiryDate: '2031-01-01', locationId: loc2, status: 'active', recallFlag: false, publicId: pid('9') } as any })).serialNo!;
    savedSettings = await fn(settingsFn.getSystemSettings)({ data: { token: admin } });
  });
  afterAll(async () => {
    if (savedSettings) await fn(settingsFn.saveSystemSettings)({ data: { token: admin, settings: savedSettings } });
    await closePool();
  });

  it('reprints a whole batch at the current location only, with copies and an audit log entry', async () => {
    const three = await fn(labels.getReprintLabels)({ data: { token: keeper, loc, batchId, copies: 3 } });
    expect(three).toHaveLength(1);
    expect(three[0].serials).toHaveLength(5);
    expect(three[0].serials.map((s: any) => s.serial)).toEqual(serials);
    expect(three[0].hideBatchLabel).toBe(false);
    const log = await zite.auditLog.findAll({ filters: { type: 'admin' }, limit: 2000 });
    expect(log.records.some(l => (l.summary ?? '') === `چاپ مجدد 5 برچسب (3 نسخه) در ${tag}-loc`)).toBe(true);
    const single = await fn(labels.getReprintLabels)({ data: { token: keeper, loc, batchId } });
    expect(single[0].serials.map((s: any) => s.serial)).toEqual(serials);
    const log2 = await zite.auditLog.findAll({ filters: { type: 'admin' }, limit: 2000 });
    expect(log2.records.some(l => (l.summary ?? '') === `چاپ مجدد 5 برچسب در ${tag}-loc`)).toBe(true);
  });

  it('onlyPackages hides the batch QR label; reprint codes are identical to the package labels', async () => {
    const s = await fn(labels.getReprintLabels)({ data: { token: keeper, loc, batchId, onlyPackages: true } });
    expect(s[0].hideBatchLabel).toBe(true);
    const b = await fn(labels.getReprintLabels)({ data: { token: keeper, loc, batchId } });
    expect(b[0].serials).toEqual(s[0].serials);
    expect(s[0].batchCode).toMatch(/^B-/);
  });

  it('reprints a chosen subset (range/selection) by plain serials or QR codes, sorted by row', async () => {
    const subset = [serials[2], serials[0], serials[1]];
    const sheets = await fn(labels.getReprintLabels)({ data: { token: keeper, loc, serials: subset, copies: 2, onlyPackages: true } });
    expect(sheets).toHaveLength(1);
    expect(sheets[0].serials.map((x: any) => x.serial)).toEqual([serials[0], serials[1], serials[2]]);
    expect(sheets[0].hideBatchLabel).toBe(true);
    // public QR codes (PK-…) resolve to the same packages
    const pkCode = `PK-${pid('4')}`;
    const byQr = await fn(labels.getReprintLabels)({ data: { token: keeper, loc, serials: [pkCode] } });
    expect(byQr[0].serials).toHaveLength(1);
    // packages at another location are ignored; nothing left ⇒ NOT_FOUND
    await expect(fn(labels.getReprintLabels)({ data: { token: keeper, loc, serials: [`P-${other}`] } })).rejects.toThrow(/این محل/);
    await expect(fn(labels.getReprintLabels)({ data: { token: keeper, loc } })).rejects.toThrow(/سریال یا بچ/);
    await expect(fn(labels.getReprintLabels)({ data: { token: viewer, loc, batchId } })).rejects.toThrow();
    await expect(fn(labels.getReprintLabels)({ data: { token: keeper, loc, batchId, copies: 0 } })).rejects.toThrow();
    await expect(fn(labels.getReprintLabels)({ data: { token: keeper, loc, batchId, copies: 21 } })).rejects.toThrow();
  });

  it('saves the new label settings with defaults and range validation, and logs what changed', async () => {
    expect(savedSettings).toMatchObject({ labelRows: 8, labelMarginMm: 6, labelFontPx: 10, labelQrMm: 0, labelShowItem: true, labelShowBatch: true, labelShowExpiry: true, labelShowManual: true });
    const save = (patch: Record<string, unknown>) => fn(settingsFn.saveSystemSettings)({ data: { token: admin, settings: { ...savedSettings, ...patch } } });
    const next = { labelColumns: 3, labelRows: 10, labelMarginMm: 8, labelFontPx: 12, labelQrMm: 15, labelShowItem: false, labelShowManual: false };
    await save(next);
    const got = await fn(settingsFn.getSystemSettings)({ data: { token: keeper } });
    expect(got).toMatchObject(next);
    const log = await zite.auditLog.findAll({ filters: { type: 'admin' }, limit: 2000 });
    const entry = log.records.find(l => (l.summary ?? '').includes('تنظیمات سیستم') && (l.summary ?? '').includes('A4 3×10 با حاشیه 8'));
    expect(entry).toBeTruthy();
    expect(entry!.summary).toContain('اندازهٔ قلم برچسب 12 پیکسل');
    expect(entry!.summary).toContain('اندازهٔ QR برچسب 15 میلی‌متر');
    expect(entry!.summary).toContain('فیلدهای برچسب تغییر کرد');
    await save({ ...next, labelQrMm: 0 });
    const log2 = await zite.auditLog.findAll({ filters: { type: 'admin' }, limit: 2000 });
    expect(log2.records.some(l => (l.summary ?? '').includes('اندازهٔ QR برچسب خودکار'))).toBe(true);

    await expect(save({ labelRows: 0 })).rejects.toThrow();
    await expect(save({ labelFontPx: 17 })).rejects.toThrow();
    await expect(save({ labelMarginMm: 26 })).rejects.toThrow();
    await expect(save({ labelQrMm: 81 })).rejects.toThrow();
    await expect(fn(settingsFn.saveSystemSettings)({ data: { token: keeper, settings: { ...savedSettings, ...next } } })).rejects.toThrow();
  });
});
