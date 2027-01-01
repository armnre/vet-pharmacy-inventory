import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { Loader2, UserCheck } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { clearToken, readToken } from '../lib/session';
import { hasAttConsent, prepareAttendanceScan, runAttendanceCheck, saveAttConsent, type ProofPayload, type RunOutcome } from '../lib/attendanceClient';
import { AttendanceResultView } from '../components/AttendanceResult';
import { ProofCapture } from '../components/attendance/ProofCapture';
import { AttendanceConsentDialog } from '../components/attendance/ConsentDialog';

/** Section H — link-style attendance QR codes (`/a/<code>`): registers the scan right away, or signs in first and comes back. */
export const Route = createFileRoute('/a/$code')({
  ssr: false,
  validateSearch: z.object({ t: z.string().optional() }),
  component: AttLink,
});

const AUTH_RE = /نشست|وارد شوید|حساب کاربری غیرفعال/;

type Pending = { raw: string; t?: string; pointName: string; locationName: string; required: boolean; actionLabel: string };

function AttLink() {
  const { code } = Route.useParams();
  const { t } = Route.useSearch();
  const nav = useNavigate();
  const [token] = useState(() => readToken());
  const [consent, setConsent] = useState(() => hasAttConsent());
  const [outcome, setOutcome] = useState<RunOutcome | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const ran = useRef(false);

  const run = useCallback(async () => {
    if (!token) return;
    setOutcome(null);
    setBusy(true);
    try {
      const prep = await prepareAttendanceScan(token, { raw: code, t: t || undefined });
      if (prep.kind !== 'ready') {
        setOutcome(prep);
        return;
      }
      setPending({
        raw: code,
        t: t || prep.t,
        pointName: prep.point.name,
        locationName: prep.point.locationName,
        required: prep.settings.proofRequired,
        actionLabel: prep.point.direction === 'out' ? 'ثبت خروج' : prep.point.direction === 'in' ? 'ثبت حضور' : 'ثبت حضور / خروج',
      });
    } finally {
      setBusy(false);
    }
  }, [token, code, t]);

  const submit = useCallback(
    async (proof: ProofPayload | undefined) => {
      if (!token || !pending) return;
      setBusy(true);
      try {
        const out = await runAttendanceCheck(token, { raw: pending.raw, t: pending.t, proof });
        setPending(null);
        setOutcome(out);
      } finally {
        setBusy(false);
      }
    },
    [token, pending],
  );

  useEffect(() => {
    if (!token) {
      try {
        sessionStorage.setItem('vet_next', `/a/${encodeURIComponent(code)}${t ? `?t=${encodeURIComponent(t)}` : ''}`);
      } catch {
        /* storage unavailable: sign in and scan the poster again */
      }
      nav({ to: '/login', replace: true });
      return;
    }
    if (!consent || ran.current) return;
    ran.current = true;
    void run();
  }, [token, consent, code, t, nav, run]);

  const authFailed = outcome && (outcome.kind === 'error' || outcome.kind === 'rejected') && AUTH_RE.test(outcome.message);

  if (outcome && !authFailed) {
    return <AttendanceResultView outcome={outcome} token={token} onClose={() => nav({ to: '/attendance', replace: true })} onRetry={() => void run()} />;
  }

  if (authFailed) {
    return (
      <div className="grid min-h-dvh place-items-center p-6">
        <div role="alert" className="w-full max-w-md rounded-3xl border border-border/80 bg-card p-6 text-center shadow-sm">
          <p className="text-sm font-semibold text-destructive">{outcome.message}</p>
          <Button
            className="mt-4 h-[52px] w-full rounded-2xl text-base"
            onClick={() => {
              clearToken();
              nav({ to: '/login', replace: true });
            }}
          >
            ورود دوباره
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div role="status" aria-live="polite" className="grid min-h-dvh place-items-center p-6 text-center">
        <div className="flex flex-col items-center gap-3">
          <span aria-hidden className="grid h-16 w-16 place-items-center rounded-3xl bg-secondary text-primary">
            <UserCheck className="h-8 w-8" />
          </span>
          <b className="flex items-center gap-2 text-base">
            <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> {pending ? 'عکس یا فیلم حضور' : 'در حال ثبت حضور…'}
          </b>
          <span className="text-caption text-muted-foreground">
            {pending ? `${pending.locationName}${pending.pointName ? ` · ${pending.pointName}` : ''}` : 'موقعیت مکانی گرفته می‌شود؛ لطفاً چند لحظه صبر کنید.'}
          </span>
        </div>
      </div>
      {!consent && <AttendanceConsentDialog open onAccept={() => { saveAttConsent(); setConsent(true); }} />}
      {pending && (
        <ProofCapture
          required={pending.required}
          pointName={pending.pointName}
          locationName={pending.locationName}
          actionLabel={pending.actionLabel}
          busy={busy}
          onCancel={() => {
            setPending(null);
            nav({ to: '/attendance', replace: true });
          }}
          onContinue={p => void submit(p)}
        />
      )}
    </>
  );
}
