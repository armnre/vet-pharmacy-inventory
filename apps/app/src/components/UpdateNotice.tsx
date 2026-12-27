import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@project/components/ui/button';

/**
 * A7 — «نسخهٔ جدید آماده است». The service worker calls skipWaiting + clients.claim, so a freshly activated
 * worker takes over and fires controllerchange. Never reloads by itself (a scan or form may be in progress).
 */
export function UpdateNotice() {
  const [ready, setReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    if (!navigator.serviceWorker.controller) return; // first visit: claim() is not an update
    const on = () => setReady(true);
    navigator.serviceWorker.addEventListener('controllerchange', on);
    return () => navigator.serviceWorker.removeEventListener('controllerchange', on);
  }, []);
  if (!ready || dismissed) return null;
  return (
    <div role="status" className="no-print fixed inset-x-3 bottom-24 z-[70] mx-auto flex max-w-md items-center justify-between gap-2 rounded-2xl border border-primary/30 bg-card p-3 text-card-foreground shadow-lg lg:bottom-6">
      <span className="text-sm font-semibold">نسخهٔ جدید آماده است</span>
      <div className="flex shrink-0 gap-2">
        <Button type="button" size="sm" className="h-[52px] rounded-xl px-4" onClick={() => window.location.reload()}>
          <RefreshCw className="h-4 w-4" /> بارگذاری
        </Button>
        <Button type="button" size="sm" variant="outline" className="h-[52px] rounded-xl px-4" onClick={() => setDismissed(true)}>
          بعداً
        </Button>
      </div>
    </div>
  );
}
