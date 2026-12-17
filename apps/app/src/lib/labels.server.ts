import { zite } from 'zitejs/db';

/** Manufacturer name and batch supplier for a label. */
export async function labelMeta(itemId?: string, batchSupplier?: string) {
  const item = itemId ? await zite.items.findOne({ id: itemId }) : undefined;
  const maker = item?.manufacturerId ? await zite.manufacturers.findOne({ id: item.manufacturerId }) : undefined;
  return { manufacturer: maker?.name ?? '', supplier: batchSupplier ?? '' };
}
