import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { readToken } from '../lib/session';

/** A5 — link-style QR codes point here (`/q/<code>`): continue to the scan page, or sign in first. */
export const Route = createFileRoute('/q/$code')({
  ssr: false,
  component: QrLink,
});

function QrLink() {
  const { code } = Route.useParams();
  const nav = useNavigate();
  useEffect(() => {
    if (readToken()) {
      nav({ to: '/scan', search: { code }, replace: true });
    } else {
      try {
        sessionStorage.setItem('vet_next', `/scan?code=${encodeURIComponent(code)}`);
      } catch {
        /* storage unavailable: sign in and open the code manually */
      }
      nav({ to: '/login', replace: true });
    }
  }, [code, nav]);
  return (
    <div role="status" className="grid min-h-dvh place-items-center p-6 text-center text-sm text-muted-foreground">
      در حال باز کردن کد…
    </div>
  );
}
