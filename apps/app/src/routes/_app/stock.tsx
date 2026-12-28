import { ErrorState } from '../../components/ds';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ClipboardList, Download, Printer, Search } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { getStock } from '../../lib/ops.functions';
import { listManufacturers, listSuppliers } from '../../lib/procurement.functions';
import { getSystemSettings } from '../../lib/settings.functions';
import { useSession } from '../../lib/session';
import { fa, isoToJalali } from '../../lib/jalali';
import { STATUS_NAMES } from '../../lib/constants';
import { exportXlsx } from '../../lib/excel';
import { Card, Empty, Serial, StatusTag, Tag } from '../../components/ui-bits';
import { ReprintDialog } from '../../components/ReprintDialog';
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
  const [picked, setPicked] = useState<string[]>([]);
  const [reprintOpen, setReprintOpen] = useState(false);
  const togglePick = (serial: string) => setPicked(l => (l.includes(serial) ? l.filter(x => x !== serial) : [...l, serial]));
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
    void exportXlsx(`انبارگردانی-${locInfo.name}`, ['سریال', 'دارو', 'شرکت سازنده', 'دسته', 'بچ', 'تامین‌کننده', 'انقضا', 'وضعیت', ...(showValue ? ['ارزش (تومان)'] : [])], rows);
  };

  return (
    <div>
      <PageHeader icon={Boxes} title="انبارگردانی" subtitle={`${locInfo.name} · به ترتیب انقضا (FEFO)`} />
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
      {can('admin', 'keeper') && picked.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-primary/40 bg-secondary/40 p-3">
          <span className="flex-1 text-sm font-semibold">{fa(picked.length)} بسته برای چاپ انتخاب شده</span>
          <Button variant="outline" className="h-[52px] rounded-2xl" onClick={() => setPicked([])}>پاک‌کردن انتخاب</Button>
          <Button className="h-[52px] rounded-2xl" onClick={() => setReprintOpen(true)}><Printer className="h-5 w-5" /> چاپ برچسب انتخاب‌شده‌ها</Button>
        </div>
      )}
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
                      {can('admin', 'keeper') && (
                        <details className="mt-1">
                          <summary className="min-h-[44px] cursor-pointer py-2 text-xs font-semibold text-primary">نمایش {fa(b.packages.length)} بسته و انتخاب برای چاپ</summary>
                          <div className="mt-1 grid gap-1 sm:grid-cols-2">
                            {b.packages.map(p => (
                              <label key={p.id} className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-border/60 px-2 py-1 text-xs">
                                <input type="checkbox" aria-label={`انتخاب بسته ${p.serial}`} checked={picked.includes(p.serial)} onChange={() => togglePick(p.serial)} className="h-5 w-5 accent-primary" />
                                <Serial>{p.serial}</Serial>
                                <StatusTag status={p.status} />
                              </label>
                            ))}
                          </div>
                        </details>
                      )}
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
      <ReprintDialog open={reprintOpen} onClose={() => setReprintOpen(false)} title={`چاپ مجدد ${fa(picked.length)} برچسب انتخاب‌شده`} serials={picked} />
    </div>
  );
}
