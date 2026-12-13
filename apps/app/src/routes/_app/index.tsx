import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronLeft, Inbox, PackageX, Timer } from 'lucide-react';
import { Skeleton } from '@project/components/ui/skeleton';
import { getDashboard } from '../../lib/ops.functions';
import { useSession } from '../../lib/session';
import { dateTimeFa, fa } from '../../lib/jalali';
import { Card, Empty, Kpi, Row, Section } from '../../components/ui-bits';

export const Route = createFileRoute('/_app/')({
  component: Home,
});

function Alert({ tone, icon: Icon, children, to, search }: { tone: 'warn' | 'bad'; icon: typeof Inbox; children: React.ReactNode; to?: string; search?: Record<string, string> }) {
  const cls = tone === 'bad' ? 'bg-danger-soft text-destructive' : 'bg-warning-soft text-warning';
  const body = (
    <div className={`mt-3 flex items-center gap-3 rounded-2xl p-4 font-semibold ${cls}`}>
      <Icon className="h-5 w-5 shrink-0" />
      <span className="flex-1">{children}</span>
      {to && <ChevronLeft className="h-5 w-5" />}
    </div>
  );
  return to ? (
    <Link to={to} search={search as never}>
      {body}
    </Link>
  ) : (
    body
  );
}

function Home() {
  const { q, locInfo, can } = useSession();
  const nav = useNavigate();
  const { data: d } = useQuery({ queryKey: ['dashboard', q.loc], queryFn: () => getDashboard({ data: q }), refetchInterval: 60_000 });
  if (!d)
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-28 rounded-[20px]" />)}</div>
        <Skeleton className="h-48 rounded-[18px]" />
      </div>
    );
  return (
    <div>
      <h2 className="mb-3 text-lg font-bold">{locInfo.name}</h2>
      <div className="grid grid-cols-2 gap-3">
        <Kpi value={d.active} label="بسته فعال" onClick={() => nav({ to: '/stock' })} />
        <Kpi value={d.near} label="نزدیک انقضا (۹۰ روز)" tone="warn" onClick={() => nav({ to: '/more/reports', search: { kind: 'expiry' } })} />
        <Kpi value={d.expired} label="منقضی معدوم‌نشده" tone="bad" onClick={() => nav({ to: '/more/reports', search: { kind: 'expiry' } })} />
        <Kpi value={d.low.length} label="کمبود موجودی" tone={d.low.length ? 'warn' : 'ok'} onClick={() => nav({ to: '/more/reports', search: { kind: 'low' } })} />
      </div>

      {d.recalled > 0 && <Alert tone="bad" icon={AlertTriangle}>{fa(d.recalled)} بسته فراخوان‌شده در این محل؛ مصرف و ارسال مسدود است</Alert>}
      {d.critical > 0 && <Alert tone="warn" icon={Timer}>{fa(d.critical)} بسته کمتر از ۳۰ روز تا انقضا دارد</Alert>}
      {d.incoming > 0 && can('admin', 'keeper', 'branch') && (
        <Alert tone="warn" icon={Inbox} to="/out" search={{ tab: 'receive' }}>
          {fa(d.incoming)} جعبه منتظر تایید دریافت است
        </Alert>
      )}
      {d.stale > 0 && <Alert tone="bad" icon={PackageX}>{fa(d.stale)} جعبه بیش از ۷ روز است تایید دریافت نشده</Alert>}
      {d.pendingRequests > 0 && (
        <Alert tone="warn" icon={Inbox} to="/out" search={{ tab: 'requests' }}>
          {fa(d.pendingRequests)} درخواست دارو در انتظار بررسی است
        </Alert>
      )}

      {d.low.length > 0 && (
        <Section title="کمبود موجودی">
          <Card className="py-1">
            {d.low.map(i => (
              <Row key={i.id} aside={`${fa(i.have)} از حداقل ${fa(i.min)}`}>
                {i.name}
              </Row>
            ))}
          </Card>
        </Section>
      )}

      <Section title="آخرین حرکت‌ها">
        {d.recent.length ? (
          <Card className="py-1">
            {d.recent.map(l => (
              <Row key={l.id} aside={<span className="text-xs">{dateTimeFa(l.createdAt)}</span>}>
                <div className="text-sm leading-6">{l.summary}</div>
                <div className="text-xs text-muted-foreground">{l.staffName}</div>
              </Row>
            ))}
          </Card>
        ) : (
          <Empty>هنوز حرکتی در این محل ثبت نشده</Empty>
        )}
      </Section>
    </div>
  );
}
