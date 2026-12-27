import { ErrorState } from '../../../components/ds';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { z } from 'zod';
import { ArrowUpDown, Download } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { getReport } from '../../../lib/reports.functions';
import { getCatalog } from '../../../lib/ops.functions';
import { listManufacturers, listSuppliers } from '../../../lib/procurement.functions';
import { useSession } from '../../../lib/session';
import { fa, jalaliToIso, jalaliToday } from '../../../lib/jalali';
import { exportXlsx } from '../../../lib/excel';
import { BackHeader } from '../../../components/BackHeader';
import { RoleGate, ListSkeleton } from '../../../components/RoleGate';
import { Empty } from '../../../components/ui-bits';
import { JalaliPicker } from '../../../components/JalaliPicker';
import { UsageVideos } from '../../../components/UsageVideos';

const KINDS = {
  stock: 'موجودی فعلی',
  movements: 'گردش کالا',
  outflow: 'خروج کالا (مصرف، ارسال، معدوم)',
  usage: 'ثبت‌های مصرف (مصرف‌کننده، علت، فیلم)',
  requests: 'درخواست‌های دارو',
  receives: 'دریافت جعبه و مغایرت‌ها',
  expiry: 'نزدیک انقضا و منقضی',
  low: 'کمبود موجودی',
  shipments: 'جعبه‌ها و مغایرت‌ها',
  recalls: 'فراخوان‌ها',
  counts: 'نتایج انبارگردانی',
  purchases: 'سفارش‌های خرید',
  supplierPurchases: 'خرید از هر تامین‌کننده',
  stockByManufacturer: 'موجودی بر اساس شرکت',
  cold: 'زنجیرهٔ سرد',
  system: 'لاگ سیستم (ورود کاربران و تغییرات مدیریتی)',
} as const;
type Kind = keyof typeof KINDS;
const DATED: Kind[] = ['movements', 'outflow', 'usage', 'requests', 'receives', 'shipments', 'recalls', 'counts', 'purchases', 'supplierPurchases', 'cold', 'system'];

export const Route = createFileRoute('/_app/more/reports')({
  validateSearch: z.object({ kind: z.enum(['stock', 'movements', 'expiry', 'low', 'shipments', 'recalls', 'counts', 'purchases', 'supplierPurchases', 'stockByManufacturer', 'cold', 'system', 'outflow', 'usage', 'requests', 'receives']).optional() }),
  component: () => (
    <RoleGate roles={['admin', 'keeper', 'viewer']}>
      <Reports />
    </RoleGate>
  ),
});

const sel = 'h-[52px] w-full min-w-0 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 border-input bg-card px-3';

