import { ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import type { Loc, Staff } from './auth.server';
import { labelOf, logEvent, type Pkg } from './inventory.server';
import { newPublicId, qrPayload, signCode } from './qr.server';
import { normDigits, todayIso } from './jalali';
import { labelMeta } from './labels.server';

export type NewItem = {
  name: string;
  category: string;
  unit: string;
  minStock: number;
  withdrawalDays: number;
  storage: string;
  /** The drug's manufacturer (brand) — an attribute of the item, required for a new item. */
  manufacturerId?: string;
  /** The item's default seller; only a suggestion, the batch carries the actual seller. */
  supplierId?: string;
  controlled?: boolean;
  coldChain?: boolean;
  form?: string;
  strength?: string;
};
export type ReceiveLine = { itemId?: string; newItem?: NewItem; batchNumber: string; expiryDate: string; supplier?: string; supplierId?: string; count: number };

/** Checks a line without writing anything, so a multi-line invoice fails before any package exists. */
export async function checkLine(l: ReceiveLine) {
  const batchNumber = normDigits(l.batchNumber).trim().toUpperCase();
  if (!batchNumber) throw new ZiteError('BAD_REQUEST', 'شماره بچ را وارد کنید');
  if (l.expiryDate < todayIso()) throw new ZiteError('BAD_REQUEST', `تاریخ انقضای بچ ${batchNumber} گذشته است`);
  if (l.newItem) {
    if (!l.newItem.manufacturerId) throw new ZiteError('BAD_REQUEST', `شرکت سازنده برای «${l.newItem.name}» را انتخاب کنید`);
    const maker = await zite.manufacturers.findOne({ id: l.newItem.manufacturerId });
    if (!maker) throw new ZiteError('BAD_REQUEST', 'شرکت سازنده پیدا نشد');
  }
  // Only the receipt header (or an explicit line value) names the seller of this batch; the drug's default supplier stays a suggestion.
  const supplierId = l.supplierId || '';
  let supplierName = (l.supplier ?? '').trim();
  if (supplierId) {
    const sup = await zite.suppliers.findOne({ id: supplierId });
    if (!sup) throw new ZiteError('BAD_REQUEST', 'تامین‌کننده پیدا نشد');
    supplierName = sup.name ?? supplierName;
  }
  if (l.newItem) return { batchNumber, item: null, supplierId, supplierName };
  const item = l.itemId ? await zite.items.findOne({ id: l.itemId }) : undefined;
  if (!item) throw new ZiteError('BAD_REQUEST', 'دارو را انتخاب کنید');
  if (item.active === false) throw new ZiteError('BAD_REQUEST', `«${item.name}» غیرفعال است`);
  const batch = await zite.batches.findOne({ filters: { itemId: item.id, batchNumber } });
  if (batch?.recalled) throw new ZiteError('CONFLICT', `بچ ${batchNumber} فراخوان شده و ورود آن مسدود است`);
  if (batch && batch.expiryDate !== l.expiryDate) throw new ZiteError('CONFLICT', `بچ ${batchNumber} قبلاً با تاریخ انقضای دیگری ثبت شده است`);
  return { batchNumber, item, supplierId, supplierName };
}

/** Creates the batch (if new) and its packages with QR serials at `loc`. */
export async function receiveLine(staff: Staff, loc: Loc, l: ReceiveLine, note = '') {
  const { batchNumber, item, supplierId, supplierName } = await checkLine(l);
  let itemId = item?.id;
  let itemName = item?.name ?? '';
  if (l.newItem) {
    const ni = l.newItem;
    const created = await zite.items.create({
      record: {
        name: ni.name, category: ni.category, unit: ni.unit, minStock: ni.minStock, withdrawalDays: ni.withdrawalDays, storage: ni.storage,
        manufacturerId: ni.manufacturerId ?? '', supplierId: ni.supplierId ?? '', controlled: Boolean(ni.controlled), coldChain: Boolean(ni.coldChain),
        form: ni.form ?? '', strength: ni.strength ?? '', active: true,
      },
    });
    itemId = created.id;
    itemName = created.name ?? '';
  }
  let batch = await zite.batches.findOne({ filters: { itemId, batchNumber } });
  if (!batch) {
    batch = await zite.batches.create({ record: { itemId, batchNumber, expiryDate: l.expiryDate, supplier: supplierName, supplierId, recalled: false } });
  } else if (!batch.supplierId && supplierId && (!batch.supplier || batch.supplier === supplierName)) {
    // An older batch that only had the seller's name gets linked on the next receipt from a known supplier.
    const updated = await zite.batches.update({ id: batch.id, record: { supplierId, supplier: batch.supplier || supplierName } });
    batch = { ...batch, ...(updated ?? {}) };
  }
  const created: Pkg[] = [];
  for (let i = 0; i < l.count; i += 100) {
    const n = Math.min(100, l.count - i);
    const r = await zite.packages.bulkCreate({
      records: Array.from({ length: n }, () => ({ itemId, batchId: batch!.id, batchNumber, expiryDate: l.expiryDate, locationId: loc.id, status: 'active', recallFlag: false, publicId: newPublicId() })),
    });
    created.push(...r.records);
  }
  await logEvent(staff, { type: 'in', summary: `ورود ${l.count} بسته ${itemName} (بچ ${batchNumber})${note}`, locationId: loc.id, packages: created, text: `ورود به ${loc.name}` });
  return {
    itemId: itemId!,
    batchId: batch.id,
    itemName,
    batchNumber,
    expiryDate: l.expiryDate,
    batchCode: await qrPayload(await signCode(`B-${batch.id}`)),
    ...(await labelMeta(itemId, batch.supplier, batch.supplierId)),
    serials: await Promise.all([...created].sort((a, b) => (a.serialNo ?? 0) - (b.serialNo ?? 0)).map(p => labelOf(p))),
  };
}
