import { ErrorState } from '../ds';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Checkbox } from '../Checkbox';
import { Button } from '@project/components/ui/button';
import { createDraftsFromSuggestions, getReorderSuggestions } from '../../lib/procurement.functions';
import { useSession } from '../../lib/session';
import { fa } from '../../lib/jalali';
import { ListSkeleton } from '../RoleGate';
import { Card, Empty, Tag } from '../ui-bits';

export function ReorderSuggestions({ onDone }: { onDone: () => void }) {
  const { q, can } = useSession();
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ['purchaseOrders', 'suggestions'], queryFn: () => getReorderSuggestions({ data: { token: q.token } }) });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (s.data) setPicked(new Set(s.data.filter(x => x.supplierId).map(x => x.itemId)));
  }, [s.data]);
  const make = useMutation({
    mutationFn: () => createDraftsFromSuggestions({ data: { token: q.token, locationId: q.loc, picks: (s.data ?? []).filter(x => picked.has(x.itemId)).map(x => ({ itemId: x.itemId, qty: x.qty, supplierId: x.supplierId })) } }),
    onSuccess: r => {
      toast.success(`${fa(r.count)} پیش‌نویس سفارش ساخته شد`);
      onDone();
      return qc.invalidateQueries({ queryKey: ['purchaseOrders'] });
    },
    onError: e => toast.error(e.message),
  });
  if (s.isError) return <ErrorState onRetry={() => s.refetch()} />;
  if (!s.data) return <ListSkeleton />;
  if (!s.data.length) return <Empty>همهٔ داروها بالاتر از نقطهٔ سفارش هستند</Empty>;
  const toggle = (id: string) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <div>
      <p className="mb-2 text-xs text-muted-foreground">نقطهٔ سفارش = موجودی + در راه ≤ نقطهٔ سفارش (یا حداقل موجودی). مقدار تا «حداکثر موجودی» یا «مقدار سفارش» داروست. سفارش به محل جاری تحویل می‌شود.</p>
      <div className="grid gap-2 lg:grid-cols-2">
        {s.data.map(x => (
          <Card key={x.itemId} onClick={x.supplierId && can('admin', 'keeper') ? () => toggle(x.itemId) : undefined}>
            <div className="flex items-center gap-3">
              {can('admin', 'keeper') && <Checkbox checked={picked.has(x.itemId)} disabled={!x.supplierId} label={x.name} />}
              <div className="min-w-0 flex-1">
                <b className="block truncate">{x.name}</b>
                <span className="text-xs text-muted-foreground">موجود {fa(x.onHand)} · در راه {fa(x.onOrder)} · نقطهٔ سفارش {fa(x.reorderPoint)}</span>
              </div>
              <Tag tone="warn">{fa(x.qty)} بسته</Tag>
            </div>
            {!x.supplierId && <p className="mt-1 text-xs text-destructive">تامین‌کنندهٔ پیش‌فرض در کاتالوگ تعریف نشده</p>}
          </Card>
        ))}
      </div>
      {can('admin', 'keeper') && <Button className="mt-3 h-[52px] w-full rounded-2xl" disabled={!picked.size || make.isPending} onClick={() => make.mutate()}>ساخت پیش‌نویس سفارش ({fa(picked.size)} قلم)</Button>}
    </div>
  );
}
