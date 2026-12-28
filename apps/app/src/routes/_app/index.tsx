import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3, Boxes, ChevronLeft, ClipboardCheck, ClipboardList, Inbox, MapPin, MapPinOff, PackageCheck, PackagePlus,
  PackageX, ScanLine, ShieldAlert, Syringe, Timer, TrendingDown, UserCheck, type LucideIcon,
} from 'lucide-react';
import { getDashboard } from '../../lib/ops.functions';
import { getAttendanceOverview } from '../../lib/attendance.functions';
import { useSession } from '../../lib/session';
import { REQ_STATUS } from '../../lib/constants';
import { dateTimeFa, fa } from '../../lib/jalali';
import { pageByKey } from '../../lib/nav';
import { Card, EmptyState, ErrorState, LoadingSkeleton, SectionTitle, StatCard, StatusBadge, type Tone } from '../../components/ds';

export const Route = createFileRoute('/_app/')({ component: Home });

type Dash = Awaited<ReturnType<typeof getDashboard>>;

function greeting() {
  const h = Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hour12: false, timeZone: 'Asia/Tehran' }).format(new Date()));
  return h < 12 ? 'صبح بخیر' : h < 17 ? 'روز بخیر' : 'عصر بخیر';
}

function Home() {
  const { q, locInfo, me } = useSession();
  const query = useQuery({ queryKey: ['dashboard', q.loc], queryFn: () => getDashboard({ data: q }), refetchInterval: 60_000 });
  const d = query.data;
  return (
    <div>
      <header className="relative mb-2 overflow-hidden rounded-3xl bg-gradient-to-br from-primary to-primary/80 p-5 text-primary-foreground shadow-md sm:p-6">
        <div aria-hidden className="absolute -left-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
        <p className="relative text-[13px] opacity-85">{greeting()}، {me.name}</p>
        <h1 className="relative mt-1 text-[24px] font-extrabold leading-tight">کار امروز</h1>
        <p className="relative mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[12.5px] font-semibold backdrop-blur">
          <MapPin aria-hidden className="h-3.5 w-3.5" /> {locInfo.name}{locInfo.isCentral ? ' · انبار مرکزی' : ''}
        </p>
      </header>
      {query.isError ? (
        <div className="mt-6"><ErrorState message="اطلاعات صفحه بارگذاری نشد." onRetry={() => query.refetch()} /></div>
      ) : !d ? (
        <LoadingSkeleton rows={4} className="mt-6" />
      ) : me.role === 'admin' ? (
        <AdminHome d={d} />
      ) : me.role === 'keeper' ? (
        <KeeperHome d={d} tracked={me.attendanceTracked === true} />
      ) : me.role === 'viewer' ? (
        <ViewerHome d={d} />
      ) : (
        <BranchHome d={d} canConsume={me.canConsume !== false} canRequest={me.canRequest !== false} tracked={me.attendanceTracked === true} />
      )}
    </div>
  );
}

const Grid = ({ children }: { children: React.ReactNode }) => <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3">{children}</div>;
const REPORTS = { to: '/more/reports' };

function Alerts({ d }: { d: Dash }) {
  return (
    <>
      <StatCard icon={ShieldAlert} value={d.recalled} label="فراخوان‌شده" hint="مصرف و ارسال این بسته‌ها بسته است" tone="danger" to="/stock" />
      <StatCard icon={PackageX} value={d.expired} label="منقضی" hint="باید معدوم شوند" tone="danger" to={REPORTS.to} search={{ kind: 'expiry' }} />
      <StatCard icon={TrendingDown} value={d.low.length} label="داروی کم" hint="کمتر از حداقل موجودی" tone="warning" to={REPORTS.to} search={{ kind: 'low' }} />
    </>
  );
}

