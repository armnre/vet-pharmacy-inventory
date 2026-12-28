import { createFileRoute, Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { toast } from 'sonner';
import { CalendarDays, CloudOff, Info, LogIn, LogOut, MapPin, RefreshCw, ShieldCheck, Undo2, UserCheck } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { getAttendanceHome, undoAttendance } from '../../lib/attendance.functions';
import { hasAttConsent, queueCount, runAttendanceCheck, saveAttConsent, syncAttendanceQueue, type RunOutcome } from '../../lib/attendanceClient';
import { durationFa, minuteLabel, tehranMinutes } from '../../lib/attendance';
import { dateTimeFa, fa, isoToJalali } from '../../lib/jalali';
import { useSession } from '../../lib/session';
import { CameraScanner } from '../../components/CameraScanner';
import { AttendanceResultView } from '../../components/AttendanceResult';
import { PageHeader } from '../../components/BackHeader';
import { RoleGate } from '../../components/RoleGate';
import { Card, EmptyState, ErrorState, LoadingSkeleton, SectionTitle, StatusBadge, type Tone } from '../../components/ds';
import { Tag } from '../../components/ui-bits';
import { useConfirm } from '../../components/useConfirm';

export const Route = createFileRoute('/_app/attendance')({
  validateSearch: z.object({ scan: z.string().optional() }),
  component: () => (
    <RoleGate roles={['admin', 'keeper', 'branch', 'viewer']} perm="attendance.self">
      <AttendancePage />
    </RoleGate>
  ),
});

const toneOf = (s: string): Tone => (s === 'ok' || s === 'late_sync' ? 'success' : s === 'flagged' || s === 'outside' || s === 'low_accuracy' || s === 'no_gps' ? 'warning' : s === 'manual' ? 'primary' : 'neutral');

function AttendancePage() {
  const { token, me } = useSession();
  const { scan } = Route.useSearch();
  const tracked = me.attendanceTracked !== false;
  const qc = useQueryClient();
  const [dialog, ask] = useConfirm();
  const [consent, setConsent] = useState(() => hasAttConsent());
  const [scanOpen, setScanOpen] = useState(false);
  const [outcome, setOutcome] = useState<RunOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [queued, setQueued] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const autoOpened = useRef(false);
  const syncingRef = useRef(false);

  const query = useQuery({
    queryKey: ['attendance', 'home', token],
    queryFn: () => getAttendanceHome({ data: { token } }),
    enabled: tracked,
    refetchInterval: 30_000,
    retry: false,
  });
  const d = query.data;

  const refreshQueue = useCallback(async () => {
    try {
      setQueued(await queueCount());
    } catch {
      /* queue storage unavailable */
    }
  }, []);

  const doSync = useCallback(
    async (manual: boolean) => {
      if (syncingRef.current) return;
      syncingRef.current = true;
      setSyncing(true);
      try {
        const r = await syncAttendanceQueue(token);
        setQueued(r.remaining);
        if (r.synced) toast.success(`${fa(r.synced)} ثبت آفلاین ارسال شد`);
        if (r.dropped) toast.error(`${fa(r.dropped)} ثبت آفلاین پذیرفته نشد: ${r.messages[0] ?? ''}`);
        if (manual && !r.synced && !r.dropped) toast(r.remaining ? 'هنوز ارتباط برقرار نیست؛ بعداً دوباره تلاش می‌شود.' : 'صف ارسال خالی است.');
        if (r.synced || r.dropped) await qc.invalidateQueries({ queryKey: ['attendance'] });
      } finally {
        syncingRef.current = false;
        setSyncing(false);
      }
    },
    [token, qc],
  );

  useEffect(() => {
    if (!tracked || !consent) return;
    void refreshQueue().then(() => doSync(false));
  }, [tracked, consent, refreshQueue, doSync]);

  useEffect(() => {
    const onOnline = () => void doSync(false);
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [doSync]);

  useEffect(() => {
    if (autoOpened.current || scan !== '1' || !d || !d.enabled || !consent) return;
    autoOpened.current = true;
    setScanOpen(true);
  }, [scan, d, consent]);

  const undo = useMutation({
    mutationFn: (id: string) => undoAttendance({ data: { token, eventId: id } }),
    onSuccess: r => {
      toast.success(r.undone === 'in' ? 'ثبت حضور برگردانده شد' : 'ثبت خروج برگردانده شد');
      return qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: e => toast.error(e.message),
  });

  const handleRaw = async (raw: string) => {
    setScanOpen(false);
    setBusy(true);
    try {
      const out = await runAttendanceCheck(token, { raw });
      setOutcome(out);
      await refreshQueue();
      if (out.kind === 'done' || out.kind === 'queued') void qc.invalidateQueries({ queryKey: ['attendance'] });
    } finally {
      setBusy(false);
    }
  };

  const closeOutcome = () => {
    setOutcome(null);
    void query.refetch();
  };

  if (!tracked) {
    return (
      <div>
        <PageHeader icon={UserCheck} title="حضور" subtitle="ثبت حضور و خروج با اسکن QR محل" />
        <EmptyState icon={ShieldCheck} title="نقش شما مشمول ثبت حضور نیست" action={<Link to="/" className="btn btn-outline">بازگشت به خانه</Link>}>
          اگر باید حضور شما ثبت شود، مدیر سیستم باید نقش شما را مشمول حضور کند.
        </EmptyState>
      </div>
    );
  }

  const open = d?.open ?? null;
  const t = d?.today;
  const m = d?.month;

  const consentDialog = (
    <Dialog open={!consent} onOpenChange={() => undefined}>
      <DialogContent dir="rtl" className="max-h-[92dvh] w-[94%] max-w-lg overflow-y-auto rounded-3xl" onEscapeKeyDown={e => e.preventDefault()} onPointerDownOutside={e => e.preventDefault()} onInteractOutside={e => e.preventDefault()}>
        <DialogHeader className="text-right sm:text-right">
          <DialogTitle className="flex items-center gap-2 text-right"><ShieldCheck aria-hidden className="h-5 w-5 text-primary" /> حفظ حریم خصوصی موقعیت مکانی</DialogTitle>
        </DialogHeader>
        <div className="space-y-2 text-sm leading-7 text-foreground/90">
          <p>برای ثبت حضور و خروج، هنگام اسکن QR محل، موقعیت مکانی شما گرفته می‌شود. قبل از ادامه این موارد را بدانید:</p>
          <ul className="list-disc space-y-1 pe-5 marker:text-primary">
            <li>موقعیت مکانی فقط در لحظهٔ اسکن دریافت می‌شود؛ ردیابی دائمی در پس‌زمینه انجام نمی‌شود.</li>
            <li>مختصات، دقت موقعیت و فاصله از نقطهٔ حضور برای بررسی محدوده و موارد مشکوک ذخیره می‌شود.</li>
            <li>پس از پایان مدت نگهداری (پیش‌فرض {fa(365)} روز) مختصات خام پاک می‌شود و فقط وضعیت داخل/خارج محدوده و فاصله می‌ماند.</li>
            <li>سوابق حضور شما برای خودتان، مدیر محل و مدیر سیستم قابل مشاهده است.</li>
            <li>اگر GPS در دسترس نباشد یا دقت آن کم باشد، ثبت شما با علامت «نیازمند بررسی» ذخیره می‌شود.</li>
            <li>شناسهٔ دستگاه فقط برای تشخیص دستگاه‌های جدید یا مشترک استفاده می‌شود.</li>
          </ul>
        </div>
        <Button
          className="h-[52px] w-full rounded-2xl text-base"
          onClick={() => {
            saveAttConsent();
            setConsent(true);
          }}
        >
          متوجه شدم و موافقم
        </Button>
      </DialogContent>
    </Dialog>
  );

  return (
    <div>
      <PageHeader icon={UserCheck} title="حضور" subtitle="ثبت حضور و خروج با اسکن QR محل" />

      {query.isError && !d ? (
        <ErrorState message={query.error.message || 'اطلاعات حضور بارگذاری نشد.'} onRetry={() => void query.refetch()} />
      ) : !d ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <>
          {!d.enabled && (
            <div role="status" className="mb-4 flex items-start gap-2 rounded-2xl border border-warning/30 bg-warning-soft p-3 text-sm leading-6 text-warning">
              <Info aria-hidden className="mt-1 h-4 w-4 shrink-0" />
              <span>سامانهٔ حضور و غیاب غیرفعال است؛ مدیر سیستم باید آن را در تنظیمات روشن کند.</span>
            </div>
          )}

          {queued > 0 && (
            <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-warning/30 bg-warning-soft p-3 text-sm text-warning">
              <span className="flex items-center gap-2 font-semibold">
                <CloudOff aria-hidden className="h-4 w-4" /> {fa(queued)} ثبت آفلاین در صف ارسال
              </span>
              <Button type="button" variant="outline" className="h-[52px] rounded-2xl" disabled={syncing} onClick={() => void doSync(true)}>
                <RefreshCw aria-hidden className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} /> {syncing ? 'در حال ارسال…' : 'ارسال الان'}
              </Button>
            </div>
          )}

          <Card className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-caption text-muted-foreground">
                  {t?.weekdayName ?? ''} · {isoToJalali(t?.date)}
                </div>
                {open ? (
                  <>
                    <div className="mt-1 text-lg font-extrabold text-success">حاضر از {minuteLabel(tehranMinutes(Date.parse(open.checkInAt)))}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                      <span className="inline-flex items-center gap-1"><MapPin aria-hidden className="h-4 w-4" /> {open.locationName}{open.pointName ? ` · ${open.pointName}` : ''}</span>
                      <span>· {durationFa(open.elapsedMin)}</span>
                    </div>
                    {open.lateMin > 0 && <div className="mt-2"><Tag tone="warn">تأخیر {durationFa(open.lateMin)}</Tag></div>}
                  </>
                ) : t?.state === 'present' || t?.state === 'late' ? (
                  <>
                    <div className="mt-1 text-lg font-extrabold">{t.state === 'late' ? 'امروز با تأخیر حاضر شده‌اید' : 'امروز حاضر شده‌اید'}</div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-xs text-muted-foreground">
                      {t.workedMin > 0 && <Tag tone="ok">کارکرد {durationFa(t.workedMin)}</Tag>}
                      {t.lateMin > 0 && <Tag tone="warn">تأخیر {durationFa(t.lateMin)}</Tag>}
                      {t.earlyMin > 0 && <Tag tone="warn">ترک زودتر {durationFa(t.earlyMin)}</Tag>}
                    </div>
                  </>
                ) : t?.state === 'holiday' ? (
                  <div className="mt-1 text-lg font-extrabold">امروز تعطیل رسمی است</div>
                ) : t?.state === 'off' ? (
                  <div className="mt-1 text-lg font-extrabold">امروز روز تعطیل کاری شماست</div>
                ) : t?.state === 'absent' ? (
                  <div className="mt-1 text-lg font-extrabold text-warning">امروز هنوز حاضر نشده‌اید</div>
                ) : (
                  <div className="mt-1 text-lg font-extrabold">امروز ثبت حضوری ندارید</div>
                )}
              </div>
              <span aria-hidden className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${open ? 'bg-success-soft text-success' : 'bg-secondary text-primary'}`}>
                {open ? <LogOut className="h-6 w-6" /> : <UserCheck className="h-6 w-6" />}
              </span>
            </div>
          </Card>

          <button
            type="button"
            disabled={busy || !d.enabled}
            onClick={() => setScanOpen(true)}
            className="btn btn-primary btn-lg mt-4 flex min-h-[64px] w-full items-center justify-center gap-2 rounded-2xl text-lg disabled:opacity-50"
          >
            {open ? <LogOut aria-hidden className="h-6 w-6" /> : <UserCheck aria-hidden className="h-6 w-6" />}
            {open ? 'ثبت خروج' : 'ثبت حضور'}
          </button>
          <p className="mt-2 text-center text-xs leading-6 text-muted-foreground">
            QR روی پوستر محل را اسکن کنید؛ موقعیت خودکار گرفته و ثبت می‌شود. {d.settings.enforce ? 'خارج از محدودهٔ محل پذیرفته نمی‌شود.' : 'خارج از محدوده فقط علامت می‌خورد.'}
          </p>

          <SectionTitle title="آخرین ثبت‌ها" />
          {d.recent.length === 0 ? (
            <EmptyState icon={CalendarDays} title="هنوز ثبتی ندارید">با دکمهٔ «ثبت حضور» و اسکن QR محل شروع کنید.</EmptyState>
          ) : (
            <Card className="divide-y p-0">
              {d.recent.map(r => (
                <div key={r.id} className="flex items-start gap-3 px-4 py-3">
                  <span aria-hidden className={`mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl ${r.type === 'in' ? 'bg-success-soft text-success' : 'bg-secondary text-primary'}`}>
                    {r.type === 'in' ? <LogIn className="h-5 w-5" /> : <LogOut className="h-5 w-5" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="text-sm">{r.type === 'in' ? 'ورود' : 'خروج'}</b>
                      <span className="text-caption text-muted-foreground">{dateTimeFa(r.at)}</span>
                      <StatusBadge tone={toneOf(r.status)}>{r.statusLabel}</StatusBadge>
                    </div>
                    <div className="mt-0.5 text-caption text-muted-foreground">{r.locationName}{r.pointName ? ` · ${r.pointName}` : ''}</div>
                    {r.flagLabels.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {r.flagLabels.map(f => <Tag key={f} tone="warn">{f}</Tag>)}
                      </div>
                    )}
                    {r.note && <div className="mt-1 text-caption leading-6 text-muted-foreground">{r.note}</div>}
                  </div>
                  {r.canUndo && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-[52px] shrink-0 rounded-2xl"
                      disabled={undo.isPending}
                      onClick={() =>
                        ask({
                          title: 'برگرداندن این ثبت؟',
                          body: 'آخرین ثبت شما (تا ۲ دقیقه) برگردانده می‌شود. رکورد حذف نمی‌شود و در سوابق می‌ماند.',
                          confirm: 'برگردان',
                          danger: true,
                          onConfirm: () => undo.mutate(r.id),
                        })
                      }
                    >
                      <Undo2 aria-hidden className="h-4 w-4" /> اشتباه شد؟
                    </Button>
                  )}
                </div>
              ))}
            </Card>
          )}

          {m && (
            <>
              <SectionTitle title={`خلاصهٔ ${m.label}`} />
              <Card>
                {m.shiftName && <div className="mb-2 text-caption text-muted-foreground">شیفت: {m.shiftName}</div>}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <SummaryCell label="روزهای حاضر" value={`${fa(m.daysPresent)} روز`} tone="ok" />
                  <SummaryCell label="جمع ساعات کارکرد" value={durationFa(m.totalMin)} />
                  <SummaryCell label="غیبت" value={`${fa(m.daysAbsent)} روز`} tone={m.daysAbsent > 0 ? 'warn' : undefined} />
                  <SummaryCell label="تأخیر" value={m.lateDays > 0 ? `${fa(m.lateDays)} روز · ${durationFa(m.lateMin)}` : 'ندارد'} tone={m.lateDays > 0 ? 'warn' : undefined} />
                  <SummaryCell label="ترک زودتر" value={m.earlyDays > 0 ? `${fa(m.earlyDays)} روز · ${durationFa(m.earlyMin)}` : 'ندارد'} tone={m.earlyDays > 0 ? 'warn' : undefined} />
                  <SummaryCell label="بدون ثبت خروج" value={m.noCheckoutDays > 0 ? `${fa(m.noCheckoutDays)} روز` : 'ندارد'} tone={m.noCheckoutDays > 0 ? 'warn' : undefined} />
                  <SummaryCell label="تعطیل رسمی" value={`${fa(m.daysHoliday)} روز`} />
                  <SummaryCell label="روز غیرکاری" value={`${fa(m.daysOff)} روز`} />
                </div>
                {!m.shiftName && <p className="mt-3 text-caption leading-6 text-muted-foreground">برای شما شیفتی تعریف نشده است؛ روزهای حاضر و جمع ساعات بر اساس ثبت‌ها محاسبه شده و غیبت محاسبه نمی‌شود.</p>}
              </Card>
            </>
          )}
        </>
      )}

      {scanOpen && <CameraScanner onCode={c => void handleRaw(c)} onClose={() => setScanOpen(false)} />}

      {busy && (
        <div role="status" aria-live="polite" className="fixed inset-x-0 bottom-6 z-[85] flex justify-center px-4">
          <div className="flex items-center gap-2 rounded-2xl border border-border/80 bg-card px-4 py-3 text-sm font-semibold shadow-lg">
            <RefreshCw aria-hidden className="h-4 w-4 animate-spin text-primary" /> در حال گرفتن موقعیت و ثبت حضور…
          </div>
        </div>
      )}

      {outcome && <AttendanceResultView outcome={outcome} token={token} onClose={closeOutcome} />}

      {consentDialog}
      {dialog}
    </div>
  );
}

function SummaryCell({ label, value, tone }: { label: string; value: string; tone?: 'ok' | 'warn' }) {
  return (
    <div className="rounded-xl bg-muted/50 p-3">
      <div className="text-caption text-muted-foreground">{label}</div>
      <div className={`mt-0.5 text-sm font-bold ${tone === 'ok' ? 'text-success' : tone === 'warn' ? 'text-warning' : ''}`}>{value}</div>
    </div>
  );
}
