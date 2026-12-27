import { ErrorState } from '../../components/ds';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ClipboardList, Download, Search } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { getStock } from '../../lib/ops.functions';
import { listManufacturers, listSuppliers } from '../../lib/procurement.functions';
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

const sel = 'h-[52px] w-full min-w-0 rounded-2xl border border-input bg-card px-3 shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30';

function Stock() {
  const { q, can, locInfo } = useSession();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [makerId, setMakerId] = useState('');
  const [supId, setSupId] = useState('');
  const stock = useQuery({
    queryKey: ['packages', 'stock', q.loc, makerId, supId],
    queryFn: () => getStock({ data: { ...q, manufacturerId: makerId || undefined, supplierId: supId || undefined } }),
  });
  const makers = useQuery({ queryKey: ['manufacturers'], queryFn: () => listManufacturers({ data: { token: q.token } }) });
  const sups = useQuery({ queryKey: ['suppliers'], queryFn: () => listSuppliers({ data: { token: q.token } }) });
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => getSystemSettings({ data: { token: q.token } }), staleTime: 30_000 });
  const showValue = settings.data?.showStockValue ?? false;
  const count = useQuery({ queryKey: ['counts', q.loc], queryFn: () => getStockCount({ data: q }) });
  const start = useMutation({
    mutationFn: () => startStockCount({ data: q }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['counts'] }),
    onError: e => toast.error(e.message),
  });
  const list = useMemo(() => {
    const s = search.trim();
    const u = s.toUpperCase();
    return (stock.data ?? []).filter(g => !s || g.itemName.includes(s) || g.manufacturer.includes(s) || g.category.includes(s) || g.batches.some(b => b.batchNumber.includes(u) || b.supplier.includes(s)));
  }, [stock.data, search]);

  if (count.data) return <StockCount count={count.data} />;

  const exportIt = () => {
    const rows = (stock.data ?? []).flatMap(g =>
      g.batches.flatMap(b => b.packages.map(p => [p.serial, g.itemName, g.manufacturer || '—', g.category, b.batchNumber, b.supplier || '—', isoToJalali(b.expiryDate), STATUS_NAMES[p.status], showValue ? String(Math.round(g.value / Math.max(1, g.total))) : ''])),
    );
    void exportXlsx(`موجودی-${locInfo.name}`, ['سریال', 'دارو', 'شرکت سازنده', 'دسته', 'بچ', 'تامین‌کننده', 'انقضا', 'وضعیت', ...(showValue ? ['ارزش (تومان)'] : [])], rows);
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
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="جستجوی دارو، بچ، شرکت یا تامین‌کننده" className="h-[52px] rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 pr-10" />
        </div>
        <Button variant="outline" onClick={exportIt} className="h-[52px] rounded-2xl" disabled={!stock.data?.length}>
          <Download className="h-5 w-5" /> اکسل
        </Button>
      </div>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <select aria-label="فیلتر شرکت سازنده" className={sel} value={makerId} onChange={e => setMakerId(e.target.value)}>
          <option value="">همه شرکت‌های سازنده</option>
          {makers.data?.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <select aria-label="فیلتر تامین‌کننده" className={sel} value={supId} onChange={e => setSupId(e.target.value)}>
          <option value="">همه تامین‌کنندگان</option>
          {sups.data?.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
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
              <div className="text-xs text-muted-foreground">
                <span>شرکت سازنده: {g.manufacturer || 'تعیین نشده'}</span>
                {g.category && <span> · {g.category}</span>}
              </div>
              <div className="mt-2">
                {g.batches.map((b, i) => {
                  const st = b.packages.find(p => p.status === 'recalled')?.status ?? b.packages[0].status;
                  return (
                    <div key={b.batchNumber} className="border-t py-2.5 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          بچ <span dir="ltr" className="font-mono">{b.batchNumber}</span> · {fa(b.packages.length)} بسته
                          {i === 0 && g.batches.length > 1 && <Tag tone="info" className="mr-2">اول مصرف شود</Tag>}
                        </span>
                        <span className="flex items-center gap-2 text-muted-foreground">
                          {isoToJalali(b.expiryDate)} <StatusTag status={st} />
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">تامین‌کننده: {b.supplier || 'ثبت نشده'}</div>
                    </div>
                  );
                })}
              </div>
            </Card>
          ))
        ) : (
          <Empty>{search || makerId || supId ? 'نتیجه‌ای پیدا نشد' : 'موجودی‌ای در این محل نیست'}</Empty>
        )}
      </div>
    </div>
  );
}