function AdminHome({ d }: { d: Dash }) {
  const { q, me } = useSession();
  const canView = me.role === 'admin' || Boolean(me.permissions?.includes('attendance.view'));
  const att = useQuery({ queryKey: ['attendance', 'overview', q.token], queryFn: () => getAttendanceOverview({ data: { token: q.token } }), enabled: canView, refetchInterval: 60_000 });
  const overview = att.data;
  return (
    <>
      <SectionTitle title="هشدارهای مهم" />
      <Grid><Alerts d={d} /></Grid>
      <SectionTitle title="منتظر اقدام" />
      <Grid>
        <StatCard icon={ClipboardList} value={d.toDecide} label="درخواست در انتظار" hint="منتظر تأیید یا رد" tone="warning" to="/requests" />
        <StatCard icon={Inbox} value={d.stale} label="جعبه‌ی تأییدنشده" hint="دریافتش مدتی است تأیید نشده" tone="danger" to={REPORTS.to} search={{ kind: 'shipments' }} />
        <StatCard icon={MapPinOff} value={d.outOfRangeToday} label="مصرف خارج از محدوده" hint="امروز" tone="warning" to="/map" />
      </Grid>
      {overview?.enabled && (
        <>
          <SectionTitle title="حضور و غیاب" />
          <Grid>
            <StatCard icon={UserCheck} value={overview.present} label="حاضرین الان" hint="نشست‌های باز امروز" tone="success" to="/more/attendance" search={{ tab: 'present' }} />
            <StatCard icon={ShieldAlert} value={overview.suspicious} label="موارد مشکوک حضور" hint="در انتظار بررسی مدیر" tone="warning" to="/more/attendance" search={{ tab: 'suspicious' }} />
          </Grid>
        </>
      )}
      <Shortcuts keys={['reports', 'notifications', 'users']} />
    </>
  );
}

function KeeperHome({ d, tracked }: { d: Dash; tracked: boolean }) {
  const actions = [...(tracked ? [{ key: 'attendance', icon: UserCheck, label: 'ثبت حضور', search: { scan: '1' } }] : []), { key: 'receive', icon: PackagePlus, label: 'ورود کالا' }, { key: 'scan', icon: ScanLine, label: 'اسکن' }];
  return (
    <>
      <BigActions actions={actions} />
      <SectionTitle title="جعبه‌های در راه برای دریافت" />
      <IncomingBoxes d={d} />
      <SectionTitle title="منتظر اقدام" />
      <Grid>
        <StatCard icon={ClipboardCheck} value={d.toPrepare} label="درخواست منتظر آماده‌سازی" tone="primary" to="/requests" />
        <StatCard icon={ClipboardList} value={d.toDecide} label="درخواست در انتظار بررسی" tone="warning" to="/requests" />
        <StatCard icon={Timer} value={d.critical} label="نزدیک انقضا" hint="کمتر از ۳۰ روز" tone="warning" to="/stock" />
        <StatCard icon={TrendingDown} value={d.low.length} label="داروی کم" tone="warning" to={REPORTS.to} search={{ kind: 'low' }} />
      </Grid>
    </>
  );
}

function BranchHome({ d, canConsume, canRequest, tracked }: { d: Dash; canConsume: boolean; canRequest: boolean; tracked: boolean }) {
  const actions = [
    ...(tracked ? [{ key: 'attendance', icon: UserCheck, label: 'ثبت حضور', search: { scan: '1' } }] : []),
    ...(canConsume ? [{ key: 'use', icon: Syringe, label: 'ثبت مصرف' }] : []),
    ...(canRequest ? [{ key: 'request', icon: ClipboardList, label: 'درخواست دارو از انبار' }] : []),
  ];
  return (
    <>
      {actions.length > 0 && <BigActions actions={actions} />}
      <SectionTitle title="جعبه‌های در راه برای من" />
      <IncomingBoxes d={d} />
      <SectionTitle title="آخرین درخواست‌های من" />
      <MyRequests d={d} canRequest={canRequest} />
    </>
  );
}

