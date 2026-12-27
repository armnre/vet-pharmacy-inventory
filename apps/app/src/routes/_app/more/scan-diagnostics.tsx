import { createFileRoute } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Camera, CameraOff, CheckCircle2, ClipboardCopy, RefreshCw, Trash2, XCircle } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { BackHeader } from '../../../components/BackHeader';
import { Card, Row, Section } from '../../../components/ui-bits';
import { useConfirm } from '../../../components/useConfirm';
import { cameraErrorText, isInAppBrowser } from '../../../components/CameraScanner';
import { getScanLog, probeDecoders, probeWasm, type DecoderProbe, type ScanLogEntry, type WasmProbe } from '../../../components/qr-detector';
import { APP_VERSION, BUILD_COMMIT, BUILD_TIME, versionLine } from '../../../lib/version';
import { dateTimeFa, fa } from '../../../lib/jalali';

export const Route = createFileRoute('/_app/more/scan-diagnostics')({
  component: ScanDiagnostics,
});

type EnvInfo = {
  secure: boolean;
  mediaDevices: boolean;
  getUserMedia: boolean;
  cameras: { count: number; labels: string[] };
  permission: string;
  userAgent: string;
  inApp: boolean;
  standalone: boolean;
  barcodeDetector: { present: boolean; formats: string[] };
  serviceWorker: { supported: boolean; controlled: boolean; registrations: { scope: string; active: string; waiting: boolean; installing: boolean }[]; caches: { name: string; entries: number }[] };
};
type CspEvent = { at: string; directive: string; blocked: string; sample: string };
type CamInfo = { on: boolean; error: string; width: number; height: number; fps: number; caps: string[] };

const LAYER_NAMES: Record<string, string> = { native: 'BarcodeDetector مرورگر (native)', zxing: 'ZXing (wasm داخلی)', jsqr: 'jsQR (جاوااسکریپت خالص)' };
const PERMISSION_NAMES: Record<string, string> = { granted: 'مجاز', denied: 'رد شده', prompt: 'هنوز پرسیده نشده', unknown: 'نامشخص' };
const initialCam: CamInfo = { on: false, error: '', width: 0, height: 0, fps: 0, caps: [] };

function cspEvents(): CspEvent[] {
  try {
    return (window as unknown as { __vetCsp?: CspEvent[] }).__vetCsp ?? [];
  } catch {
    return [];
  }
}

