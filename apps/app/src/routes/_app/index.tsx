import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, ArrowDownToLine, BarChart3, Boxes, ChevronLeft, ClipboardList, History, Inbox, MapPin, PackageCheck,
  PackageMinus, PackagePlus, PackageX, Pill, ScanLine, Send, ShieldAlert, Syringe, Timer, Trash2, Users,
} from 'lucide-react';
import { Skeleton } from '@project/components/ui/skeleton';
import { cn } from '@project/components/lib/utils';
import { getDashboard } from '../../lib/ops.functions';
import { useSession } from '../../lib/session';
import { ROLE_NAMES, type Role } from '../../lib/constants';
import { dateTimeFa, fa } from '../../lib/jalali';
import { Card, Empty, Kpi, Section } from '../../components/ui-bits';

export const Route = createFileRoute('/_app/')({ component: Home });

type Action = { to: string; search?: Record<string, string>; label: string; icon: typeof Inbox; roles: Role[] };
const ACTIONS: Action[] = [
  { to: '/scan', label: 'اسکن QR', icon: ScanLine, roles: ['admin', 'keeper', 'branch', 'viewer'] },
  { to: '/receive', label: 'ورود کالا', icon: PackagePlus, roles: ['admin', 'keeper', 'branch'] },
  { to: '/out', search: { tab: 'use' }, label: 'مصرف داخلی', icon: Syringe, roles: ['admin', 'keeper', 'branch'] },
  { to: '/out', search: { tab: 'send' }, label: 'ارسال جعبه', icon: Send, roles: ['admin', 'keeper'] },
  { to: '/out', search: { tab: 'receive' }, label: 'دریافت جعبه', icon: PackageCheck, roles: ['admin', 'keeper', 'branch'] },
  { to: '/out', search: { tab: 'requests' }, label: 'درخواست دارو', icon: ClipboardList, roles: ['admin', 'keeper', 'branch'] },
  { to: '/stock', label: 'موجودی', icon: Boxes, roles: ['branch', 'viewer'] },
  { to: '/more/reports', label: 'گزارش‌ها', icon: BarChart3, roles: ['admin', 'keeper', 'viewer'] },
  { to: '/more/users', label: 'کاربران', icon: Users, roles: ['admin'] },
  { to: '/more/items', label: 'داروها', icon: Pill, roles: ['admin', 'keeper'] },
];

const EVENT_ICON: Record<string, typeof Inbox> = {
  in: ArrowDownToLine, use: Syringe, send: Send, receive: PackageCheck, dispose: Trash2, recall: ShieldAlert, transfer: MapPin, move: MapPin, box: Send, count: ClipboardList, request: ClipboardList, missing: PackageX,
};

function greeting() {
  const h = Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hour12: false, timeZone: 'Asia/Tehran' }).format(new Date()));
  return h < 12 ? 'صبح بخیر' : h < 17 ? 'روز بخیر' : 'عصر بخیر';
}

function Home() {
  const { q, locInfo, me } = useSession();
  const { data: d } = useQuery({ queryKey: ['dashboard', q.loc], queryFn: () => getDashboard({ data: q }), refetchInterval: 60_000 });
  return (
    <div>
      <Hero name={me.name} role={me.role} loc={locInfo.name} central={locInfo.isCentral} />
      <QuickActions role={me.role} />
      {d ? <Body d={d} /> : <HomeSkeleton />}
    </div>
  );
}

function Hero({ name, role, loc, central }: { name: string; role: Role; loc: string; central: boolean }) {
  return (
    <div className="relative overflow-hidden rounded-[24px] bg-gradient-to-bl from-primary to-primary/80 p-5 text-primary-foreground shadow-lg">
      <div aria-hidden className="absolute -left-10 -top-10 h-40 w-40 rounded-full bg-primary-foreground/10" />
      <div aria-hidden className="absolute -bottom-12 left-16 h-28 w-28 rounded-full bg-primary-foreground/5" />
      <p className="relative text-sm opacity-85">{greeting()}،</p>
      <b className="relative block text-xl font-extrabold">{name}</b>
      <div className="relative mt-3 flex flex-wrap gap-2 text-xs font-semibold">
        <span className="rounded-full bg-primary-foreground/15 px-3 py-1">{ROLE_NAMES[role]}</span>
        <span className="flex items-center gap-1 rounded-full bg-primary-foreground/15 px-3 py-1">
          <MapPin className="h-3.5 w-3.5" /> {loc}{central ? ' · مرکزی' : ''}
        </span>
      </div>
    </div>
  );
}

function QuickActions({ role }: { role: Role }) {
  const list = ACTIONS.filter(a => a.roles.includes(role)).slice(0, 8);
  return (
    <Section title="دسترسی سریع">
      <div className="grid grid-cols-4 gap-2">
        {list.map(a => (
          <Link key={a.label} to={a.to} search={a.search as never} className="flex flex-col items-center gap-1.5 rounded-2xl p-2 text-center transition active:scale-95">
            <span className="grid h-14 w-14 place-items-center rounded-[18px] border bg-card text-primary shadow-sm">
              <a.icon className="h-6 w-6" />
            </span>
            <span className="text-[11.5px] font-semibold leading-4">{a.label}</span>
          </Link>
        ))}
      </div>
    </Section>
  );
}

type Dash = Awaited<ReturnType<typeof getDashboard>>;

