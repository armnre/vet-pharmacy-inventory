/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o?: { data: Record<string, unknown> }) => Promise<any>;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe.skipIf(!enabled)('receive by invoice on PostgreSQL', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool } = await import('../../standalone/platform/db/postgres');
  const { sha256, randomToken } = await import('../../src/lib/crypto.server');
  const inv = await import('../../src/lib/invoices.functions');
  const fn = (f: unknown) => f as Call;
  let token = '';
  let viewer = '';
  let loc = '';
  let itemId = '';
  let supplierId = '';
  let makerId = '';

  const session = async (role: string) => {
    const s = await zite.staff.create({ record: { name: `inv-${role}`, phone: null, role, locationIds: JSON.stringify([loc]), active: true, username: null, passwordHash: null } as any });
    const t = randomToken();
    await zite.sessions.create({ record: { token: await sha256(t), staffId: s.id, expiresAt: new Date(Date.now() + 3600_000).toISOString() } as any });
    return t;
  };

  beforeAll(async () => {
    loc = (await zite.locations.create({ record: { name: 'inv-loc', kind: 'warehouse', parentId: null, isCentral: true, active: true } })).id;
    token = await session('keeper');
    viewer = await session('viewer');
    itemId = (await zite.items.create({ record: { name: 'inv-drug', category: '', unit: '', minStock: 0, storage: '', withdrawalDays: 0, active: true } as any })).id;
    supplierId = (await zite.suppliers.create({ record: { name: 'inv-supplier', active: true } })).id;
    makerId = (await zite.manufacturers.create({ record: { name: 'inv-maker', active: true } })).id;
  });
  afterAll(async () => closePool());

  const base = () => ({ token, loc, supplierId, invoiceNo: `F-${Date.now()}`, invoiceDate: '2026-12-01', discount: 1000, tax: 500, note: '', ocrUsed: false });
  const future = '2030-01-31';

  it('receives every line, stores lines, totals and the scan', async () => {
    const r = await fn(inv.receiveInvoice)({ data: { ...base(), files: [{ name: 'f.png', data: PNG }], lines: [
      { itemId, invoiceName: 'روی فاکتور', batchNumber: 'inv-b1', expiryDate: future, count: 3, unitPrice: 10000 },
      { newItem: { name: 'inv-new-drug', category: '', unit: '', storage: '', minStock: 0, withdrawalDays: 0, manufacturerId: makerId }, invoiceName: '', batchNumber: 'inv-b2', expiryDate: future, count: 2, unitPrice: 5000 },
    ] } });
    expect(r.results).toHaveLength(2);
    expect(r.results[0].serials).toHaveLength(3);
    expect(r.results[0].manufacturer).toBe('');
    expect(r.results[0].supplier).toBe('inv-supplier');
    expect(r.results[1].manufacturer).toBe('inv-maker');
    expect(r.results[1].supplier).toBe('inv-supplier');
    const made = (await zite.items.findAll({ filters: { name: 'inv-new-drug' }, limit: 10 })).records[0];
    expect(made.manufacturerId).toBe(makerId);
    const b2 = await zite.batches.findOne({ id: r.results[1].batchId });
    expect(b2!.supplierId).toBe(supplierId);
    expect(b2!.supplier).toBe('inv-supplier');
    const b1 = await zite.batches.findOne({ id: r.results[0].batchId });
    expect(b1!.supplierId).toBe(supplierId);
    const list = await fn(inv.listInvoices)({ data: { token: viewer } });
    const row = list.find((x: any) => x.id === r.invoiceId);
    expect(row.packages).toBe(5);
    expect(row.subtotal).toBe(40000);
    expect(row.total).toBe(39500);
    const files = await fn(inv.listInvoiceFiles)({ data: { token: viewer, id: r.invoiceId } });
    expect(files).toHaveLength(1);
    expect((await fn(inv.getInvoiceFile)({ data: { token: viewer, id: files[0].id } })).data).toBe(PNG);
  });

  it('rejects a duplicate invoice number and writes nothing for a bad line', async () => {
    const b = base();
    await fn(inv.receiveInvoice)({ data: { ...b, files: [], lines: [{ itemId, invoiceName: '', batchNumber: 'inv-b3', expiryDate: future, count: 1, unitPrice: 0 }] } });
    await expect(fn(inv.receiveInvoice)({ data: { ...b, files: [], lines: [{ itemId, invoiceName: '', batchNumber: 'inv-b3', expiryDate: future, count: 1, unitPrice: 0 }] } })).rejects.toThrow(/قبلاً/);
    const before = (await zite.packages.findAll({ filters: { itemId }, limit: 2000 })).records.length;
    await expect(fn(inv.receiveInvoice)({ data: { ...base(), files: [], lines: [
      { itemId, invoiceName: '', batchNumber: 'inv-b4', expiryDate: future, count: 1, unitPrice: 0 },
      { itemId, invoiceName: '', batchNumber: 'inv-b1', expiryDate: '2031-01-01', count: 1, unitPrice: 0 },
    ] } })).rejects.toThrow(/تاریخ انقضای دیگری/);
    expect((await zite.packages.findAll({ filters: { itemId }, limit: 2000 })).records.length).toBe(before);
  });

  it('refuses non-image attachments, viewers, and OCR when not configured', async () => {
    await expect(fn(inv.receiveInvoice)({ data: { ...base(), files: [{ name: 'x.html', data: 'data:text/html;base64,PGI+' }], lines: [{ itemId, invoiceName: '', batchNumber: 'inv-b5', expiryDate: future, count: 1, unitPrice: 0 }] } })).rejects.toThrow();
    await expect(fn(inv.receiveInvoice)({ data: { ...base(), token: viewer, files: [], lines: [{ itemId, invoiceName: '', batchNumber: 'inv-b6', expiryDate: future, count: 1, unitPrice: 0 }] } })).rejects.toThrow();
    delete process.env.OCR_API_KEY;
    expect((await fn(inv.getInvoiceConfig)({ data: { token } })).ocr).toBe(false);
    await expect(fn(inv.scanInvoice)({ data: { token, image: PNG } })).rejects.toThrow(/دستی/);
  });
});
