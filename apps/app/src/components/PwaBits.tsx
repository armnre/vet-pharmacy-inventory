import { useEffect, useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { Button } from '@project/components/ui/button';

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<unknown> };
const KEY = 'vet_install_dismissed';

function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function InstallPrompt() {
  const [show, setShow] = useState(false);
  const [ios, setIos] = useState(false);
  const [evt, setEvt] = useState<InstallEvent | null>(null);

  useEffect(() => {
    if (isStandalone() || localStorage.getItem(KEY)) return;
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    setIos(isIos);
    if (isIos) setShow(true);
    const h = (e: Event) => {
      e.preventDefault();
      setEvt(e as InstallEvent);
      setShow(true);
    };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);

  if (!show) return null;
  const close = () => {
    localStorage.setItem(KEY, '1');
    setShow(false);
  };
  const install = async () => {
    if (!evt) return;
    await evt.prompt();
    await evt.userChoice;
    close();
  };

  return (
    <div className="no-print fixed inset-x-3 bottom-[calc(88px+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md animate-in slide-in-from-bottom-4 rounded-3xl border bg-card p-4 shadow-xl">
      <div className="flex items-start gap-3">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground">
          <Download className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <b className="block text-[15px]">نصب برنامه روی گوشی</b>
          <p className="mt-0.5 text-[13px] leading-6 text-muted-foreground">
            {ios ? (
              <>
                دکمه <Share className="inline h-4 w-4" /> را بزنید و «Add to Home Screen» را انتخاب کنید.
              </>
            ) : (
              'دسترسی سریع‌تر، تمام‌صفحه و بدون نوار مرورگر.'
            )}
          </p>
          {evt && (
            <Button className="mt-3 h-11 w-full rounded-2xl" onClick={install}>
              نصب
            </Button>
          )}
        </div>
        <button onClick={close} aria-label="بستن" className="grid h-9 w-9 place-items-center rounded-xl text-muted-foreground">
          <X className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}

export function OfflineBanner() {
  const [off, setOff] = useState(false);
  useEffect(() => {
    const f = () => setOff(!navigator.onLine);
    f();
    window.addEventListener('online', f);
    window.addEventListener('offline', f);
    return () => {
      window.removeEventListener('online', f);
      window.removeEventListener('offline', f);
    };
  }, []);
  if (!off) return null;
  return (
    <div role="status" className="no-print flex items-center justify-center gap-2 bg-destructive px-4 py-2 text-[13px] font-semibold text-destructive-foreground">
      <WifiOff className="h-4 w-4" /> اتصال اینترنت قطع است؛ عملیات ثبت نمی‌شود.
    </div>
  );
}
