import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { MANAGERS, locName, requireStaff } from './auth.server';
import { checkLine, receiveLine } from './receive.server';
import { inTransaction } from './tx.server';
import { FILE_RE, MAX_FILE_BYTES, fileBytes, matchName, ocrConfigured, parseInvoiceLines, readInvoiceImage, type InvoiceLine } from './invoices.server';
import { normDigits } from './jalali';

const tok = z.object({ token: z.string() });
const READERS = ['admin', 'keeper', 'viewer'] as const;

export const getInvoiceConfig = publicFn({ method: 'GET', description: 'Tells the receive page whether invoice photo reading is set up' })
  .validator(tok)
  .handler(async ({ data }) => {
    await requireStaff(data.token, { perm: 'invoices', roles: MANAGERS });
    return { ocr: ocrConfigured() };
  });

export const scanInvoice = publicFn({ method: 'POST', description: 'Reads an invoice photo into header fields and line items matched to the catalog' })
  .validator(tok.extend({ image: z.string().max(12_000_000).regex(/^data:image\/(jpeg|png|webp);base64,/, { error: 'فقط عکس (JPG/PNG/WebP) قابل خواندن است' }) }))
  .handler(async ({ data }) => {
    await requireStaff(data.token, { perm: 'invoices', roles: MANAGERS });
    if (!ocrConfigured()) throw new ZiteError('BAD_REQUEST', 'خواندن خودکار فاکتور روی سرور فعال نشده است؛ اقلام را دستی وارد کنید');
    const [r, items, sups] = await Promise.all([readInvoiceImage(data.image), zite.items.findAll({ filters: { active: true }, limit: 2000 }), zite.suppliers.findAll({ limit: 1000 })]);
    return {
      ...r,
      supplierId: matchName(r.supplierName, sups.records.filter(s => s.active !== false)),
      lines: r.lines.map(l => ({ ...l, itemId: matchName(l.name, items.records) })),
    };
  });

const newItem = z.object({
  name: z.string().trim().min(2), category: z.string().max(80), unit: z.string().max(80), minStock: z.number().min(0), withdrawalDays: z.number().min(0), storage: z.string().max(200),
  manufacturerId: z.string().trim().min(1, { error: 'شرکت سازنده را انتخاب کنید' }), supplierId: z.string().optional(), controlled: z.boolean().optional(), coldChain: z.boolean().optional(),
  form: z.string().max(80).optional(), strength: z.string().max(80).optional(),
});
const line = z.object({
  itemId: z.string().optional(),
  newItem: newItem.optional(),
  invoiceName: z.string().max(160).default(''),
  batchNumber: z.string().trim().min(1, { error: 'شماره بچ لازم است' }).max(60),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'تاریخ انقضا نامعتبر است' }),
  count: z.number().int().min(1).max(500),
  unitPrice: z.number().min(0).max(1e13),
});
const file = z.object({ name: z.string().max(200), data: z.string().max(9_000_000) });

