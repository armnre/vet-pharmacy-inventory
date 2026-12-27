import { z } from 'zod';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { MANAGERS, requireStaff } from './auth.server';
import { fetchAll, logEvent } from './inventory.server';
import { receiveLine, type ReceiveLine } from './receive.server';

const tok = z.object({ token: z.string() });

/** Folds Arabic/Persian letters and spacing so «شركت», «شرکت» and « شرکت » match the same record. */
const fold = (v: string) => v.trim().replace(/\s+/g, ' ').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').toLowerCase();

const catalogRow = z.object({
  name: z.string().max(160).default(''),
  manufacturer: z.string().max(120).default(''),
  supplier: z.string().max(120).default(''),
  category: z.string().max(80).default(''),
  unit: z.string().max(80).default(''),
  minStock: z.number().min(0).default(0),
  withdrawalDays: z.number().min(0).default(0),
  storage: z.string().max(200).default(''),
  controlled: z.boolean().default(false),
  coldChain: z.boolean().default(false),
});

/** B5: spreadsheet import of the drug catalog. Manufacturer (شرکت سازنده) and supplier (تامین‌کننده) are separate columns. */
export const importCatalog = publicFn({ method: 'POST', description: 'Imports or updates catalog items from a spreadsheet; manufacturers and suppliers are matched by name and created when missing' })
  .validator(tok.extend({ rows: z.array(catalogRow).min(1).max(2000) }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'import', roles: MANAGERS });
    const [itemRecs, makerRecs, supRecs] = await Promise.all([
      fetchAll(offset => zite.items.findAll({ limit: 2000, offset })),
      fetchAll(offset => zite.manufacturers.findAll({ limit: 2000, offset })),
      fetchAll(offset => zite.suppliers.findAll({ limit: 2000, offset })),
    ]);
    const itemBy = new Map(itemRecs.map(i => [fold(i.name ?? ''), i]));
    const makerBy = new Map(makerRecs.map(m => [fold(m.name ?? ''), m]));
    const supBy = new Map(supRecs.map(s => [fold(s.name ?? ''), s]));
    const errors: string[] = [];
    let created = 0;
    let updated = 0;
    let makersCreated = 0;
    let suppliersCreated = 0;
    for (let i = 0; i < data.rows.length; i++) {
      const r = data.rows[i];
      const line = i + 2; // header is row 1 in the file
      const name = r.name.trim().replace(/\s+/g, ' ');
      if (name.length < 2) {
        errors.push(`ردیف ${line}: نام دارو خالی یا کوتاه است`);
        continue;
      }
      let makerId = '';
      const mk = r.manufacturer.trim().replace(/\s+/g, ' ');
      if (mk) {
        let m = makerBy.get(fold(mk));
        if (!m) {
          m = await zite.manufacturers.create({ record: { name: mk, country: '', phone: '', notes: 'ثبت‌شده در ورود از فایل', active: true } });
          makerBy.set(fold(mk), m);
          makersCreated++;
        }
        makerId = m.id;
      }
      const cur = itemBy.get(fold(name));
      if (!cur && !makerId) {
        errors.push(`ردیف ${line}: برای داروی جدید «${name}» شرکت سازنده را بنویسید`);
        continue;
      }
      let supId = '';
      const sp = r.supplier.trim().replace(/\s+/g, ' ');
      if (sp) {
        let s = supBy.get(fold(sp));
        if (!s) {
          s = await zite.suppliers.create({ record: { name: sp, phone: '', contact: '', notes: 'ثبت‌شده در ورود از فایل', active: true } });
          supBy.set(fold(sp), s);
          suppliersCreated++;
        }
        supId = s.id;
      }
      const category = r.category.trim();
      const unit = r.unit.trim();
      const storage = r.storage.trim();
      if (cur) {
        const patch: { manufacturerId?: string; supplierId?: string; category?: string; unit?: string; storage?: string; minStock?: number; withdrawalDays?: number; controlled?: boolean; coldChain?: boolean } = {};
        if (makerId && cur.manufacturerId !== makerId) patch.manufacturerId = makerId;
        if (supId && cur.supplierId !== supId) patch.supplierId = supId;
        if (category && cur.category !== category) patch.category = category;
        if (unit && cur.unit !== unit) patch.unit = unit;
        if (storage && cur.storage !== storage) patch.storage = storage;
        if (r.minStock > 0 && cur.minStock !== r.minStock) patch.minStock = r.minStock;
        if (r.withdrawalDays > 0 && cur.withdrawalDays !== r.withdrawalDays) patch.withdrawalDays = r.withdrawalDays;
        if (r.controlled && cur.controlled !== true) patch.controlled = true;
        if (r.coldChain && cur.coldChain !== true) patch.coldChain = true;
        if (Object.keys(patch).length) {
          await zite.items.update({ id: cur.id, record: patch });
          updated++;
        }
        continue;
      }
      const made = await zite.items.create({
        record: {
          name, manufacturerId: makerId, supplierId: supId, category, unit, storage, minStock: r.minStock, withdrawalDays: r.withdrawalDays,
          controlled: r.controlled, coldChain: r.coldChain, active: true,
        },
      });
      itemBy.set(fold(name), made);
      created++;
    }
    await logEvent(staff, { type: 'admin', summary: `ورود کاتالوگ از فایل: ${created} داروی جدید، ${updated} به‌روزرسانی، ${makersCreated} شرکت سازنده جدید، ${suppliersCreated} تامین‌کننده جدید` });
    return { total: data.rows.length, created, updated, skipped: errors.length, makersCreated, suppliersCreated, errors: errors.slice(0, 100) };
  });

