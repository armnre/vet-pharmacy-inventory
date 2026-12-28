import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { toast } from 'sonner';
import { PackagePlus, Plus, ShoppingCart } from 'lucide-react';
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
  const nav = useNavigate();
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
      <div className="mb-3 flex items-start gap-2 rounded-2xl bg-muted/60 p-3 text-xs leading-5 text-muted-foreground">
        <ShoppingCart aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div>
          <b className="text-foreground">سفارش خرید</b> برای خرید از <b className="text-foreground">تأمین‌کنندهٔ بیرونی</b> است: قیمت، تاریخ تحویل و وضعیت سفارش دارد و بعد از دریافت کالا، بسته‌ها از «ورود کالا» ثبت می‌شوند.
          {' '}اگر شعبه یا مزرعه از انبار مرکزی دارو می‌خواهد، از بخش «درخواست دارو» استفاده می‌کند (انتقال داخلی، بدون قیمت).
        </div>
      </div>
      {edit ? (
        <Button className="mb-3 h-[52px] w-full rounded-2xl" onClick={() => setDraft({ supplierId: '', locationId: q.loc, note: '', expectedDate: '', lines: [] })}><Plus className="h-4 w-4" /> سفارش خرید جدید</Button>
      ) : (
        <p className="mb-3 rounded-2xl border border-dashed border-border bg-card p-3 text-xs text-muted-foreground">نقش شما فقط مشاهدهٔ سفارش‌هاست؛ ثبت و تغییر سفارش خرید با مدیر و انباردار است.</p>
      )}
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
              {po.note && <div className="mt-1 text-xs text-muted-foreground">یادداشت: {po.note}</div>}
              <ul className="mt-2 space-y-0.5 text-sm">{po.lines.map(l => <li key={l.itemId}>{l.itemName} × {fa(l.qty)} <span className="text-xs text-muted-foreground">({fa(l.unitPrice.toLocaleString('en-US'))} تومان)</span></li>)}</ul>
              {edit && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {po.status === 'draft' && <Button variant="outline" className="h-[52px] rounded-2xl" onClick={() => setDraft({ id: po.id, supplierId: po.supplierId, locationId: po.locationId, note: po.note, expectedDate: po.expectedDate, lines: po.lines.map(l => ({ itemId: l.itemId, qty: l.qty, unitPrice: l.unitPrice })) })}>ویرایش</Button>}
                  {NEXT[po.status].map(s => (
                    <Button key={s} variant={s === 'cancelled' ? 'outline' : 'default'} className="h-[52px] rounded-2xl" disabled={move.isPending} onClick={() => ask({ title: `${ACTION[s]} برای سفارش #${po.poNo}؟`, confirm: ACTION[s], onConfirm: () => move.mutateAsync({ id: po.id, status: s }) })}>{ACTION[s]}</Button>
                  ))}
                </div>
              )}
              {po.status === 'received' && (
                <div className="mt-2 space-y-2">
                  <p className="text-xs leading-5 text-muted-foreground">بعد از دریافت فیزیکی کالا، بسته‌ها را از صفحهٔ «ورود کالا» با بچ و تاریخ انقضا ثبت کنید.</p>
                  {edit && (
                    <Button variant="outline" className="h-[52px] w-full rounded-2xl" onClick={() => nav({ to: '/goods-in' })}>
                      <PackagePlus className="h-4 w-4" /> ثبت در ورود کالا
                    </Button>
                  )}
                </div>
              )}
            </Card>
          ))}
        </div>
      ) : <Empty>سفارش خریدی ثبت نشده</Empty>}
      {draft && <PoEditor draft={draft} onClose={() => setDraft(null)} />}
      {dialog}
    </div>
  );
}