function Body({ d }: { d: Dash }) {
  const nav = useNavigate();
  const { can } = useSession();
  return (
    <>
      <Section title="وضعیت موجودی">
        <div className="grid grid-cols-2 gap-3">
          <Kpi icon={Boxes} value={d.active} label="بسته فعال" onClick={() => nav({ to: '/stock' })} />
          <Kpi icon={Timer} value={d.near} label="نزدیک انقضا (۹۰ روز)" tone={d.near ? 'warn' : 'ok'} onClick={() => nav({ to: '/more/reports', search: { kind: 'expiry' } as never })} />
          <Kpi icon={PackageX} value={d.expired} label="منقضی معدوم‌نشده" tone={d.expired ? 'bad' : 'ok'} onClick={() => nav({ to: '/more/reports', search: { kind: 'expiry' } as never })} />
          <Kpi icon={PackageMinus} value={d.low.length} label="کمبود موجودی" tone={d.low.length ? 'warn' : 'ok'} onClick={() => nav({ to: '/more/reports', search: { kind: 'low' } as never })} />
        </div>
        <HealthBar d={d} />
      </Section>
      <Alerts d={d} canReceive={can('admin', 'keeper', 'branch')} />
      {d.low.length > 0 && <LowStock low={d.low} />}
      <Recent recent={d.recent} />
    </>
  );
}

function HealthBar({ d }: { d: Dash }) {
  const total = d.active + d.expired + d.recalled + d.boxed;
  if (!total) return null;
  const parts = [
    { v: d.active - d.near, c: 'bg-success', l: 'سالم' },
    { v: d.near, c: 'bg-warning', l: 'نزدیک انقضا' },
    { v: d.expired + d.recalled, c: 'bg-destructive', l: 'منقضی/فراخوان' },
    { v: d.boxed, c: 'bg-primary/40', l: 'در جعبه' },
  ].filter(p => p.v > 0);
  return (
    <Card className="mt-3">
      <div className="flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label="ترکیب وضعیت بسته‌ها">
        {parts.map(p => <div key={p.l} className={p.c} style={{ width: `${(p.v / total) * 100}%` }} />)}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        {parts.map(p => (
          <span key={p.l} className="flex items-center gap-1.5">
            <i className={cn('h-2.5 w-2.5 rounded-full', p.c)} /> {p.l} <b className="text-foreground">{fa(p.v)}</b>
          </span>
        ))}
      </div>
    </Card>
  );
}

function AlertRow({ tone, icon: Icon, children, to, search }: { tone: 'warn' | 'bad'; icon: typeof Inbox; children: React.ReactNode; to?: string; search?: Record<string, string> }) {
  const cls = tone === 'bad' ? 'bg-danger-soft text-destructive' : 'bg-warning-soft text-warning';
  const body = (
    <div className={`flex items-center gap-3 rounded-2xl p-4 text-sm font-semibold ${cls}`}>
      <Icon className="h-5 w-5 shrink-0" />
      <span className="flex-1 leading-6">{children}</span>
      {to && <ChevronLeft className="h-5 w-5 shrink-0" />}
    </div>
  );
  return to ? <Link to={to} search={search as never}>{body}</Link> : body;
}

function Alerts({ d, canReceive }: { d: Dash; canReceive: boolean }) {
  const any = d.recalled || d.critical || (d.incoming && canReceive) || d.stale || d.pendingRequests;
  if (!any) return null;
  return (
    <Section title="نیازمند اقدام">
      <div className="space-y-2.5">
        {d.recalled > 0 && <AlertRow tone="bad" icon={AlertTriangle}>{fa(d.recalled)} بسته فراخوان‌شده در این محل؛ مصرف و ارسال مسدود است</AlertRow>}
        {d.critical > 0 && <AlertRow tone="warn" icon={Timer} to="/stock">{fa(d.critical)} بسته کمتر از ۳۰ روز تا انقضا دارد</AlertRow>}
        {d.incoming > 0 && canReceive && <AlertRow tone="warn" icon={Inbox} to="/out" search={{ tab: 'receive' }}>{fa(d.incoming)} جعبه منتظر تایید دریافت است</AlertRow>}
        {d.stale > 0 && <AlertRow tone="bad" icon={PackageX}>{fa(d.stale)} جعبه بیش از ۷ روز است تایید دریافت نشده</AlertRow>}
        {d.pendingRequests > 0 && <AlertRow tone="warn" icon={ClipboardList} to="/out" search={{ tab: 'requests' }}>{fa(d.pendingRequests)} درخواست دارو در انتظار بررسی است</AlertRow>}
      </div>
    </Section>
  );
}

function LowStock({ low }: { low: Dash['low'] }) {
  return (
    <Section title="کمبود موجودی">
      <Card className="space-y-3">
        {low.map(i => (
          <div key={i.id}>
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 truncate font-semibold">{i.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{fa(i.have)} از {fa(i.min)}</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
              <div className={cn('h-full rounded-full', i.have === 0 ? 'bg-destructive' : 'bg-warning')} style={{ width: `${Math.max(4, (i.have / i.min) * 100)}%` }} />
            </div>
          </div>
        ))}
      </Card>
    </Section>
  );
}

function Recent({ recent }: { recent: Dash['recent'] }) {
  return (
    <Section title="آخرین حرکت‌ها">
      {recent.length ? (
        <Card className="py-1">
          {recent.map(l => {
            const Icon = EVENT_ICON[l.type] ?? History;
            return (
              <div key={l.id} className="flex items-start gap-3 border-b py-3 last:border-0">
                <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm leading-6">{l.summary}</div>
                  <div className="text-xs text-muted-foreground">{l.staffName} · {dateTimeFa(l.createdAt)}</div>
                </div>
              </div>
            );
          })}
        </Card>
      ) : (
        <Empty icon={History}>هنوز حرکتی در این محل ثبت نشده</Empty>
      )}
    </Section>
  );
}

function HomeSkeleton() {
  return (
    <div className="mt-6 space-y-3">
      <div className="grid grid-cols-2 gap-3">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-28 rounded-[20px]" />)}</div>
      <Skeleton className="h-48 rounded-[18px]" />
    </div>
  );
}