async function collectEnv(): Promise<EnvInfo> {
  const md = navigator.mediaDevices;
  let cameras: MediaDeviceInfo[] = [];
  try {
    cameras = md?.enumerateDevices ? (await md.enumerateDevices()).filter(d => d.kind === 'videoinput') : [];
  } catch {
    cameras = [];
  }
  let permission = 'unknown';
  try {
    const st = await navigator.permissions?.query({ name: 'camera' as PermissionName });
    permission = st?.state ?? 'unknown';
  } catch {
    permission = 'unknown';
  }
  const Native = (globalThis as { BarcodeDetector?: { getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  let formats: string[] = [];
  if (Native?.getSupportedFormats) {
    try {
      formats = await Native.getSupportedFormats();
    } catch {
      formats = [];
    }
  }
  const supported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const sw: EnvInfo['serviceWorker'] = { supported, controlled: Boolean(supported && navigator.serviceWorker.controller), registrations: [], caches: [] };
  if (supported) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      sw.registrations = regs.map(r => ({ scope: r.scope, active: r.active?.state ?? '—', waiting: Boolean(r.waiting), installing: Boolean(r.installing) }));
    } catch {
      sw.registrations = [];
    }
  }
  if (typeof caches !== 'undefined') {
    try {
      const names = await caches.keys();
      sw.caches = await Promise.all(
        names.map(async name => {
          const cache = await caches.open(name);
          return { name, entries: (await cache.keys()).length };
        }),
      );
    } catch {
      sw.caches = [];
    }
  }
  return {
    secure: Boolean(window.isSecureContext),
    mediaDevices: Boolean(md),
    getUserMedia: Boolean(md?.getUserMedia),
    cameras: { count: cameras.length, labels: cameras.map(c => c.label || 'دوربین بدون نام') },
    permission,
    userAgent: navigator.userAgent,
    inApp: isInAppBrowser(),
    standalone: window.matchMedia?.('(display-mode: standalone)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone),
    barcodeDetector: { present: Boolean(Native), formats },
    serviceWorker: sw,
  };
}

function ScanDiagnostics() {
  const [dialog, ask] = useConfirm();
  const [env, setEnv] = useState<EnvInfo | null>(null);
  const [probe, setProbe] = useState<DecoderProbe | null>(null);
  const [wasm, setWasm] = useState<WasmProbe | null>(null);
  const [log, setLog] = useState<ScanLogEntry[]>([]);
  const [csp, setCsp] = useState<CspEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [cam, setCam] = useState<CamInfo>(initialCam);
  const [camError, setCamError] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fpsRef = useRef(0);

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const [e, p, w] = await Promise.all([collectEnv(), probeDecoders().catch(err => ({ results: [{ layer: 'jsqr' as const, ok: false, ms: 0, error: String(err?.message ?? err) }], forced: null, active: null, testCode: '' })), probeWasm()]);
      setEnv(e);
      setProbe(p);
      setWasm(w);
      setLog(getScanLog().slice(-20).reverse());
      setCsp(cspEvents());
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const stopCam = useCallback(() => {
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    fpsRef.current = 0;
    setCam(c => ({ ...c, on: false, fps: 0 }));
  }, []);

  useEffect(() => () => stopCam(), [stopCam]);

  const startCam = async () => {
    setCamError('');
    try {
      if (!window.isSecureContext) throw Object.assign(new Error('insecure'), { name: 'insecure' });
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('nomedia'), { name: 'nomedia' });
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } }).catch(e => {
        const name = (e as { name?: string })?.name ?? '';
        if (!/Overconstrained|ConstraintNotSatisfied|TypeError/i.test(name)) throw e;
        return navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      });
      streamRef.current = s;
      const v = videoRef.current;
      if (v) {
        v.srcObject = s;
        v.muted = true;
        v.setAttribute('playsinline', 'true');
        await v.play().catch(() => undefined);
      }
      const t = s.getVideoTracks()[0];
      const caps = (t?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean; focusMode?: string[]; zoom?: { min?: number; max?: number }; facingMode?: string[] };
      const lines: string[] = [];
      lines.push(`چراغ قوه (torch): ${caps.torch ? 'دارد' : 'ندارد'}`);
      lines.push(caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number' ? `بزرگ‌نمایی (zoom): ${fa(caps.zoom.min)} تا ${fa(caps.zoom.max)}` : 'بزرگ‌نمایی (zoom): ندارد');
      lines.push(`فوکوس پیوسته: ${caps.focusMode?.includes('continuous') ? 'دارد' : 'ندارد'}`);
      if (caps.facingMode?.length) lines.push(`جهت دوربین: ${caps.facingMode.join('، ')}`);
      const st = t?.getSettings?.() ?? {};
      setCam({ on: true, error: '', width: st.width ?? v?.videoWidth ?? 0, height: st.height ?? v?.videoHeight ?? 0, fps: 0, caps: lines });
      // frame-rate + resolution meter (requestVideoFrameCallback when the browser has it)
      const el = v as (HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }) | null;
      let frames = 0;
      let last = performance.now();
      let lastUi = 0;
      const tick = () => {
        if (!streamRef.current || !el) return;
        frames++;
        const now = performance.now();
        if (now - last >= 1000) {
          fpsRef.current = Math.round((frames * 1000) / (now - last));
          frames = 0;
          last = now;
          if (now - lastUi > 900) {
            lastUi = now;
            setCam(c => ({ ...c, fps: fpsRef.current, width: el.videoWidth || c.width, height: el.videoHeight || c.height }));
          }
        }
        if (typeof el.requestVideoFrameCallback === 'function') el.requestVideoFrameCallback(tick);
        else requestAnimationFrame(tick);
      };
      if (typeof el?.requestVideoFrameCallback === 'function') el.requestVideoFrameCallback(tick);
      else requestAnimationFrame(tick);
    } catch (e) {
      setCamError(cameraErrorText(e));
      setCam(initialCam);
    }
  };

  const clearAndReload = () => {
    ask({
      title: 'پاک‌سازی حافظهٔ نهان و بارگذاری مجدد',
      body: 'سرویس‌ورکر ثبت‌شده حذف و همهٔ کش‌های مرورگر برای این سایت پاک می‌شوند؛ سپس صفحه دوباره بارگذاری می‌شود. اگر فرمی در حال پر کردن است، اول آن را تمام کنید.',
      confirm: 'پاک‌سازی و بارگذاری',
      onConfirm: async () => {
        try {
          if ('serviceWorker' in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map(r => r.unregister()));
          }
          if (typeof caches !== 'undefined') {
            const names = await caches.keys();
            await Promise.all(names.map(n => caches.delete(n)));
          }
        } catch (e) {
          console.warn('clear cache failed', e);
        }
        window.location.reload();
      },
    });
  };

  const report = () => ({
    generatedAt: new Date().toISOString(),
    version: { app: APP_VERSION, commit: BUILD_COMMIT, builtAt: BUILD_TIME },
    env,
    decoders: probe,
    wasm,
    scanLog: log,
    csp,
    camera: cam,
  });

  const copyReport = async () => {
    const text = JSON.stringify(report(), null, 2);
    try {
      await navigator.clipboard.writeText(text);
      toast.success('گزارش کپی شد');
      return;
    } catch {
      /* clipboard blocked: try the older selection-based copy */
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) toast.success('گزارش کپی شد');
      else toast.error('کپی خودکار ممکن نشد؛ متن گزارش را از بخش «نمایش متن گزارش» بردارید.');
    } catch {
      toast.error('کپی خودکار ممکن نشد؛ متن گزارش را از بخش «نمایش متن گزارش» بردارید.');
    }
  };

  const ok = (v: boolean) => (v ? <CheckCircle2 className="h-5 w-5 text-success" aria-label="درست" /> : <XCircle className="h-5 w-5 text-destructive" aria-label="نادرست" />);
  const reportText = JSON.stringify(report(), null, 2);

  return (
    <div>
      <BackHeader
        title="عیب‌یابی اسکن"
        subtitle="وضعیت دوربین، خواننده‌های QR، CSP و نسخه"
        action={
          <>
            <Button type="button" className="h-[52px] rounded-2xl" onClick={() => void copyReport()}>
              <ClipboardCopy className="h-5 w-5" /> کپی گزارش
            </Button>
            <Button type="button" variant="outline" className="h-[52px] rounded-2xl" disabled={busy} onClick={() => void refresh()}>
              <RefreshCw className={`h-5 w-5 ${busy ? 'animate-spin' : ''}`} /> آزمون دوباره
            </Button>
          </>
        }
      />
      {dialog}

      <div className="space-y-3">
        <Section title="نسخه">
          <Card>
            <p className="text-sm font-semibold" dir="ltr">{versionLine()}</p>
            <p className="mt-1 text-xs leading-6 text-muted-foreground">
              این اطلاعات همراه گزارش کپی می‌شود. اگر پس از به‌روزرسانی سرور، شمارهٔ commit اینجا عوض نشده باشد، نسخهٔ جدید بارگذاری نشده است.
            </p>
          </Card>
        </Section>

        <Section title="خواننده‌های QR (خودآزمایی)">
          <Card>
            {!probe ? (
              <p className="text-sm text-muted-foreground">در حال آزمون خواننده‌ها…</p>
            ) : (
              <>
                <p className="mb-1 text-xs leading-6 text-muted-foreground">
                  برای هر لایه یک QR آزمایشی (همان کد نمونهٔ بسته) روی همین دستگاه ساخته و خوانده شد. لایه‌ای که موفق شود در اسکن واقعی استفاده می‌شود؛ بقیه به‌عنوان پشتیبان می‌مانند.
                  {probe.forced && <> · لایهٔ تحمیلی برای آزمون: <b>{LAYER_NAMES[probe.forced] ?? probe.forced}</b></>}
                </p>
                {probe.results.map(r => (
                  <Row key={r.layer} aside={<span className="tabular-nums">{r.ok ? `${fa(r.ms)} میلی‌ثانیه` : '—'}</span>}>
                    <div className="flex items-center gap-2">
                      {ok(r.ok)}
                      <div className="min-w-0">
                        <b className="block text-sm">{LAYER_NAMES[r.layer] ?? r.layer}</b>
                        <span className="block text-xs leading-5 text-muted-foreground">
                          {r.ok ? 'آماده و سالم' : r.missing ? r.error || 'در دسترس نیست' : `خطا: ${r.error || 'کد خوانده نشد'}`}
                          {probe.active === r.layer && ' · لایهٔ فعال'}
                        </span>
                      </div>
                    </div>
                  </Row>
                ))}
                <div className="mt-2 rounded-xl bg-muted/60 p-3 text-xs leading-6" dir="ltr">
                  <div>wasm: {wasm ? wasm.url : '…'}</div>
                  {wasm && (
                    <div>
                      HTTP {wasm.status ?? '—'} · {wasm.contentType || 'بدون Content-Type'} · {wasm.bytes !== null ? `${fa(wasm.bytes)} بایت` : '—'} · {wasm.ok && wasm.contentType.toLowerCase().includes('application/wasm') ? 'OK' : wasm.error ? `خطا: ${wasm.error}` : 'مشکل دارد'}
                    </div>
                  )}
                </div>
              </>
            )}
          </Card>
        </Section>

        <Section title="محیط مرورگر">
          <Card>
            {!env ? (
              <p className="text-sm text-muted-foreground">در حال بررسی محیط…</p>
            ) : (
              <>
                <Row aside={ok(env.secure)}><b className="text-sm">اتصال امن (isSecureContext)</b><span className="block text-xs text-muted-foreground">دوربین فقط روی https یا localhost کار می‌کند.</span></Row>
                <Row aside={ok(env.getUserMedia)}><b className="text-sm">دسترسی به دوربین (getUserMedia)</b><span className="block text-xs text-muted-foreground">{env.mediaDevices ? `${fa(env.cameras.count)} دوربین شناسایی شد` : 'navigator.mediaDevices موجود نیست'}</span></Row>
                <Row aside={<span className="font-semibold">{PERMISSION_NAMES[env.permission] ?? env.permission}</span>}><b className="text-sm">وضعیت اجازهٔ دوربین</b></Row>
                <Row aside={env.cameras.labels.length ? env.cameras.labels.join(' · ') : '—'}><b className="text-sm">نام دوربین‌ها</b></Row>
                <Row aside={env.inApp ? 'بله — احتمال مسدود بودن دوربین' : 'خیر'}><b className="text-sm">مرورگر داخل برنامه (تلگرام/ایتا/بله/اینستاگرام)</b></Row>
                <Row aside={env.standalone ? 'بله' : 'خیر'}><b className="text-sm">اجرا به‌صورت برنامهٔ نصب‌شده (PWA)</b></Row>
                <Row aside={ok(env.barcodeDetector.present)}><b className="text-sm">BarcodeDetector مرورگر</b><span className="block text-xs text-muted-foreground">{env.barcodeDetector.formats.length ? env.barcodeDetector.formats.join('، ') : 'پشتیبانی نمی‌شود'}</span></Row>
                <Row aside={env.serviceWorker.supported ? (env.serviceWorker.controlled ? 'فعال' : 'ثبت‌شده') : 'پشتیبانی نمی‌شود'}><b className="text-sm">سرویس‌ورکر (Service Worker)</b><span className="block text-xs leading-5 text-muted-foreground">{env.serviceWorker.registrations.length ? env.serviceWorker.registrations.map(r => `${r.scope} · ${r.active}${r.waiting ? ' · در انتظار' : ''}`).join(' | ') : 'ثبتی نیست'}</span></Row>
                <Row aside={`${fa(env.serviceWorker.caches.reduce((s, c) => s + c.entries, 0))} مورد`}><b className="text-sm">حافظهٔ نهان (Cache Storage)</b><span className="block text-xs leading-5 text-muted-foreground">{env.serviceWorker.caches.length ? env.serviceWorker.caches.map(c => `${c.name}: ${fa(c.entries)}`).join(' · ') : 'کشی ذخیره نشده'}</span></Row>
                <p className="mt-3 break-all text-xs leading-6 text-muted-foreground" dir="ltr">{env.userAgent}</p>
                <Button type="button" variant="outline" className="mt-3 h-[52px] w-full rounded-2xl" onClick={clearAndReload}>
                  <Trash2 className="h-5 w-5" /> پاک‌سازی حافظهٔ نهان و بارگذاری مجدد
                </Button>
              </>
            )}
          </Card>
        </Section>

        <Section title="دوربین آزمایشی">
          <Card>
            <div className={`overflow-hidden rounded-xl bg-black ${cam.on ? '' : 'hidden'}`}>
              <video ref={videoRef} playsInline muted className="h-48 w-full object-cover" />
            </div>
            {camError && <p role="alert" className="mb-2 rounded-xl bg-danger-soft p-3 text-sm leading-6 text-destructive">{camError}</p>}
            {cam.on && (
              <div className="mt-2 text-sm leading-7">
                <div>تصویر: <b dir="ltr">{fa(cam.width)}×{fa(cam.height)}</b> · نرخ فریم: <b>{fa(cam.fps)}</b> در ثانیه</div>
                {cam.caps.map((l, i) => (
                  <div key={i} className="text-xs text-muted-foreground">{l}</div>
                ))}
              </div>
            )}
            <div className="mt-3 flex gap-2">
              {cam.on ? (
                <Button type="button" variant="outline" className="h-[52px] flex-1 rounded-2xl" onClick={stopCam}>
                  <CameraOff className="h-5 w-5" /> توقف دوربین
                </Button>
              ) : (
                <Button type="button" className="h-[52px] flex-1 rounded-2xl" onClick={() => void startCam()}>
                  <Camera className="h-5 w-5" /> روشن کردن دوربین آزمایشی
                </Button>
              )}
            </div>
            <p className="mt-2 text-xs leading-6 text-muted-foreground">پیش‌نمایش زنده با درخواست اجازهٔ دوربین. تصویر جایی ذخیره یا ارسال نمی‌شود.</p>
          </Card>
        </Section>

        <Section title="رویدادهای CSP">
          <Card>
            {csp.length === 0 ? (
              <p className="text-sm text-muted-foreground">موردی ثبت نشده — هیچ درخواستی توسط Content-Security-Policy مسدود نشده است.</p>
            ) : (
              csp.map((c, i) => (
                <Row key={i} aside={<span className="text-xs">{dateTimeFa(c.at)}</span>}>
                  <b className="block text-sm" dir="ltr">{c.directive || '—'}</b>
                  <span className="block break-all text-xs text-muted-foreground" dir="ltr">{c.blocked || c.sample || '—'}</span>
                </Row>
              ))
            )}
          </Card>
        </Section>

        <Section title="خطاهای اخیر خواننده">
          <Card>
            {log.length === 0 ? (
              <p className="text-sm text-muted-foreground">خطایی ثبت نشده است.</p>
            ) : (
              log.map((l, i) => (
                <Row key={i} aside={<span className="text-xs">{dateTimeFa(new Date(l.at).toISOString())}</span>}>
                  <b className="block text-sm">{LAYER_NAMES[l.layer] ?? l.layer} · {l.kind === 'promote' ? 'جایگزین فعال شد' : l.phase === 'selftest' ? 'خودآزمایی' : 'هنگام اسکن'}</b>
                  <span className="block break-words text-xs leading-5 text-muted-foreground">{l.message}</span>
                </Row>
              ))
            )}
          </Card>
        </Section>

        <Section title="متن گزارش">
          <Card>
            <details>
              <summary className="cursor-pointer text-sm font-semibold">نمایش متن گزارش (JSON)</summary>
              <pre dir="ltr" className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-xl bg-muted p-3 text-[11px] leading-5">{reportText}</pre>
            </details>
          </Card>
        </Section>
      </div>
    </div>
  );
}
