import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { Loader2, UserCheck } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { clearToken, readToken } from '../lib/session';
import { runAttendanceCheck, type RunOutcome } from '../lib/attendanceClient';
import { AttendanceResultView } from '../components/AttendanceResult';

/** Section H — link-style attendance QR codes (`/a/<code>`): registers the scan right away, or signs in first and comes back. */
export const Route = createFileRoute('/a/$code')({
  ssr: false,
  validateSearch: z.object({ t: z.string().optional() }),
  component: AttLink,
});

const AUTH_RE = /نشست|وارد شوید|حساب کاربری غیرفعال/;

function AttLink() {
  const { code } = Route.useParams();
  const { t } = Route.useSearch();
  const nav = useNavigate();
  const [token] = useState(() => readToken());
  const [outcome, setOutcome] = useState<RunOutcome | null>(null);
  const ran = useRef(false);

  const run = useCallback(async () => {
    if (!token) return;
    setOutcome(null);
    const out = await runAttendanceCheck(token, { raw: code, t: t || undefined });
    setOutcome(out);
  }, [token, code, t]);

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
    if (ran.current) return;
    ran.current = true;
    void run();
  }, [token, code, t, nav, run]);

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
    <div role="status" aria-live="polite" className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="flex flex-col items-center gap-3">
        <span aria-hidden className="grid h-16 w-16 place-items-center rounded-3xl bg-secondary text-primary">
          <UserCheck className="h-8 w-8" />
        </span>
        <b className="flex items-center gap-2 text-base">
          <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> در حال ثبت حضور…
        </b>
        <span className="text-caption text-muted-foreground">موقعیت مکانی گرفته می‌شود؛ لطفاً چند لحظه صبر کنید.</span>
      </div>
    </div>
  );
}