const bulkRow = z.object({
  itemName: z.string().max(160).default(''),
  manufacturer: z.string().max(120).default(''),
  supplier: z.string().max(120).default(''),
  category: z.string().max(80).default(''),
  unit: z.string().max(80).default(''),
  batchNumber: z.string().max(60).default(''),
  expiryDate: z.string().max(20).default(''),
  count: z.number().int().min(0).max(500).default(0),
});

/** B5: bulk goods receipt from a spreadsheet — one row per drug/batch, with separate manufacturer and supplier columns. */
export const importBulkReceipt = publicFn({ method: 'POST', description: 'Receives batches in bulk from a spreadsheet; each row becomes packages with QR serials like a normal receipt' })
  .validator(tok.extend({ loc: z.string(), rows: z.array(bulkRow).min(1).max(500) }))
  .handler(async ({ data }) => {
    const { staff, loc } = await requireStaff(data.token, { perm: 'import', roles: MANAGERS, loc: data.loc });
    const [itemRecs, makerRecs, supRecs] = await Promise.all([
      fetchAll(offset => zite.items.findAll({ limit: 2000, offset })),
      fetchAll(offset => zite.manufacturers.findAll({ limit: 2000, offset })),
      fetchAll(offset => zite.suppliers.findAll({ limit: 2000, offset })),
    ]);
    const itemBy = new Map(itemRecs.map(i => [fold(i.name ?? ''), i]));
    const makerBy = new Map(makerRecs.map(m => [fold(m.name ?? ''), m]));
    const supBy = new Map(supRecs.map(s => [fold(s.name ?? ''), s]));
    const errors: string[] = [];
    let received = 0;
    let packages = 0;
    let createdItems = 0;
    let makersCreated = 0;
    let suppliersCreated = 0;
    for (let i = 0; i < data.rows.length; i++) {
      const r = data.rows[i];
      const line = i + 2;
      const name = r.itemName.trim().replace(/\s+/g, ' ');
      if (name.length < 2) {
        errors.push(`ردیف ${line}: نام دارو را بنویسید`);
        continue;
      }
      if (!r.batchNumber.trim()) {
        errors.push(`ردیف ${line}: شماره بچ را بنویسید`);
        continue;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.expiryDate)) {
        errors.push(`ردیف ${line}: تاریخ انقضا نامعتبر است`);
        continue;
      }
      if (!Number.isInteger(r.count) || r.count < 1 || r.count > 500) {
        errors.push(`ردیف ${line}: تعداد بین ۱ تا ۵۰۰`);
        continue;
      }
      const sp = r.supplier.trim().replace(/\s+/g, ' ');
      if (!sp) {
        errors.push(`ردیف ${line}: تامین‌کننده (فروشنده) را بنویسید`);
        continue;
      }
      let sup = supBy.get(fold(sp));
      if (!sup) {
        sup = await zite.suppliers.create({ record: { name: sp, phone: '', contact: '', notes: 'ثبت‌شده در ورود دسته‌ای', active: true } });
        supBy.set(fold(sp), sup);
        suppliersCreated++;
      }
      const mk = r.manufacturer.trim().replace(/\s+/g, ' ');
      let makerId = '';
      if (mk) {
        let m = makerBy.get(fold(mk));
        if (!m) {
          m = await zite.manufacturers.create({ record: { name: mk, country: '', phone: '', notes: 'ثبت‌شده در ورود دسته‌ای', active: true } });
          makerBy.set(fold(mk), m);
          makersCreated++;
        }
        makerId = m.id;
      }
      const cur = itemBy.get(fold(name));
      if (!cur && !makerId) {
        errors.push(`ردیف ${line}: برای داروی جدید «${name}» شرکت سازنده را بنویسید`);
        continue;
      }
      if (cur && makerId && !cur.manufacturerId) await zite.items.update({ id: cur.id, record: { manufacturerId: makerId } });
      const row: ReceiveLine = cur
        ? { itemId: cur.id, batchNumber: r.batchNumber.trim(), expiryDate: r.expiryDate, supplier: sup.name ?? sp, supplierId: sup.id, count: r.count }
        : {
            newItem: { name, category: r.category.trim(), unit: r.unit.trim(), storage: '', minStock: 0, withdrawalDays: 0, manufacturerId: makerId, supplierId: sup.id },
            batchNumber: r.batchNumber.trim(), expiryDate: r.expiryDate, supplier: sup.name ?? sp, supplierId: sup.id, count: r.count,
          };
      try {
        const res = await receiveLine(staff, loc!, row, ' · ورود دسته‌ای از فایل');
        if (!cur) {
          const made = await zite.items.findOne({ id: res.itemId });
          if (made) {
            itemBy.set(fold(name), made);
            createdItems++;
          }
        }
        received += 1;
        packages += res.serials.length;
      } catch (e) {
        errors.push(`ردیف ${line}: ${e instanceof Error ? e.message : 'خطا در ثبت ردیف'}`);
      }
    }
    if (received) await logEvent(staff, { type: 'admin', summary: `ورود دسته‌ای از فایل: ${received} ردیف، ${packages} بسته در ${loc!.name}` });
    return { total: data.rows.length, received, packages, createdItems, makersCreated, suppliersCreated, errors: errors.slice(0, 100) };
  });
