import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { listPurchaseOrders, setPurchaseOrderStatus } from '../../lib/procurement.functions';
import { useSession } from '../../lib/session';
import { dateTimeFa, fa, isoToJalali } from '../../lib/jalali';
import { ListSkeleton } from '../RoleGate';
import { ErrorState } from '../ds';
import { Card, Empty, Tag } from '../ui-bits';
import { useConfirm } from '../useConfirm';
import { PoEditor, type PoDraft } from './PoEditor';

export const PO_NAMES = { draft: 'پیش‌نویس', ordered: 'سفارش داده شد', received: 'دریافت شد', cancelled: 'لغو شد' } as const;
const TONE = { draft: 'muted', ordered: 'info', received: 'ok', cancelled: 'bad' } as const;
const NEXT = { draft: ['ordered', 'cancelled'], ordered: ['received', 'cancelled'], received: [], cancelled: [] } as const;
const ACTION = { ordered: 'ثبت سفارش', received: 'دریافت شد', cancelled: 'لغو', draft: '' } as const;

export function PurchaseOrders() {
  const { q, can } = useSession();
  const qc = useQueryClient();
  const [dialog, ask] = useConfirm();
  const pos = useQuery({ queryKey: ['purchaseOrders'], queryFn: () => listPurchaseOrders({ data: { token: q.token } }) });
  const [draft, setDraft] = useState<PoDraft | null>(null);
  const move = useMutation({
    mutationFn: (v: { id: string; status: 'ordered' | 'received' | 'cancelled' }) => setPurchaseOrderStatus({ data: { token: q.token, ...v } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['purchaseOrders'] }),
    onError: e => toast.error(e.message),
  });
  const edit = can('admin', 'keeper');
  return (
    <div>
      {edit && <Button className="mb-3 h-12 w-full rounded-2xl" onClick={() => setDraft({ supplierId: '', locationId: q.loc, note: '', expectedDate: '', lines: [] })}><Plus className="h-4 w-4" /> سفارش خرید جدید</Button>}
      {pos.isError ? <ErrorState onRetry={() => pos.refetch()} /> : !pos.data ? <ListSkeleton /> : pos.data.length ? (
        <div className="grid gap-2 lg:grid-cols-2">
          {pos.data.map(po => (
            <Card key={po.id}>
              <div className="flex flex-wrap items-center gap-2">
                <b className="min-w-0 flex-1 truncate">#{fa(po.poNo)} · {po.supplierName}</b>
                <Tag tone={TONE[po.status]}>{PO_NAMES[po.status]}</Tag>
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {po.locationName} · {fa(po.lines.length)} قلم · {fa(po.total.toLocaleString('en-US'))} تومان{po.expectedDate && ` · تحویل ${isoToJalali(po.expectedDate)}`} · {dateTimeFa(po.createdAt)}
              </div>
              <ul className="mt-2 space-y-0.5 text-sm">{po.lines.map(l => <li key={l.itemId}>{l.itemName} × {fa(l.qty)}</li>)}</ul>
              {edit && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {po.status === 'draft' && <Button variant="outline" className="h-10 rounded-xl" onClick={() => setDraft({ id: po.id, supplierId: po.supplierId, locationId: po.locationId, note: po.note, expectedDate: po.expectedDate, lines: po.lines.map(l => ({ itemId: l.itemId, qty: l.qty, unitPrice: l.unitPrice })) })}>ویرایش</Button>}
                  {NEXT[po.status].map(s => (
                    <Button key={s} variant={s === 'cancelled' ? 'outline' : 'default'} className="h-10 rounded-xl" disabled={move.isPending} onClick={() => ask({ title: `${ACTION[s]} برای سفارش #${po.poNo}؟`, confirm: ACTION[s], onConfirm: () => move.mutateAsync({ id: po.id, status: s }) })}>{ACTION[s]}</Button>
                  ))}
                </div>
              )}
              {po.status === 'received' && <p className="mt-2 text-xs text-muted-foreground">بسته‌ها را از تب «ورود» با بچ و تاریخ انقضا ثبت کنید.</p>}
            </Card>
          ))}
        </div>
      ) : <Empty>سفارش خریدی ثبت نشده</Empty>}
      {draft && <PoEditor draft={draft} onClose={() => setDraft(null)} />}
      {dialog}
    </div>
  );
}
