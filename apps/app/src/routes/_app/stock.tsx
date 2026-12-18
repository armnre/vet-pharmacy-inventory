import { ErrorState } from '../../components/ds';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ClipboardList, Download, Search } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { getStock } from '../../lib/ops.functions';
import { getSystemSettings } from '../../lib/settings.functions';
import { useSession } from '../../lib/session';
import { fa, isoToJalali } from '../../lib/jalali';
import { STATUS_NAMES } from '../../lib/constants';
import { exportXlsx } from '../../lib/excel';
import { Card, Empty, StatusTag, Tag } from '../../components/ui-bits';
import { ListSkeleton } from '../../components/RoleGate';
import { StockCount } from '../../components/StockCount';
import { getStockCount, startStockCount } from '../../lib/counts.functions';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '../../components/BackHeader';
import { Boxes } from 'lucide-react';
import { toast } from 'sonner';

export const Route = createFileRoute('/_app/stock')({
  component: Stock,
});

function Stock() {
  const { q, can, locInfo } = useSession();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const stock = useQuery({ queryKey: ['packages', 'stock', q.loc], queryFn: () => getStock({ data: q }) });
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => getSystemSettings({ data: { token: q.token } }), staleTime: 30_000 });
  const showValue = settings.data?.showStockValue ?? false;
  const count = useQuery({ queryKey: ['counts', q.loc], queryFn: () => getStockCount({ data: q }) });
  const start = useMutation({
    mutationFn: () => startStockCount({ data: q }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['counts'] }),
    onError: e => toast.error(e.message),
  });
  const list = useMemo(() => (stock.data ?? []).filter(g => g.itemName.includes(search.trim()) || g.batches.some(b => b.batchNumber.includes(search.trim().toUpperCase()))), [stock.data, search]);

  if (count.data) return <StockCount count={count.data} />;

  const exportIt = () => {
    const rows = (stock.data ?? []).flatMap(g =>
      g.batches.flatMap(b => b.packages.map(p => [p.serial, g.itemName, g.category, b.batchNumber, isoToJalali(b.expiryDate), STATUS_NAMES[p.status], showValue ? String(Math.round(g.value / Math.max(1, g.total))) : ''])),
    );
    void exportXlsx(`موجودی-${locInfo.name}`, ['سریال', 'دارو', 'دسته', 'بچ', 'انقضا', 'وضعیت', ...(showValue ? ['ارزش (تومان)'] : [])], rows);
  };

  return (
    <div>
      <PageHeader icon={Boxes} title="موجودی" subtitle={`${locInfo.name} · به ترتیب انقضا (FEFO)`} />
      {can('admin', 'keeper', 'branch') && (
        <Button onClick={() => start.mutate()} disabled={start.isPending || count.isLoading} className="mb-3 h-[52px] w-full rounded-2xl text-base">
          <ClipboardList className="h-5 w-5" /> شروع انبارگردانی در {locInfo.name}
        </Button>
      )}
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="جستجوی دارو یا بچ" className="h-[52px] rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 pr-10" />
        </div>
        <Button variant="outline" onClick={exportIt} className="h-[52px] rounded-2xl" disabled={!stock.data?.length}>
          <Download className="h-5 w-5" /> اکسل
        </Button>
      </div>
      <div className="mt-3 space-y-3">
        {stock.isError ? (
          <ErrorState onRetry={() => stock.refetch()} />
        ) : !stock.data ? (
          <ListSkeleton />
        ) : list.length ? (
          list.map(g => (
            <Card key={g.itemId}>
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <b className="min-w-0 flex-1">{g.itemName}</b>
                {showValue && g.value > 0 && <Tag tone="info">ارزش {fa(g.value.toLocaleString('en-US'))} تومان</Tag>}
                <Tag tone={g.minStock && g.usable < g.minStock ? 'warn' : 'ok'}>{fa(g.usable)} قابل مصرف</Tag>
              </div>
              {g.category && <div className="text-xs text-muted-foreground">{g.category}</div>}
              <div className="mt-2">
                {g.batches.map((b, i) => {
                  const st = b.packages.find(p => p.status === 'recalled')?.status ?? b.packages[0].status;
                  return (
                    <div key={b.batchNumber} className="flex flex-wrap items-center justify-between gap-2 border-t py-2.5 text-sm">
                      <span>
                        بچ <span dir="ltr" className="font-mono">{b.batchNumber}</span> · {fa(b.packages.length)} بسته
                        {i === 0 && g.batches.length > 1 && <Tag tone="info" className="mr-2">اول مصرف شود</Tag>}
                      </span>
                      <span className="flex items-center gap-2 text-muted-foreground">
                        {isoToJalali(b.expiryDate)} <StatusTag status={st} />
                      </span>
                    </div>
                  );
                })}
              </div>
            </Card>
          ))
        ) : (
          <Empty>{search ? 'نتیجه‌ای پیدا نشد' : 'موجودی‌ای در این محل نیست'}</Empty>
        )}
      </div>
    </div>
  );
}
