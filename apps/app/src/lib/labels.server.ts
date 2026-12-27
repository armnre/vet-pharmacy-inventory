import { zite } from 'zitejs/db';

/** Manufacturer name and batch supplier for a label. */
export async function labelMeta(itemId?: string, batchSupplier?: string, batchSupplierId?: string) {
  const item = itemId ? await zite.items.findOne({ id: itemId }) : undefined;
  const maker = item?.manufacturerId ? await zite.manufacturers.findOne({ id: item.manufacturerId }) : undefined;
  let supplier = (batchSupplier ?? '').trim();
  if (!supplier && batchSupplierId) supplier = (await zite.suppliers.findOne({ id: batchSupplierId }))?.name ?? '';
  return { manufacturer: maker?.name ?? '', supplier };
}