function Reports() {
  const { q, me } = useSession();
  const { kind = 'stock' } = Route.useSearch();
  const nav = useNavigate({ from: '/more/reports' });
  const t = jalaliToday();
  const [from, setFrom] = useState<[number, number, number]>([t[0], t[1], 1]);
  const [to, setTo] = useState<[number, number, number]>(t);
  const [useDates, setUseDates] = useState(false);
  const [locationId, setLoc] = useState('');
  const [itemId, setItem] = useState('');
  const [category, setCat] = useState('');
  const [makerId, setMaker] = useState('');
  const [supId, setSup] = useState('');
  const [consumer, setConsumer] = useState('');
  const [reason, setReason] = useState('');
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null);
  const catalog = useQuery({ queryKey: ['items', 'catalog'], queryFn: () => getCatalog({ data: { token: q.token } }) });
  const makers = useQuery({ queryKey: ['manufacturers'], queryFn: () => listManufacturers({ data: { token: q.token } }) });
  const sups = useQuery({ queryKey: ['suppliers'], queryFn: () => listSuppliers({ data: { token: q.token } }) });
  const dated = DATED.includes(kind) && useDates;
  const filters = { token: q.token, kind, locationId: locationId || undefined, itemId: itemId || undefined, category: category || undefined, manufacturerId: makerId || undefined, supplierId: supId || undefined, consumer: kind === 'usage' ? consumer.trim() || undefined : undefined, reason: kind === 'usage' ? reason.trim() || undefined : undefined, from: dated ? jalaliToIso(...from) ?? undefined : undefined, to: dated ? jalaliToIso(...to) ?? undefined : undefined };
  const rep = useQuery({ queryKey: ['reports', filters], queryFn: () => getReport({ data: filters }) });
  const cats = [...new Set((catalog.data ?? []).map(i => i.category).filter(Boolean))];
  const years = Array.from({ length: 5 }, (_, k) => t[0] - 3 + k);

  const rows = useMemo(() => {
    const r = [...(rep.data?.rows ?? [])];
    if (sort) r.sort((a, b) => (typeof a[sort.col] === 'number' ? Number(a[sort.col]) - Number(b[sort.col]) : String(a[sort.col]).localeCompare(String(b[sort.col]), 'fa')) * sort.dir);
    return r;
  }, [rep.data, sort]);

  return (
    <div>
      <BackHeader
        title="گزارش‌ها" subtitle="خروجی اکسل با فیلتر تاریخ شمسی"
        action={
          <Button variant="outline" className="h-11 rounded-xl" disabled={!rows.length} onClick={() => void exportXlsx(KINDS[kind], rep.data!.columns, rows)}>
            <Download className="h-4 w-4" /> اکسل
          </Button>
        }
      />
      <div className="no-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
        {(Object.keys(KINDS) as Kind[]).filter(k => k !== 'system' || me.role === 'admin').map(k => (
          <button key={k} onClick={() => { setSort(null); nav({ search: { kind: k } }); }} className={`min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold ${k === kind ? 'border-primary bg-primary text-primary-foreground' : 'bg-card'}`}>
            {KINDS[k]}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <select className={sel} value={locationId} onChange={e => setLoc(e.target.value)} aria-label="محل">
          <option value="">همه محل‌ها</option>
          {me.allowed.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <select className={sel} value={itemId} onChange={e => setItem(e.target.value)} aria-label="دارو">
          <option value="">همه داروها</option>
          {catalog.data?.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
        <select className={sel} value={category} onChange={e => setCat(e.target.value)} aria-label="دسته">
          <option value="">همه دسته‌ها</option>
          {cats.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className={sel} value={makerId} onChange={e => setMaker(e.target.value)} aria-label="شرکت سازنده">
          <option value="">همه شرکت‌های سازنده</option>
          {makers.data?.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <select className={sel} value={supId} onChange={e => setSup(e.target.value)} aria-label="تامین‌کننده">
          <option value="">همه تامین‌کنندگان</option>
          {sups.data?.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      {kind === 'usage' && (
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input className={sel} value={consumer} onChange={e => setConsumer(e.target.value)} placeholder="فیلتر مصرف‌کننده (بخشی از نام)" aria-label="مصرف‌کننده" />
          <input className={sel} value={reason} onChange={e => setReason(e.target.value)} placeholder="فیلتر علت (مثلاً درمان)" aria-label="علت" />
        </div>
      )}
      {DATED.includes(kind) && (
        <div className="mt-2 space-y-2 rounded-2xl bg-muted/60 p-3">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="h-5 w-5 accent-[hsl(var(--primary))]" checked={useDates} onChange={e => setUseDates(e.target.checked)} /> فیلتر بازه تاریخ شمسی
          </label>
          {useDates && (
            <>
              <div className="text-xs text-muted-foreground">از</div>
              <JalaliPicker value={from} onChange={setFrom} years={years} />
              <div className="text-xs text-muted-foreground">تا</div>
              <JalaliPicker value={to} onChange={setTo} years={years} />
            </>
          )}
        </div>
      )}
      {kind === 'usage' && <UsageVideos locationId={locationId || undefined} />}
      <div className="mt-4">
        {rep.isError ? (
          <ErrorState onRetry={() => rep.refetch()} />
        ) : !rep.data ? (
          <ListSkeleton />
        ) : !rows.length ? (
          <Empty>داده‌ای برای این گزارش نیست</Empty>
        ) : (
          <>
            <div className="mb-2 text-sm text-muted-foreground">{fa(rows.length)} ردیف</div>
            <div className="overflow-x-auto rounded-2xl border border-border/70 bg-card shadow-sm">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-muted/70">
                  <tr>
                    {rep.data.columns.map((c, i) => (
                      <th key={c} className="p-0 text-right font-semibold">
                        <button className="flex w-full items-center gap-1 whitespace-nowrap px-3 py-3" onClick={() => setSort(s => ({ col: i, dir: s?.col === i && s.dir === 1 ? -1 : 1 }))}>
                          {c} <ArrowUpDown className="h-3 w-3 opacity-50" />
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 500).map((r, i) => (
                    <tr key={i} className="border-t">
                      {r.map((v, j) => <td key={j} className="whitespace-nowrap px-3 py-2.5">{typeof v === 'number' ? fa(v) : v}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > 500 && <p className="mt-2 text-xs text-muted-foreground">۵۰۰ ردیف اول نمایش داده شد؛ خروجی اکسل همه ردیف‌ها را دارد.</p>}
          </>
        )}
      </div>
    </div>
  );
}
