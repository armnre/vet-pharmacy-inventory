import { ErrorState } from '../../../components/ds';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { z } from 'zod';
import { ArrowUpDown, ArrowRight, BellRing, Building2, CalendarClock, CalendarDays, ChevronLeft, ClipboardCheck, ClipboardList, Download, Factory, FileText, LayoutGrid, LogOut, Package, PackageCheck, Receipt, ScrollText, ShoppingCart, Syringe, TrendingDown, Truck, ArrowLeftRight, UserCheck, UserX } from 'lucide-react';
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
  system: 'لاگ سیستم (ورود کاربران و تغییرات مدیریتی)',
  attPresent: 'حاضرین الان',
  attMonthly: 'برگهٔ ماهانهٔ کارکرد',
  attAbsence: 'غیبت‌ها',
  attSites: 'مقایسهٔ محل و نقش',
} as const;
type Kind = keyof typeof KINDS;
const KINDS_LIST = Object.keys(KINDS) as Kind[];
const DATED: Kind[] = ['movements', 'outflow', 'usage', 'requests', 'receives', 'shipments', 'recalls', 'counts', 'purchases', 'supplierPurchases', 'system', 'attMonthly', 'attAbsence', 'attSites'];

const META: Record<Kind, { desc: string; icon: ComponentType<{ className?: string }>; group: string; adminOnly?: boolean; attendanceOnly?: boolean }> = {
  stock: { desc: 'تعداد بسته‌های فعال هر دارو به تفکیک محل', icon: Package, group: 'انبار و موجودی' },
  low: { desc: 'داروهایی که به حداقل موجودی یا نقطهٔ سفارش رسیده‌اند', icon: TrendingDown, group: 'انبار و موجودی' },
  expiry: { desc: 'بسته‌های نزدیک انقضا و منقضی‌شده', icon: CalendarClock, group: 'انبار و موجودی' },
  stockByManufacturer: { desc: 'موجودی فعلی گروه‌بندی‌شده بر اساس شرکت سازنده', icon: Factory, group: 'انبار و موجودی' },
  counts: { desc: 'نتیجهٔ انبارگردانی‌ها و اختلاف‌های شمارش', icon: ClipboardCheck, group: 'انبار و موجودی' },
  movements: { desc: 'همهٔ ورود، مصرف، ارسال، دریافت و انتقال کالا', icon: ArrowLeftRight, group: 'گردش و عملیات' },
  outflow: { desc: 'خروج کالا از محل: مصرف، ارسال و معدوم‌سازی', icon: LogOut, group: 'گردش و عملیات' },
  usage: { desc: 'ثبت‌های مصرف با مصرف‌کننده، علت و فیلم', icon: Syringe, group: 'گردش و عملیات' },
  requests: { desc: 'درخواست‌های دارو بین محل‌ها با وضعیت بررسی', icon: ClipboardList, group: 'گردش و عملیات' },
  shipments: { desc: 'حواله‌ها، جعبه‌های ارسالی و مغایرت‌ها', icon: Truck, group: 'جعبه و ارسال' },
  receives: { desc: 'جعبه‌های دریافت‌شده و بسته‌های مفقود', icon: PackageCheck, group: 'جعبه و ارسال' },
  recalls: { desc: 'بسته‌های فراخوان‌شده و وضعیت آن‌ها', icon: BellRing, group: 'جعبه و ارسال' },
  purchases: { desc: 'سفارش‌های خرید از تأمین‌کنندگان بیرونی', icon: ShoppingCart, group: 'خرید' },
  supplierPurchases: { desc: 'جمع خرید و اقلام خریداری‌شده از هر تأمین‌کننده', icon: Receipt, group: 'خرید' },
  system: { desc: 'ورود کاربران، تغییرات مدیریتی و تنظیمات', icon: ScrollText, group: 'مدیریت', adminOnly: true },
  attPresent: { desc: 'افرادی که همین حالا نشست حضور باز دارند', icon: UserCheck, group: 'حضور و غیاب', attendanceOnly: true },
  attMonthly: { desc: 'برگهٔ کارکرد ماهانه: روزهای حضور، غیبت، کارکرد، تأخیر و خروج زودهنگام', icon: CalendarDays, group: 'حضور و غیاب', attendanceOnly: true },
  attAbsence: { desc: 'کارکنانی که در بازهٔ انتخاب‌شده روز غیبت دارند', icon: UserX, group: 'حضور و غیاب', attendanceOnly: true },
  attSites: { desc: 'مقایسهٔ حضور و کارکرد بین محل‌ها و نقش‌ها', icon: Building2, group: 'حضور و غیاب', attendanceOnly: true },
};
const GROUP_ORDER = ['انبار و موجودی', 'گردش و عملیات', 'جعبه و ارسال', 'خرید', 'حضور و غیاب', 'مدیریت'];

