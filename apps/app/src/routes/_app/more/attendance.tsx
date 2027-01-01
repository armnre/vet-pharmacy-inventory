import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { toast } from 'sonner';
import { AlertTriangle, Eye, Info, Power } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { BackHeader } from '../../../components/BackHeader';
import { ErrorState, LoadingSkeleton } from '../../../components/ds';
import { RoleGate } from '../../../components/RoleGate';
import { getAttendanceAdmin, setAttendanceEnabled } from '../../../lib/attendance.functions';
import { useSession } from '../../../lib/session';
import { PresentTab } from '../../../components/attendance/PresentTab';
import { ReportTab } from '../../../components/attendance/ReportTab';
import { SuspiciousTab } from '../../../components/attendance/SuspiciousTab';
import { PointsTab } from '../../../components/attendance/PointsTab';
import { ShiftsTab } from '../../../components/attendance/ShiftsTab';
import { SettingsTab } from '../../../components/attendance/SettingsTab';
import { PosterPrint, type PosterKind } from '../../../components/attendance/PosterPrint';
import { ManualAttendanceDialog, type ManualPreset } from '../../../components/attendance/ManualAttendanceDialog';
import type { PointRow } from '../../../components/attendance/types';

const TABS = ['present', 'report', 'suspicious', 'points', 'shifts', 'settings'] as const;
type TabKey = (typeof TABS)[number];

const TAB_LABELS: Record<TabKey, string> = {
  present: 'حاضرین الان',
  report: 'گزارش',
  suspicious: 'موارد مشکوک',
  points: 'نقاط و پوستر',
  shifts: 'شیفت‌ها و تعطیلات',
  settings: 'تنظیمات',
};

export const Route = createFileRoute('/_app/more/attendance')({
  validateSearch: z.object({ tab: z.enum(TABS).optional() }),
  component: () => (
    <RoleGate roles={['admin', 'keeper', 'viewer']} perm="attendance.view">
      <AttendanceAdminPage />
    </RoleGate>
  ),
});

function AttendanceAdminPage() {
  const { tab } = Route.useSearch();
  const nav = useNavigate({ from: '/more/attendance' });
  const { token } = useSession();
  const qc = useQueryClient();
  const [print, setPrint] = useState<{ point: PointRow; kind: PosterKind } | null>(null);
  const [manual, setManual] = useState<ManualPreset | null>(null);
  const active: TabKey = tab ?? 'present';

  const q = useQuery({
    queryKey: ['attendance', 'admin', token],
    queryFn: () => getAttendanceAdmin({ data: { token } }),
    refetchInterval: 30_000,
  });
  const d = q.data;
  const enable = useMutation({
    mutationFn: () => setAttendanceEnabled({ data: { token, enabled: true } }),
    onSuccess: () => {
      toast.success('سامانهٔ حضور و غیاب روشن شد');
      return Promise.all([qc.invalidateQueries({ queryKey: ['attendance'] }), qc.invalidateQueries({ queryKey: ['settings'] })]);
    },
    onError: e => toast.error(e.message),
  });

  if (print) {
    return (
      <div>
        <BackHeader title="حضور و غیاب" subtitle="پیش‌نمایش چاپ پوستر" />
        <PosterPrint point={print.point} kind={print.kind} onBack={() => setPrint(null)} />
      </div>
    );
  }

  return (
    <div>
      <BackHeader title="حضور و غیاب" subtitle="حاضرین الان، گزارش کارکرد، موارد مشکوک، نقاط QR، شیفت‌ها و تنظیمات" />

      {!d ? (
        q.isError ? (
          <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
        ) : (
          <LoadingSkeleton />
        )
      ) : (
        <>
          {!d.settings.enabled && (
            <div role="note" className="no-print mb-3 flex flex-col gap-3 rounded-2xl border border-warning/30 bg-warning-soft p-3 text-sm leading-6 text-warning sm:flex-row sm:items-center">
              <span className="flex flex-1 items-start gap-2">
                <Info aria-hidden className="mt-1 h-4 w-5 shrink-0" />
                <span>
                  سامانهٔ حضور و غیاب خاموش است؛ دکمهٔ «ثبت حضور» و اسکن QR برای کارکنان کار نمی‌کند.
                  {d.canSettings ? ' برای فعال‌سازی فوری روی دکمهٔ زیر بزنید.' : d.canManage ? ' برای فعال‌سازی به تب «تنظیمات» بروید.' : ' فعال‌سازی در اختیار مدیر سیستم است.'}
                </span>
              </span>
              {d.canSettings && (
                <Button onClick={() => enable.mutate()} disabled={enable.isPending} className="min-h-[52px] shrink-0 rounded-2xl px-4 text-base">
                  <Power aria-hidden className="h-5 w-5" /> {enable.isPending ? 'در حال فعال‌سازی…' : 'فعال‌سازی سامانهٔ حضور و غیاب'}
                </Button>
              )}
            </div>
          )}
          {!d.canManage && (
            <div role="note" className="no-print mb-3 flex items-start gap-2 rounded-2xl border bg-card p-3 text-sm leading-6 text-muted-foreground">
              <Eye aria-hidden className="mt-1 h-4 w-5 shrink-0" />
              <span>دسترسی شما «فقط مشاهده» است؛ ویرایش نقاط، شیفت‌ها، بررسی موارد مشکوک و ثبت دستی فقط برای مدیر امکان دارد.</span>
            </div>
          )}
          {d.canManage && !d.publicBaseUrl && (
            <div role="note" className="no-print mb-3 flex items-start gap-2 rounded-2xl border border-warning/30 bg-warning-soft p-3 text-sm leading-6 text-warning">
              <AlertTriangle aria-hidden className="mt-1 h-4 w-5 shrink-0" />
              <span>آدرس پایهٔ عمومی سایت (PUBLIC_BASE_URL) روی سرور تنظیم نشده است؛ QR پوسترها به‌جای لینک، کد خام را دارند و فقط از داخل اپ خوانده می‌شوند.</span>
            </div>
          )}

          <div role="group" aria-label="بخش‌های حضور و غیاب" className="no-print -mx-1 mb-5 flex snap-x gap-1.5 overflow-x-auto px-1 pb-1">
            {TABS.map(t => (
              <button
                key={t}
                type="button"
                aria-pressed={active === t}
                onClick={() => nav({ search: { tab: t } })}
                className={`min-h-[52px] shrink-0 snap-start whitespace-nowrap rounded-2xl border px-4 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[.98] ${
                  active === t ? 'border-primary bg-primary text-primary-foreground shadow-sm' : 'border-border/80 bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {TAB_LABELS[t]}
              </button>
            ))}
          </div>

          {active === 'present' && <PresentTab d={d} onManual={setManual} />}
          {active === 'report' && <ReportTab token={token} admin={d} onManual={setManual} />}
          {active === 'suspicious' && <SuspiciousTab token={token} admin={d} />}
          {active === 'points' && <PointsTab token={token} admin={d} onPrint={(point, kind) => setPrint({ point, kind })} />}
          {active === 'shifts' && <ShiftsTab token={token} admin={d} />}
          {active === 'settings' && <SettingsTab token={token} admin={d} />}

          <ManualAttendanceDialog
            open={manual !== null}
            onClose={() => setManual(null)}
            token={token}
            staff={d.staff}
            locations={d.locations}
            preset={manual ?? {}}
            onDone={() => {
              setManual(null);
              void qc.invalidateQueries({ queryKey: ['attendance'] });
            }}
          />
        </>
      )}
    </div>
  );
}
