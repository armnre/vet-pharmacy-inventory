import { useEffect, useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, CloudOff, LogIn, LogOut, RotateCw, Undo2, X, XCircle, type LucideIcon } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { ATT_PROOF_NAMES, minuteLabel, tehranMinutes } from '../lib/attendance';
import { undoAttendance } from '../lib/attendance.functions';
import type { RunOutcome } from '../lib/attendanceClient';
import { fa } from '../lib/jalali';
import { Tag } from './ui-bits';
import { useConfirm } from './useConfirm';

type Tone = 'ok' | 'warn' | 'bad' | 'info';
const CIRCLE: Record<Tone, string> = {
  ok: 'bg-success-soft text-success',
  warn: 'bg-warning-soft text-warning',
  bad: 'bg-danger-soft text-destructive',
  info: 'bg-secondary text-secondary-foreground',
};
const TITLE: Record<Tone, string> = {
  ok: 'text-success',
  warn: 'text-warning',
  bad: 'text-destructive',
  info: 'text-foreground',
};

function vibrate(tone: Tone, undone: boolean) {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    if (undone) navigator.vibrate(40);
    else if (tone === 'ok') navigator.vibrate(90);
    else if (tone === 'warn') navigator.vibrate([70, 50, 70]);
    else if (tone === 'bad') navigator.vibrate([120, 60, 120]);
  } catch {
    /* vibration is best-effort */
  }
}

/** Full-width scan result: icon + colour + text + vibration, with «اشتباه شد؟» undo inside two minutes. */
export function AttendanceResultView({
  outcome,
  token,
  onClose,
  onRetry,
  closeLabel = 'باشه',
}: {
  outcome: RunOutcome;
  token: string;
  onClose: () => void;
  onRetry?: () => void;
  closeLabel?: string;
}) {
  const qc = useQueryClient();
  const [dialog, ask] = useConfirm();
  const [undone, setUndone] = useState(false);
  const titleId = useId();

  useEffect(() => {
    setUndone(false);
  }, [outcome]);

  const undo = useMutation({
    mutationFn: (eventId: string) => undoAttendance({ data: { token, eventId } }),
    onSuccess: r => {
      setUndone(true);
      toast.success(r.undone === 'in' ? 'ثبت حضور برگردانده شد' : 'ثبت خروج برگردانده شد');
      return qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: e => toast.error(e.message),
  });

  let tone: Tone;
  let Icon: LucideIcon;
  let title: string;
  let message: string;
  let detail = '';
  let flags: string[] = [];
  let canUndo = false;
  let eventId = '';

  if (outcome.kind === 'done') {
    const r = outcome.result;
    eventId = r.eventId;
    flags = r.flagLabels;
    if (undone) {
      tone = 'info';
      Icon = Undo2;
      title = 'ثبت برگردانده شد';
      message = 'این ثبت برگردانده شد؛ اگر اشتباه بوده همین حالا دوباره اسکن کنید.';
    } else if (r.duplicate) {
      tone = 'info';
      Icon = CheckCircle2;
      title = r.statusLabel || 'تکراری';
      message = r.message;
    } else if (r.status === 'ok') {
      tone = 'ok';
      Icon = r.type === 'in' ? LogIn : LogOut;
      title = r.statusLabel || 'ثبت شد';
      message = r.message;
      canUndo = r.canUndo;
    } else {
      tone = 'warn';
      Icon = AlertTriangle;
      title = r.statusLabel || 'ثبت شد — نیازمند بررسی';
      message = r.message;
      canUndo = r.canUndo;
    }
    if (!undone) {
      const parts = [`ساعت ${minuteLabel(tehranMinutes(Date.parse(r.at)))}`];
      if (r.point.locationName) parts.push(`${r.point.locationName}${r.point.name ? ` — ${r.point.name}` : ''}`);
      if (r.distance != null) parts.push(`فاصله از مرکز: ${fa(Math.round(r.distance))} متر`);
      if (r.proofKind) parts.push(`${ATT_PROOF_NAMES[r.proofKind] ?? 'مدرک'} ثبت شد`);
      detail = parts.join(' · ');
    }
  } else if (outcome.kind === 'queued') {
    tone = 'info';
    Icon = CloudOff;
    title = 'ذخیره برای ارسال آفلاین';
    message = outcome.message;
  } else if (outcome.kind === 'rejected') {
    tone = 'bad';
    Icon = XCircle;
    title = 'ثبت انجام نشد';
    message = outcome.message;
  } else {
    tone = 'bad';
    Icon = XCircle;
    title = 'خطا';
    message = outcome.message;
  }

  useEffect(() => {
    vibrate(tone, undone);
  }, [tone, undone, outcome]);

  return (
    <div className="fixed inset-0 z-[90] overflow-y-auto bg-background/95 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex min-h-full items-center justify-center p-4">
        <div className="relative w-full max-w-md rounded-3xl border border-border/80 bg-card p-6 text-center shadow-xl">
          <button
            type="button"
            aria-label="بستن"
            onClick={onClose}
            className="absolute left-3 top-3 grid h-11 w-11 place-items-center rounded-xl text-muted-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X aria-hidden className="h-5 w-5" />
          </button>
          <span aria-hidden className={`mx-auto mt-2 grid h-24 w-24 place-items-center rounded-full ${CIRCLE[tone]}`}>
            <Icon className="h-12 w-12" />
          </span>
          <h2 id={titleId} className={`mt-4 text-xl font-extrabold leading-8 ${TITLE[tone]}`}>
            {title}
          </h2>
          <p className="mt-2 text-sm leading-7 text-foreground/90">{message}</p>
          {detail && <p className="mt-2 text-xs leading-6 text-muted-foreground">{detail}</p>}
          {flags.length > 0 && tone !== 'ok' && (
            <div className="mt-3 flex flex-wrap justify-center gap-1.5">
              {flags.map(f => (
                <Tag key={f} tone="warn">
                  {f}
                </Tag>
              ))}
            </div>
          )}
          {undone && (
            <p className="mt-2 text-xs font-semibold text-muted-foreground">رکورد حذف نشد؛ برگرداندن در سوابق ثبت شده است.</p>
          )}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row">
            {outcome.kind === 'done' && canUndo && !undone && (
              <Button
                type="button"
                variant="outline"
                className="h-[52px] flex-1 rounded-2xl text-base"
                disabled={undo.isPending}
                onClick={() =>
                  ask({
                    title: 'برگرداندن این ثبت؟',
                    body: 'آخرین ثبت شما (تا ۲ دقیقه) برگردانده می‌شود. رکورد حذف نمی‌شود و در سوابق می‌ماند.',
                    confirm: 'برگردان',
                    danger: true,
                    onConfirm: () => undo.mutate(eventId),
                  })
                }
              >
                <Undo2 aria-hidden className="h-5 w-5" /> اشتباه شد؟
              </Button>
            )}
            {(outcome.kind === 'rejected' || outcome.kind === 'error') && onRetry && (
              <Button type="button" className="h-[52px] flex-1 rounded-2xl text-base" onClick={onRetry}>
                <RotateCw aria-hidden className="h-5 w-5" /> تلاش دوباره
              </Button>
            )}
            <Button
              type="button"
              variant={outcome.kind === 'done' && canUndo && !undone ? 'outline' : 'default'}
              className="h-[52px] flex-1 rounded-2xl text-base"
              onClick={onClose}
            >
              {closeLabel}
            </Button>
          </div>
        </div>
      </div>
      {dialog}
    </div>
  );
}