export const receiveInvoice = publicFn({ method: 'POST', description: 'Receives every line of a supplier invoice into stock and stores the invoice with its scans' })
  .validator(
    tok.extend({
      loc: z.string(),
      invoiceNo: z.string().trim().min(1, { error: 'شماره فاکتور را وارد کنید' }).max(60),
      invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'تاریخ فاکتور نامعتبر است' }),
      supplierId: z.string().min(1, { error: 'تامین‌کننده را انتخاب کنید' }),
      purchaseOrderId: z.string().optional(),
      discount: z.number().min(0).default(0),
      tax: z.number().min(0).default(0),
      note: z.string().max(1000).default(''),
      ocrUsed: z.boolean().default(false),
      files: z.array(file).max(5).default([]),
      lines: z.array(line).min(1, { error: 'حداقل یک قلم لازم است' }).max(100),
    }),
  )
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { perm: 'invoices', roles: MANAGERS, loc: data.loc });
    const invoiceNo = normDigits(data.invoiceNo).trim();
    const supplier = await zite.suppliers.findOne({ id: data.supplierId });
    if (!supplier) throw new ZiteError('BAD_REQUEST', 'تامین‌کننده پیدا نشد');
    const dup = await zite.invoices.findOne({ filters: { supplierId: supplier.id, invoiceNo } });
    if (dup) throw new ZiteError('CONFLICT', `فاکتور ${invoiceNo} این تامین‌کننده قبلاً با رسید #${dup.receiptNo} ثبت شده است`);
    if (data.lines.reduce((t, l) => t + l.count, 0) > 3000) throw new ZiteError('BAD_REQUEST', 'حداکثر ۳۰۰۰ بسته در یک فاکتور');
    for (const l of data.lines) if (!l.itemId && !l.newItem) throw new ZiteError('BAD_REQUEST', `برای «${l.invoiceName || l.batchNumber}» دارو را انتخاب کنید`);
    const files = data.files.map(f => {
      const m = FILE_RE.exec(f.data);
      if (!m) throw new ZiteError('BAD_REQUEST', `فایل «${f.name}» باید عکس یا PDF باشد`);
      const size = fileBytes(m[2]);
      if (size > MAX_FILE_BYTES) throw new ZiteError('BAD_REQUEST', `فایل «${f.name}» بزرگ‌تر از ۶ مگابایت است`);
      return { name: f.name, mimeType: m[1], size, data: f.data };
    });
    const po = data.purchaseOrderId ? await zite.purchaseOrders.findOne({ id: data.purchaseOrderId }) : undefined;
    if (data.purchaseOrderId && (!po || po.supplierId !== supplier.id)) throw new ZiteError('BAD_REQUEST', 'سفارش خرید با این تامین‌کننده نمی‌خواند');
    for (const l of data.lines) await checkLine(l); // fail before writing anything

    const note = ` · فاکتور ${invoiceNo} ${supplier.name ?? ''}`;
    // One transaction (PostgreSQL): stock, invoice and files land together. The unique index on
    // (supplier, invoice number) catches a second copy sent at the same moment.
    const { inv, results } = await inTransaction(async () => {
      const results: Awaited<ReturnType<typeof receiveLine>>[] = [];
      for (const l of data.lines) results.push(await receiveLine(staff, loc!, { ...l, supplier: supplier.name ?? '', supplierId: supplier.id }, note));
      const lines: InvoiceLine[] = results.map((r, i) => ({ itemId: r.itemId, itemName: r.itemName, invoiceName: data.lines[i].invoiceName, batchId: r.batchId, batchNumber: r.batchNumber, expiryDate: r.expiryDate, count: data.lines[i].count, unitPrice: data.lines[i].unitPrice }));
      const subtotal = lines.reduce((t, l) => t + l.count * l.unitPrice, 0);
      const inv = await zite.invoices.create({
        record: {
          invoiceNo, invoiceDate: data.invoiceDate, supplierId: supplier.id, supplierName: supplier.name ?? '', locationId: loc!.id,
          purchaseOrderId: po?.id ?? '', lines: JSON.stringify(lines), subtotal, discount: data.discount, tax: data.tax,
          total: Math.max(0, subtotal - data.discount + data.tax), note: data.note, ocrUsed: data.ocrUsed, fileCount: files.length,
          staffId: staff.id, staffName: staff.name,
        },
      });
      if (files.length) await zite.invoiceFiles.bulkCreate({ records: files.map(f => ({ ...f, invoiceId: inv.id })) });
      if (po && po.status === 'ordered') await zite.purchaseOrders.update({ id: po.id, record: { status: 'received', updatedAt: new Date().toISOString() } });
      return { inv, results };
    }).catch(e => {
      if ((e as { code?: string }).code === '23505') throw new ZiteError('CONFLICT', `فاکتور ${invoiceNo} این تامین‌کننده همین حالا ثبت شد؛ تکراری است`);
      throw e;
    });
    return { invoiceId: inv.id, receiptNo: Number(inv.receiptNo ?? 0), results };
  });

const view = (inv: Awaited<ReturnType<typeof zite.invoices.findOne>> & object, locs: { id: string; name: string }[]) => {
  const lines = parseInvoiceLines(inv.lines);
  return {
    id: inv.id,
    receiptNo: Number(inv.receiptNo ?? 0),
    invoiceNo: inv.invoiceNo ?? '',
    invoiceDate: inv.invoiceDate ?? '',
    supplierName: inv.supplierName ?? '',
    locationName: locName(locs as never, inv.locationId),
    lines,
    packages: lines.reduce((t, l) => t + l.count, 0),
    subtotal: Number(inv.subtotal ?? 0),
    discount: Number(inv.discount ?? 0),
    tax: Number(inv.tax ?? 0),
    total: Number(inv.total ?? 0),
    note: inv.note ?? '',
    ocrUsed: Boolean(inv.ocrUsed),
    fileCount: Number(inv.fileCount ?? 0),
    staffName: inv.staffName ?? '',
    createdAt: inv.createdAt ?? '',
  };
};

export const listInvoices = publicFn({ method: 'GET', description: 'Lists received supplier invoices, newest first' })
  .validator(tok)
  .handler(async ({ data }) => {
    const { locs } = await requireStaff(data.token, { perm: 'invoices', roles: [...READERS] });
    const { records } = await zite.invoices.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 1000 });
    return records.map(r => view(r, locs));
  });

export const listInvoiceFiles = publicFn({ method: 'GET', description: 'Lists the scans attached to one invoice' })
  .validator(tok.extend({ id: z.string() }))
  .handler(async ({ data }) => {
    await requireStaff(data.token, { perm: 'invoices', roles: [...READERS] });
    const { records } = await zite.invoiceFiles.findAll({ filters: { invoiceId: data.id }, fields: ['name', 'mimeType', 'size'], sort: [{ field: 'createdAt', direction: 'asc' }], limit: 20 });
    return records.map(f => ({ id: f.id, name: f.name ?? '', mimeType: f.mimeType ?? '', size: Number(f.size ?? 0) }));
  });

export const getInvoiceFile = publicFn({ method: 'GET', description: 'Returns one attached invoice scan' })
  .validator(tok.extend({ id: z.string() }))
  .handler(async ({ data }) => {
    await requireStaff(data.token, { perm: 'invoices', roles: [...READERS] });
    const f = await zite.invoiceFiles.findOne({ id: data.id });
    if (!f) throw new ZiteError('NOT_FOUND', 'فایل پیدا نشد');
    return { name: f.name ?? 'invoice', mimeType: f.mimeType ?? '', data: f.data ?? '' };
  });
