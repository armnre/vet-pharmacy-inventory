import { zite } from 'zitejs/db';

export type PoLine = { itemId: string; qty: number; unitPrice: number };
export const PO_STATUS = ['draft', 'ordered', 'received', 'cancelled'] as const;
export type PoStatus = (typeof PO_STATUS)[number];

/** Allowed purchase-order transitions. Received and cancelled are final. */
export const PO_NEXT: Record<PoStatus, PoStatus[]> = {
  draft: ['ordered', 'cancelled'],
  ordered: ['received', 'cancelled'],
  received: [],
  cancelled: [],
};

export function parseLines(s?: string): PoLine[] {
  try {
    const v = JSON.parse(s || '[]');
    return Array.isArray(v) ? v.map(l => ({ itemId: String(l.itemId), qty: Number(l.qty) || 0, unitPrice: Number(l.unitPrice) || 0 })) : [];
  } catch {
    return [];
  }
}

/** On-hand active packages per item, across every location. */
export async function onHandByItem(): Promise<Map<string, number>> {
  const { rows } = await zite.sql({ query: `SELECT "itemId" AS id, count(*)::int AS n FROM "Packages" WHERE "status" = 'active' GROUP BY 1` });
  return new Map((rows as { id: string; n: number }[]).map(r => [r.id, Number(r.n)]));
}

/** Quantities already on order (POs in "ordered" status) per item. */
export async function onOrderByItem(): Promise<Map<string, number>> {
  const { records } = await zite.purchaseOrders.findAll({ filters: { status: 'ordered' }, limit: 2000 });
  const m = new Map<string, number>();
  for (const po of records) for (const l of parseLines(po.lines)) m.set(l.itemId, (m.get(l.itemId) ?? 0) + l.qty);
  return m;
}

type Policy = { minStock?: number; reorderPoint?: number; reorderQty?: number; maxStock?: number };

/**
 * Reorder policy (phase C): order when on-hand + on-order falls to the reorder point
 * (falls back to minStock). Quantity: up to maxStock if set, else reorderQty, else back to 2×min.
 */
export function suggestQty(p: Policy, onHand: number, onOrder: number): number {
  const point = p.reorderPoint && p.reorderPoint > 0 ? p.reorderPoint : p.minStock ?? 0;
  const pos = onHand + onOrder;
  if (point <= 0 || pos > point) return 0;
  if (p.maxStock && p.maxStock > pos) return Math.ceil(p.maxStock - pos);
  if (p.reorderQty && p.reorderQty > 0) return Math.ceil(p.reorderQty);
  return Math.max(Math.ceil(point * 2 - pos), 1);
}