export const Route = createFileRoute('/_app/more/reports')({
  validateSearch: z.object({ kind: z.enum(['stock', 'movements', 'expiry', 'low', 'shipments', 'recalls', 'counts', 'purchases', 'supplierPurchases', 'stockByManufacturer', 'system', 'outflow', 'usage', 'requests', 'receives', 'attPresent', 'attMonthly', 'attAbsence', 'attSites']).optional() }),
  component: () => (
    <RoleGate roles={['admin', 'keeper', 'viewer']}>
      <Reports />
    </RoleGate>
  ),
});

const sel = 'h-[52px] w-full min-w-0 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 border-input bg-card px-3';

function Reports() {
  const { kind } = Route.useSearch();
  if (!kind) return <Gallery />;
  return <ReportView kind={kind} key={kind} />;
}

function Gallery() {
  const { me } = useSession();
  const nav = useNavigate({ from: '/more/reports' });
  const kinds = KINDS_LIST.filter(k => (!META[k].adminOnly || me.role === 'admin') && (!META[k].attendanceOnly || Boolean(me.permissions?.includes('attendance.view'))));
  return (
    <div>
      <BackHeader title="گزارش‌ها" subtitle="گزارش موردنظر را انتخاب کنید؛ هر گزارش فیلتر و خروجی اکسل دارد" />
      <div className="space-y-5">
        {GROUP_ORDER.map(group => {
          const list = kinds.filter(k => META[k].group === group);
          if (!list.length) return null;
          return (
            <section key={group} aria-label={group}>
              <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-foreground/90">
                <span aria-hidden className="h-4 w-1 rounded-full bg-primary/70" />
                {group}
              </h2>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {list.map(k => {
                  const Icon = META[k].icon;
                  return (
                    <button
                      key={k}
                      type="button"
                      aria-label={KINDS[k]}
                      onClick={() => nav({ search: { kind: k } })}
                      className="flex min-h-[76px] w-full items-center gap-3 rounded-2xl border border-border/80 bg-card p-3 text-right shadow-sm transition hover:border-primary/50 hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99]"
                    >
                      <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
                        <Icon className="h-6 w-6" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-bold leading-6">{KINDS[k]}</span>
                        <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{META[k].desc}</span>
                      </span>
                      <ChevronLeft aria-hidden className="h-5 w-5 shrink-0 text-muted-foreground" />
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      <div className="mt-6 flex items-start gap-2 rounded-2xl bg-muted/60 p-3 text-xs leading-5 text-muted-foreground">
        <FileText aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
        <span>در هر گزارش می‌توانید بازهٔ تاریخ شمسی و فیلترهای محل، دارو، دسته، سازنده و تأمین‌کننده را تعیین کنید و خروجی اکسل بگیرید.</span>
      </div>
    </div>
  );
}

function ReportView({ kind }: { kind: Kind }) {
  const { q, me } = useSession();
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
  const [filtersOpen, setFiltersOpen] = useState(true);
  useEffect(() => setSort(null), [kind]);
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

  const visibleKinds = KINDS_LIST.filter(k => (!META[k].adminOnly || me.role === 'admin') && (!META[k].attendanceOnly || Boolean(me.permissions?.includes('attendance.view'))));
  const Icon = META[kind].icon;

  return (
    <div>
      <BackHeader
        title="گزارش‌ها"
        subtitle={`گزارش: ${KINDS[kind]}`}
        action={
          <>
            <Button variant="outline" className="h-[52px] rounded-2xl" onClick={() => nav({ search: {} })}>
              <LayoutGrid className="h-4 w-4" /> فهرست گزارش‌ها
            </Button>
            <Button variant="outline" className="h-[52px] rounded-2xl" disabled={!rows.length} onClick={() => void exportXlsx(KINDS[kind], rep.data!.columns, rows)}>
              <Download className="h-4 w-4" /> اکسل
            </Button>
          </>
        }
      />
      <div className="mb-3 rounded-2xl border border-border/70 bg-card p-3 shadow-sm">
        <div className="flex items-center gap-2">
          <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><Icon className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold leading-6">{KINDS[kind]}</div>
            <div className="text-xs text-muted-foreground">{META[kind].desc}</div>
          </div>
        </div>
        <div className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
          {visibleKinds.map(k => (
            <button
              key={k}
              type="button"
              aria-pressed={k === kind}
              onClick={() => nav({ search: { kind: k } })}
              className={`min-h-[52px] shrink-0 rounded-2xl border px-4 text-sm font-semibold transition ${k === kind ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-secondary/50'}`}
            >
              {KINDS[k]}
            </button>
          ))}
        </div>
      </div>
      <div className="rounded-3xl border border-border/70 bg-card p-3 shadow-sm">
        <button type="button" className="flex min-h-[52px] w-full items-center justify-between gap-2 text-right" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(v => !v)}>
          <span className="flex items-center gap-2 font-bold"><span aria-hidden className="grid h-8 w-8 place-items-center rounded-lg bg-secondary text-primary"><ArrowRight className={`h-4 w-4 transition-transform ${filtersOpen ? 'rotate-90' : ''}`} /></span> فیلترها</span>
          <span className="text-xs text-muted-foreground">{filtersOpen ? 'بستن' : 'باز کردن'}</span>
        </button>
        {filtersOpen && (
          <div className="mt-2 space-y-2 border-t border-border/60 pt-3">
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
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input className={sel} value={consumer} onChange={e => setConsumer(e.target.value)} placeholder="فیلتر مصرف‌کننده (بخشی از نام)" aria-label="مصرف‌کننده" />
                <input className={sel} value={reason} onChange={e => setReason(e.target.value)} placeholder="فیلتر علت (مثلاً درمان)" aria-label="علت" />
              </div>
            )}
            {DATED.includes(kind) && (
              <div className="space-y-2 rounded-2xl bg-muted/60 p-3">
                <label className="flex min-h-[52px] items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" className="h-5 w-5 accent-[hsl(var(--primary))]" checked={useDates} onChange={e => setUseDates(e.target.checked)} /> فیلتر بازه تاریخ شمسی
                </label>
                {useDates && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <div className="mb-1 text-xs font-semibold text-muted-foreground">از</div>
                      <JalaliPicker value={from} onChange={setFrom} years={years} />
                    </div>
                    <div>
                      <div className="mb-1 text-xs font-semibold text-muted-foreground">تا</div>
                      <JalaliPicker value={to} onChange={setTo} years={years} />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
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
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
              <span>{fa(rows.length)} ردیف</span>
              <span className="text-xs">برای مرتب‌سازی روی عنوان ستون بزنید</span>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-border/70 bg-card shadow-sm">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-muted/70">
                  <tr>
                    {rep.data.columns.map((c, i) => (
                      <th key={c} className="p-0 text-right font-semibold" aria-sort={sort?.col === i ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                        <button className="flex min-h-[48px] w-full items-center gap-1 whitespace-nowrap px-3 py-3" onClick={() => setSort(s => ({ col: i, dir: s?.col === i && s.dir === 1 ? -1 : 1 }))}>
                          {c} <ArrowUpDown className="h-3 w-3 opacity-50" />
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 500).map((r, i) => (
                    <tr key={i} className="border-t odd:bg-muted/20">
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
