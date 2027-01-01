import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { MonitorSmartphone, RefreshCw } from 'lucide-react';
import { RoleGate } from '../../../components/RoleGate';
import { ErrorState, LoadingSkeleton } from '../../../components/ds';
import { Qr, Serial } from '../../../components/ui-bits';
import { getAttendanceDisplay } from '../../../lib/attendance.functions';
import { useSession } from '../../../lib/session';
import { fa } from '../../../lib/jalali';

/** Rotating/fixed QR display page for a screen at the site (`/more/attendance/points/:id/display`). */
export const Route = createFileRoute('/_app/more/attendance_/points/$id/display')({
  component: () => (
    <RoleGate roles={['admin', 'keeper', 'viewer']} perm="attendance.view">
      <DisplayPage />
    </RoleGate>
  ),
});

function DisplayPage() {
  const { id } = Route.useParams();
  const { token } = useSession();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, []);

  const q = useQuery({
    queryKey: ['attendance', 'display', token, id],
    queryFn: () => getAttendanceDisplay({ data: { token, id } }),
    refetchInterval: 4000,
    retry: false,
  });
  const d = q.data;

  if (q.isLoading) return <LoadingSkeleton />;
  if (q.isError || !d) return <ErrorState message={q.error?.message ?? 'اطلاعات نمایش داده نشد.'} onRetry={() => void q.refetch()} />;

  const offset = d.serverNow - q.dataUpdatedAt;
  const remainMs = Math.max(0, d.expiresAt - (now + offset));
  const remainSec = Math.ceil(remainMs / 1000);
  const progress = Math.min(100, Math.max(0, ((d.stepSec * 1000 - remainMs) / (d.stepSec * 1000)) * 100));
  const rotating = d.mode === 'rotating';
  const expired = rotating && remainSec <= 0;

  return (
    <div className="mx-auto max-w-xl text-center">
      <div className="mb-3 flex items-center justify-center gap-2 text-muted-foreground">
        <MonitorSmartphone aria-hidden className="h-5 w-5" />
        <span className="text-caption">صفحهٔ نمایش کد حضور — این صفحه را روی نمایشگر محل باز بگذارید</span>
      </div>
      <div className="rounded-3xl border border-border/80 bg-card p-4 shadow-sm sm:p-6">
        <h1 className="text-xl font-extrabold leading-8">{d.name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{d.locationName}</p>

        <div className={`mx-auto mt-4 w-fit rounded-3xl border-2 p-3 transition ${expired ? 'border-warning/60 opacity-40' : 'border-primary/20'}`}>
          <Qr text={d.link || d.raw} level="Q" className="mx-auto !bg-white" style={{ width: 'min(76vw, 420px)', height: 'min(76vw, 420px)' }} />
        </div>

        {rotating ? (
          <div className="mt-4">
            <div className="flex items-center justify-center gap-2">
              <span className="text-sm font-semibold text-muted-foreground">کد جدید تا</span>
              <span role="timer" aria-live="off" className="inline-flex min-w-[4ch] justify-center text-2xl font-extrabold tabular-nums text-primary">
                {fa(Math.max(0, remainSec))}
              </span>
              <span className="text-sm font-semibold text-muted-foreground">ثانیهٔ دیگر</span>
            </div>
            <div className="mx-auto mt-2 h-2 w-full max-w-sm overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${progress}%` }} />
            </div>
            <p className="mt-2 text-caption text-muted-foreground">
              {expired ? 'کد تازه در حال بارگذاری است…' : 'کد هر ۳۰ ثانیه خودکار عوض می‌شود؛ نیازی به لمس این صفحه نیست.'}
            </p>
            <button
              type="button"
              onClick={() => void q.refetch()}
              className="mt-3 inline-flex h-[52px] items-center gap-2 rounded-2xl border border-border/80 bg-card px-4 text-sm font-bold text-muted-foreground shadow-sm transition hover:text-foreground active:scale-[.98]"
            >
              <RefreshCw aria-hidden className="h-4 w-4" /> دریافت کد تازه
            </button>
          </div>
        ) : (
          <p className="mt-4 text-sm font-semibold text-muted-foreground">کد این نقطه ثابت است؛ نیازی به تغییر ندارد.</p>
        )}

        <p className="mt-3 text-sm font-semibold">برای ثبت حضور، این QR را با دوربین اپ اسکن کنید.</p>
        <p className="mt-1 text-caption text-muted-foreground">
          کد: <Serial>{d.code}</Serial>
        </p>
      </div>
      <p className="mt-3 text-caption text-muted-foreground">نمایش همگام با ساعت سرور · اگر صفحه مدت زیادی باز مانده، آن را تازه‌سازی کنید.</p>
    </div>
  );
}
