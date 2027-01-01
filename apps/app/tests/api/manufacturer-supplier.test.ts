/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o?: { data: Record<string, unknown> }) => Promise<any>;

describe.skipIf(!enabled)('manufacturer vs supplier in goods receipt (Section B)', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool, getPool } = await import('../../standalone/platform/db/postgres');
  const { sha256, randomToken } = await import('../../src/lib/crypto.server');
  const proc = await import('../../src/lib/procurement.functions');
  const ops = await import('../../src/lib/ops.functions');
  const inv = await import('../../src/lib/invoices.functions');
  const rep = await import('../../src/lib/reports.functions');
  const imp = await import('../../src/lib/import.functions');
  const lab = await import('../../src/lib/labels.functions');
  const fn = (f: unknown) => f as Call;

  let token = '';
  let viewer = '';
  let branch = '';
  let loc = '';
  let makerId = '';
  let supId = '';
  let sup2Id = '';
  let drugName = '';
  let drugId = '';
  const future = '2030-05-01';

  const session = async (role: string, locs: string[]) => {
    const s = await zite.staff.create({ record: { name: `ms-${role}`, phone: null, role, locationIds: JSON.stringify(locs), active: true, username: null, passwordHash: null } as any });
    const t = randomToken();
    await zite.sessions.create({ record: { token: await sha256(t), staffId: s.id, expiresAt: new Date(Date.now() + 3600_000).toISOString() } as any });
    return t;
  };

  beforeAll(async () => {
    loc = (await zite.locations.create({ record: { name: 'ms-loc', kind: 'warehouse', parentId: null, isCentral: true, active: true } })).id;
    token = await session('keeper', [loc]);
    viewer = await session('viewer', [loc]);
    branch = await session('branch', [loc]);
  });
  afterAll(async () => closePool());

  it('quick-add creates makers/suppliers once, folds Arabic/Persian letters, validates names and writes the audit log', async () => {
    const m1 = await fn(proc.quickAddManufacturer)({ data: { token, name: '  رویان‌دارو  ' } });
    expect(m1.existing).toBe(false);
    expect(m1.name).toBe('رویان‌دارو');
    const m2 = await fn(proc.quickAddManufacturer)({ data: { token, name: 'رویان‌دارو' } });
    expect(m2).toMatchObject({ id: m1.id, existing: true });
    const m3 = await fn(proc.quickAddManufacturer)({ data: { token, name: 'شركت البرز' } });
    const m4 = await fn(proc.quickAddManufacturer)({ data: { token, name: 'شرکت البرز' } });
    expect(m4).toMatchObject({ id: m3.id, existing: true });
    makerId = m1.id;

    const s1 = await fn(proc.quickAddSupplier)({ data: { token, name: 'پخش البرز' } });
    expect(s1.existing).toBe(false);
    const s2 = await fn(proc.quickAddSupplier)({ data: { token, name: ' پخش  البرز ' } });
    expect(s2).toMatchObject({ id: s1.id, existing: true });
    supId = s1.id;
    sup2Id = (await fn(proc.quickAddSupplier)({ data: { token, name: 'پخش دوم' } })).id;

    await expect(fn(proc.quickAddManufacturer)({ data: { token, name: 'x' } })).rejects.toThrow(/نام شرکت سازنده/);
    await expect(fn(proc.quickAddSupplier)({ data: { token, name: 'x' } })).rejects.toThrow(/نام تامین‌کننده/);
    const logs = await zite.auditLog.findAll({ limit: 2000 });
    expect(logs.records.some(l => (l.summary ?? '').includes('تعریف سریع شرکت سازنده'))).toBe(true);
    expect(logs.records.some(l => (l.summary ?? '').includes('تعریف سریع تامین‌کننده'))).toBe(true);
  });

  it('RBAC: only managers (admin/keeper) may quick-add, import, or receive goods', async () => {
    await expect(fn(proc.quickAddSupplier)({ data: { token: viewer, name: 'نمایشگر' } })).rejects.toThrow();
    await expect(fn(proc.quickAddManufacturer)({ data: { token: branch, name: 'شعبه' } })).rejects.toThrow();
    await expect(fn(imp.importCatalog)({ data: { token: viewer, rows: [{ name: 'ms-rbac-drug', manufacturer: 'x' }] } })).rejects.toThrow();
    await expect(fn(imp.importBulkReceipt)({ data: { token: branch, loc, rows: [{ itemName: 'ms-rbac-drug', manufacturer: 'x', supplier: 'y', batchNumber: 'RB-1', expiryDate: future, count: 1 }] } })).rejects.toThrow();
    await expect(fn(ops.receiveGoods)({ data: { token: branch, loc, itemId: 'x', batchNumber: 'RB-2', expiryDate: future, count: 1 } })).rejects.toThrow();
  });

  it('receiveGoods: a new item needs a known manufacturer; a new batch stores the header supplier id and text', async () => {
    drugName = `ms-لووامیزول-${Date.now()}`;
    const ni = { name: drugName, category: 'ضدانگل', unit: 'ویال', minStock: 2, withdrawalDays: 14, storage: 'یخچال', form: 'ویال', strength: '۵۰ میلی‌گرم' };

    await expect(fn(ops.receiveGoods)({ data: { token, loc, newItem: ni, batchNumber: 'MS-B0', expiryDate: future, supplierId: supId, count: 1 } })).rejects.toThrow(/شرکت سازنده برای/);
    await expect(fn(ops.receiveGoods)({ data: { token, loc, newItem: { ...ni, manufacturerId: 'no-such-maker' }, batchNumber: 'MS-B0', expiryDate: future, supplierId: supId, count: 1 } })).rejects.toThrow(/شرکت سازنده پیدا نشد/);
    await expect(fn(ops.receiveGoods)({ data: { token, loc, newItem: { ...ni, manufacturerId: makerId }, batchNumber: 'MS-B0', expiryDate: future, supplierId: 'no-such-sup', count: 1 } })).rejects.toThrow(/تامین‌کننده پیدا نشد/);
    expect((await zite.items.findAll({ filters: { name: drugName }, limit: 10 })).records).toHaveLength(0);

    // The dialog pre-fills the drug's default supplier with the invoice's supplier (a suggestion only).
    const r = await fn(ops.receiveGoods)({ data: { token, loc, newItem: { ...ni, manufacturerId: makerId, supplierId: supId }, batchNumber: 'MS-B1', expiryDate: future, supplierId: supId, count: 2 } });
    expect(r.serials).toHaveLength(2);
    expect(r.manufacturer).toBe('رویان‌دارو');
    expect(r.supplier).toBe('پخش البرز');
    drugId = r.itemId;

    const item = (await zite.items.findAll({ filters: { name: drugName }, limit: 10 })).records[0];
    expect(item.manufacturerId).toBe(makerId);
    expect(item.supplierId).toBe(supId);
    expect(item.form).toBe('ویال');
    expect(item.strength).toBe('۵۰ میلی‌گرم');
    const batch = (await zite.batches.findAll({ filters: { itemId: drugId, batchNumber: 'MS-B1' }, limit: 10 })).records[0];
    expect(batch.supplierId).toBe(supId);
    expect(batch.supplier).toBe('پخش البرز');

    const pk = (await zite.packages.findAll({ filters: { batchId: batch.id }, limit: 50 })).records;
    expect(pk).toHaveLength(2);
    const look = await fn(ops.lookupCode)({ data: { token, code: r.serials[0].manual } });
    expect(look.pkg.manufacturer).toBe('رویان‌دارو');
    expect(look.pkg.supplier).toBe('پخش البرز');

    // Reprint labels carry both the manufacturer (from the item) and the seller (from the batch).
    const sheets = await fn(lab.getReprintLabels)({ data: { token, loc, batchId: batch.id } });
    expect(sheets[0].manufacturer).toBe('رویان‌دارو');
    expect(sheets[0].supplier).toBe('پخش البرز');

    // Same drug from a second supplier: the item keeps its manufacturer, the new batch records the other seller.
    const r2 = await fn(ops.receiveGoods)({ data: { token, loc, itemId: drugId, batchNumber: 'MS-B2', expiryDate: '2030-09-09', supplierId: sup2Id, count: 1 } });
    expect(r2.manufacturer).toBe('رویان‌دارو');
    expect(r2.supplier).toBe('پخش دوم');
    const b2 = (await zite.batches.findAll({ filters: { itemId: drugId, batchNumber: 'MS-B2' }, limit: 10 })).records[0];
    expect(b2!.supplierId).toBe(sup2Id);
    expect((await zite.items.findOne({ id: drugId }))!.manufacturerId).toBe(makerId);
  });

  it('receiveGoods: the drug default supplier is saved on the item only, never used as the batch seller', async () => {
    const name = `ms-default-sup-${Date.now()}`;
    const ni = { name, category: '', unit: '', minStock: 0, withdrawalDays: 0, storage: '', manufacturerId: makerId, supplierId: sup2Id };
    const r = await fn(ops.receiveGoods)({ data: { token, loc, newItem: ni, batchNumber: 'MS-B3', expiryDate: future, count: 1 } });
    expect(r.supplier).toBe('');
    const item = (await zite.items.findOne({ id: r.itemId })) as any;
    expect(item.supplierId).toBe(sup2Id);
    const batch = await zite.batches.findOne({ id: r.batchId });
    expect(batch!.supplierId ?? '').toBe('');
    expect(batch!.supplier ?? '').toBe('');
  });

  it('receiveGoods: an older batch without supplierId gets linked on the next receipt from that supplier', async () => {
    const legacySup = (await fn(proc.quickAddSupplier)({ data: { token, name: 'ms-legacy-seller' } })).id;
    const item = await zite.items.create({ record: { name: `ms-legacy-item-${Date.now()}`, category: '', unit: '', minStock: 0, withdrawalDays: 0, storage: '', manufacturerId: makerId, active: true } as any });
    const batch = await zite.batches.create({ record: { itemId: item.id, batchNumber: 'MS-LEG-1', expiryDate: '2030-02-02', supplier: 'ms-legacy-seller', recalled: false } as any });
    await fn(ops.receiveGoods)({ data: { token, loc, itemId: item.id, batchNumber: 'MS-LEG-1', expiryDate: '2030-02-02', supplierId: legacySup, count: 1 } });
    const after = await zite.batches.findOne({ id: batch.id });
    expect(after!.supplierId).toBe(legacySup);
    expect(after!.supplier).toBe('ms-legacy-seller');
  });

  it('migration 015 backfills Batches.supplierId from exact trimmed case-insensitive supplier names without touching unknown ones', async () => {
    const sql = readFileSync(fileURLToPath(new URL('../../db/migrations/015_batch_supplier_id.sql', import.meta.url)), 'utf8');
    const update = /UPDATE "Batches" b[\s\S]*?;/.exec(sql)?.[0];
    expect(update).toBeTruthy();
    const sup = await zite.suppliers.create({ record: { name: 'MS-Backfill-Supplier', active: true } });
    const item = await zite.items.create({ record: { name: `ms-bf-item-${Date.now()}`, category: '', unit: '', minStock: 0, withdrawalDays: 0, storage: '', active: true } as any });
    const b1 = await zite.batches.create({ record: { itemId: item.id, batchNumber: 'MS-BF-1', expiryDate: '2030-03-03', supplier: '  ms-backfill-supplier ', recalled: false } as any });
    const b2 = await zite.batches.create({ record: { itemId: item.id, batchNumber: 'MS-BF-2', expiryDate: '2030-03-03', supplier: 'تامین‌کننده ناشناخته', recalled: false } as any });
    await getPool().query(update!);
    expect((await zite.batches.findOne({ id: b1.id }))!.supplierId).toBe(sup.id);
    expect((await zite.batches.findOne({ id: b2.id }))!.supplierId ?? '').toBe('');
  });

  it('receiveInvoice: new item requires a manufacturer and every batch gets the header supplier', async () => {
    const base = () => ({ token, loc, supplierId: supId, invoiceNo: `MS-INV-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, invoiceDate: '2026-12-01', discount: 0, tax: 0, note: '', ocrUsed: false, files: [] as unknown[] });
    const before = (await zite.packages.findAll({ filters: { itemId: drugId }, limit: 1000 })).records.length;
    await expect(fn(inv.receiveInvoice)({ data: { ...base(), lines: [{ newItem: { name: 'ms-no-maker', category: '', unit: '', storage: '', minStock: 0, withdrawalDays: 0, manufacturerId: '' }, invoiceName: '', batchNumber: 'MS-INV-BAD', expiryDate: future, count: 1, unitPrice: 100 }] } })).rejects.toThrow(/شرکت سازنده/);
    expect((await zite.packages.findAll({ filters: { itemId: drugId }, limit: 1000 })).records.length).toBe(before);

    const r = await fn(inv.receiveInvoice)({ data: { ...base(), lines: [
      { itemId: drugId, invoiceName: '', batchNumber: 'MS-INV-1', expiryDate: future, count: 2, unitPrice: 1000 },
      { newItem: { name: `ms-inv-new-${Date.now()}`, category: '', unit: '', storage: '', minStock: 0, withdrawalDays: 0, manufacturerId: makerId, form: 'قرص', strength: '۱۰۰' }, invoiceName: '', batchNumber: 'MS-INV-2', expiryDate: future, count: 1, unitPrice: 500 },
    ] } });
    expect(r.results).toHaveLength(2);
    expect(r.results[0].manufacturer).toBe('رویان‌دارو');
    expect(r.results[0].supplier).toBe('پخش البرز');
    expect(r.results[1].manufacturer).toBe('رویان‌دارو');
    expect(r.results[1].supplier).toBe('پخش البرز');
    const b1 = (await zite.batches.findAll({ filters: { itemId: drugId, batchNumber: 'MS-INV-1' }, limit: 10 })).records[0];
    expect(b1.supplierId).toBe(supId);
    expect(b1.supplier).toBe('پخش البرز');
    const made = (await zite.items.findOne({ id: r.results[1].itemId })) as any;
    expect(made.manufacturerId).toBe(makerId);
    expect(made.form).toBe('قرص');
    const b2 = (await zite.batches.findAll({ filters: { itemId: r.results[1].itemId, batchNumber: 'MS-INV-2' }, limit: 10 })).records[0];
    expect(b2.supplierId).toBe(supId);
  });

  it('getStock shows manufacturer and supplier and filters by each of them separately', async () => {
    const all = await fn(ops.getStock)({ data: { token, loc } });
    const g = all.find((x: any) => x.itemId === drugId);
    expect(g.manufacturerId).toBe(makerId);
    expect(g.manufacturer).toBe('رویان‌دارو');
    const sellerOfBatch = (no: string) => g.batches.find((b: any) => b.batchNumber === no)?.supplier;
    expect(sellerOfBatch('MS-B1')).toBe('پخش البرز');
    expect(sellerOfBatch('MS-B2')).toBe('پخش دوم');
    expect(sellerOfBatch('MS-INV-1')).toBe('پخش البرز');
    expect(g.batches.every((b: any) => b.packages.every((p: any) => p.manufacturer === 'رویان‌دارو'))).toBe(true);

    const byMaker = await fn(ops.getStock)({ data: { token, loc, manufacturerId: makerId } });
    expect(byMaker.map((x: any) => x.itemId)).toContain(drugId);
    expect(byMaker.every((x: any) => x.manufacturerId === makerId && x.manufacturer === 'رویان‌دارو')).toBe(true);
    const otherMaker = await fn(ops.getStock)({ data: { token, loc, manufacturerId: 'no-such-maker' } });
    expect(otherMaker).toHaveLength(0);

    const bySup = await fn(ops.getStock)({ data: { token, loc, supplierId: sup2Id } });
    expect(bySup.map((x: any) => x.itemId)).toEqual([drugId]);
    expect(bySup[0].batches.map((b: any) => b.batchNumber)).toEqual(['MS-B2']);
    expect(bySup[0].batches[0].supplier).toBe('پخش دوم');

    const both = await fn(ops.getStock)({ data: { token, loc, manufacturerId: makerId, supplierId: supId } });
    const drugBoth = both.find((x: any) => x.itemId === drugId);
    expect(drugBoth.batches.map((b: any) => b.batchNumber).sort()).toEqual(['MS-B1', 'MS-INV-1']);
    const none = await fn(ops.getStock)({ data: { token, loc, manufacturerId: 'no-such-maker', supplierId: supId } });
    expect(none).toHaveLength(0);
  });

  it('reports: purchases per supplier and stock per manufacturer, with separate manufacturer/supplier filters', async () => {
    const sp = await fn(rep.getReport)({ data: { token, kind: 'supplierPurchases', locationId: loc } });
    expect(sp.columns[0]).toBe('تامین‌کننده');
    const row1 = sp.rows.find((r: any[]) => r[0] === 'پخش البرز');
    expect(row1).toBeTruthy();
    expect(row1[1]).toBeGreaterThanOrEqual(1); // batches
    expect(row1[2]).toBeGreaterThanOrEqual(3); // packages: MS-B1 (2) + MS-INV-1 (2) + MS-LEG / others not from this supplier
    const only2 = await fn(rep.getReport)({ data: { token, kind: 'supplierPurchases', locationId: loc, supplierId: sup2Id } });
    expect(only2.rows).toHaveLength(1);
    expect(only2.rows[0][0]).toBe('پخش دوم');
    expect(only2.rows[0][2]).toBe(1);
    // Packages carry their own createdAt (migration 023): the last-receipt column is filled and the date filter works.
    expect(only2.rows[0][4]).not.toBe('—');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());
    const inRange = await fn(rep.getReport)({ data: { token, kind: 'supplierPurchases', locationId: loc, supplierId: sup2Id, from: today, to: today } });
    expect(inRange.rows).toHaveLength(1);
    const longAgo = await fn(rep.getReport)({ data: { token, kind: 'supplierPurchases', locationId: loc, supplierId: sup2Id, from: '2020-01-01', to: '2020-01-02' } });
    expect(longAgo.rows).toHaveLength(0);

    const sm = await fn(rep.getReport)({ data: { token, kind: 'stockByManufacturer', locationId: loc, manufacturerId: makerId } });
    expect(sm.columns[0]).toBe('شرکت سازنده');
    const mkRow = sm.rows.find((r: any[]) => r[0] === 'رویان‌دارو');
    expect(mkRow).toBeTruthy();
    expect(mkRow[3]).toBeGreaterThanOrEqual(5); // packages: MS-B1(2)+MS-B2(1)+MS-INV-1(2)+...
    expect(sm.rows.every((r: any[]) => r[0] === 'رویان‌دارو')).toBe(true);
    const smSup = await fn(rep.getReport)({ data: { token, kind: 'stockByManufacturer', locationId: loc, supplierId: sup2Id } });
    expect(smSup.rows).toHaveLength(1);
    expect(smSup.rows[0][0]).toBe('رویان‌دارو');
    expect(smSup.rows[0][3]).toBe(1); // only MS-B2 (1 package) came from پخش دوم

    const stock = await fn(rep.getReport)({ data: { token, kind: 'stock', locationId: loc, manufacturerId: makerId, supplierId: supId } });
    expect(stock.columns).toContain('شرکت سازنده');
    expect(stock.columns).toContain('تامین‌کننده');
    expect(stock.rows.length).toBeGreaterThanOrEqual(1);
    const iMaker = stock.columns.indexOf('شرکت سازنده');
    const iSup = stock.columns.indexOf('تامین‌کننده');
    expect(stock.rows.every((r: any[]) => r[iMaker] === 'رویان‌دارو' && r[iSup] === 'پخش البرز')).toBe(true);
    const low = await fn(rep.getReport)({ data: { token, kind: 'low', locationId: loc, manufacturerId: makerId } });
    expect(low.columns).toContain('شرکت سازنده');
  });

  it('importCatalog creates/updates items with separate manufacturer and supplier columns and reports per-row errors', async () => {
    const tag = Date.now();
    const drug = `ms-cat-${tag}`;
    const mk = `ms-cat-maker-${tag}`;
    const sp = `ms-cat-sup-${tag}`;
    const r = await fn(imp.importCatalog)({ data: { token, rows: [
      { name: drug, manufacturer: mk, supplier: sp, category: 'دسته', unit: 'ویال', minStock: 3, withdrawalDays: 7, storage: 'خنک' },
      { name: '', manufacturer: 'x' },
      { name: `ms-cat-nomaker-${tag}`, manufacturer: '', supplier: sp },
    ] } });
    expect(r).toMatchObject({ total: 3, created: 1, updated: 0, skipped: 2, makersCreated: 1, suppliersCreated: 1 });
    expect(r.errors[0]).toMatch(/ردیف 3/);
    expect(r.errors[1]).toMatch(/ردیف 4.*شرکت سازنده/);
    const item = (await zite.items.findAll({ filters: { name: drug }, limit: 10 })).records[0];
    expect(item.manufacturerId).toBeTruthy();
    expect(item.supplierId).toBeTruthy();
    expect(item.minStock).toBe(3);
    const maker = await zite.manufacturers.findOne({ id: item.manufacturerId });
    expect(maker!.name).toBe(mk);

    const r2 = await fn(imp.importCatalog)({ data: { token, rows: [
      { name: drug, manufacturer: mk.replace('ms-', 'ms-'), supplier: sp, category: 'دسته جدید', unit: '', minStock: 9, withdrawalDays: 0, storage: '' },
      { name: `ms-cat-second-${tag}`, manufacturer: mk, supplier: '' },
    ] } });
    expect(r2).toMatchObject({ total: 2, created: 1, updated: 1, skipped: 0, makersCreated: 0, suppliersCreated: 0 });
    const item2 = await zite.items.findOne({ id: item.id });
    expect(item2!.category).toBe('دسته جدید');
    expect(item2!.minStock).toBe(9);
    expect(item2!.manufacturerId).toBe(item.manufacturerId);
    expect(item2!.supplierId).toBe(item.supplierId);
  });

  it('importBulkReceipt creates packages with the supplier on the batch, auto-creates maker/supplier and flags bad rows', async () => {
    const tag = Date.now();
    const drug = `ms-bulk-drug-${tag}`;
    const mk = `ms-bulk-maker-${tag}`;
    const sp = `ms-bulk-sup-${tag}`;
    const r = await fn(imp.importBulkReceipt)({ data: { token, loc, rows: [
      { itemName: drug, manufacturer: mk, supplier: sp, category: 'دسته', unit: 'ویال', batchNumber: 'MS-BULK-1', expiryDate: future, count: 2 },
      { itemName: `ms-bulk-nomaker-${tag}`, manufacturer: '', supplier: sp, category: '', unit: '', batchNumber: 'MS-BULK-2', expiryDate: future, count: 1 },
      { itemName: drug, manufacturer: mk, supplier: '', category: '', unit: '', batchNumber: 'MS-BULK-3', expiryDate: future, count: 1 },
      { itemName: drug, manufacturer: mk, supplier: sp, category: '', unit: '', batchNumber: 'MS-BULK-4', expiryDate: 'not-a-date', count: 1 },
    ] } });
    expect(r).toMatchObject({ total: 4, received: 1, packages: 2, createdItems: 1, makersCreated: 1, suppliersCreated: 1 });
    expect(r.errors).toHaveLength(3);
    expect(r.errors[0]).toMatch(/ردیف 3.*شرکت سازنده/);
    expect(r.errors[1]).toMatch(/ردیف 4.*تامین‌کننده/);
    expect(r.errors[2]).toMatch(/ردیف 5.*تاریخ انقضا/);
    const item = (await zite.items.findAll({ filters: { name: drug }, limit: 10 })).records[0];
    const maker = await zite.manufacturers.findOne({ id: item.manufacturerId });
    expect(maker!.name).toBe(mk);
    const batch = (await zite.batches.findAll({ filters: { itemId: item.id, batchNumber: 'MS-BULK-1' }, limit: 10 })).records[0];
    expect(batch.supplier).toBe(sp);
    expect(batch.supplierId).toBeTruthy();
    expect((await zite.suppliers.findOne({ id: batch.supplierId }))!.name).toBe(sp);
    const pk = (await zite.packages.findAll({ filters: { batchId: batch.id }, limit: 50 })).records;
    expect(pk).toHaveLength(2);
    // A second file line for the same existing drug reuses the item and does not create it again.
    const r2 = await fn(imp.importBulkReceipt)({ data: { token, loc, rows: [
      { itemName: drug, manufacturer: '', supplier: sp, category: '', unit: '', batchNumber: 'MS-BULK-5', expiryDate: future, count: 1 },
    ] } });
    expect(r2).toMatchObject({ received: 1, packages: 1, createdItems: 0, makersCreated: 0, suppliersCreated: 0 });
  });
});