function ViewerHome({ d }: { d: Dash }) {
  return (
    <>
      <SectionTitle title="خلاصه‌ی موجودی" />
      <Grid>
        <StatCard icon={Boxes} value={d.active} label="بسته‌ی قابل مصرف" tone="success" to="/stock" />
        <StatCard icon={Timer} value={d.near} label="نزدیک انقضا" tone="warning" to={REPORTS.to} search={{ kind: 'expiry' }} />
      </Grid>
      <SectionTitle title="هشدارها" />
      <Grid><Alerts d={d} /></Grid>
      <Shortcuts keys={['reports', 'stock', 'map']} />
    </>
  );
}

function BigActions({ actions }: { actions: { key: string; icon: LucideIcon; label: string; search?: Record<string, string> }[] }) {
  return (
    <div className="mt-5 grid grid-cols-2 gap-3">
      {actions.map(a => {
        const p = pageByKey(a.key)!;
        return (
          <Link key={a.key} to={p.to as never} search={(a.search ?? p.search) as never} className="btn btn-primary btn-lg flex-col gap-1.5 py-3 text-center leading-6">
            <a.icon aria-hidden className="h-7 w-7" /> {a.label}
          </Link>
        );
      })}
    </div>
  );
}

function IncomingBoxes({ d }: { d: Dash }) {
  if (!d.incomingBoxes.length) return <EmptyState icon={PackageCheck} title="جعبه‌ای در راه نیست" />;
  return (
    <Card className="divide-y p-0">
      {d.incomingBoxes.map(b => (
        <Link key={b.id} to="/receive" search={{ mode: 'box' } as never} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-muted">
          <PackageCheck aria-hidden className="h-5 w-5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            <b dir="ltr" className="block text-right font-mono text-sm">{b.code}</b>
            <span className="text-caption text-muted-foreground">از {b.from}{b.sentAt ? ` · ${dateTimeFa(b.sentAt)}` : ''}</span>
          </span>
          <span className="text-sm font-semibold text-primary">دریافت</span>
          <ChevronLeft aria-hidden className="h-4 w-4 text-muted-foreground" />
        </Link>
      ))}
      {d.incoming > d.incomingBoxes.length && <p className="px-4 py-2 text-caption text-muted-foreground">و {fa(d.incoming - d.incomingBoxes.length)} جعبه‌ی دیگر</p>}
    </Card>
  );
}

const REQ_TONE: Record<string, Tone> = { new: 'warning', ok: 'primary', prep: 'primary', sent: 'primary', done: 'success', rej: 'danger', cancel: 'neutral' };

function MyRequests({ d, canRequest }: { d: Dash; canRequest: boolean }) {
  if (!d.myRequests.length) return <EmptyState icon={ClipboardList} title="هنوز درخواستی ثبت نکرده‌اید">{canRequest ? 'با دکمه‌ی «درخواست دارو از انبار» شروع کنید.' : null}</EmptyState>;
  return (
    <Card className="divide-y p-0">
      {d.myRequests.map(r => (
        <Link key={r.id} to="/requests" className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-muted">
          <span className="min-w-0 flex-1">
            <b className="block truncate text-sm">{r.itemName} · {fa(r.quantity)} عدد</b>
            <span className="text-caption text-muted-foreground">درخواست {fa(r.no)} · {dateTimeFa(r.createdAt)}</span>
          </span>
          <StatusBadge tone={REQ_TONE[r.status] ?? 'neutral'}>{REQ_STATUS[r.status] ?? r.status}</StatusBadge>
        </Link>
      ))}
    </Card>
  );
}

function Shortcuts({ keys }: { keys: string[] }) {
  const pages = keys.map(pageByKey).filter(Boolean);
  return (
    <>
      <SectionTitle title="میانبرها" />
      <div className="flex flex-wrap gap-2">
        {pages.map(p => {
          const Icon = p!.key === 'reports' ? BarChart3 : p!.icon;
          return (
            <Link key={p!.key} to={p!.to as never} search={p!.search as never} className="btn btn-outline">
              <Icon aria-hidden className="h-4 w-4" /> {p!.title}
            </Link>
          );
        })}
      </div>
    </>
  );
}

