import { useEffect, useRef, useState } from 'react';
import { Camera, Flashlight, ImageUp, Keyboard, SwitchCamera, X } from 'lucide-react';
import { ReaderLoadError, createQrDetector, type Detector } from './qr-detector';

type Phase = 'starting' | 'loading' | 'scanning' | 'error';

/** Persian explanation for each way the camera or reader can fail. */
export function cameraErrorText(e: unknown): string {
  const name = (e as { name?: string })?.name ?? '';
  if (e instanceof ReaderLoadError) return 'خواننده QR بارگذاری نشد (اینترنت کند یا مسدود). صفحه را تازه کنید یا از عکس/ورود دستی استفاده کنید.';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'اجازه دوربین داده نشد. از تنظیمات مرورگر، دسترسی دوربین این سایت را روشن کنید.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'دوربینی روی این دستگاه پیدا نشد.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'دوربین در اختیار برنامه دیگری است. برنامه‌های دیگر را ببندید و دوباره امتحان کنید.';
  if (name === 'insecure') return 'دوربین فقط روی آدرس امن (https) کار می‌کند.';
  if (name === 'nomedia') return 'این مرورگر به دوربین دسترسی ندارد.';
  return 'دوربین باز نشد. دوباره امتحان کنید یا از عکس/ورود دستی استفاده کنید.';
}

/** Telegram, Eitaa, Bale, Instagram and similar in-app browsers often block the camera. */
export function isInAppBrowser(ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''): boolean {
  return /Telegram|Eitaa|Bale|Instagram|FBAN|FBAV|WhatsApp|Rubika|Soroush|; wv\)/i.test(ua);
}

const named = (name: string) => Object.assign(new Error(name), { name });

/** Full-screen camera that reads QR codes. In continuous mode it keeps scanning (ignoring quick repeats). */
export function CameraScanner({ onCode, onClose, continuous }: { onCode: (code: string) => void; onClose: () => void; continuous?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>('starting');
  const [error, setError] = useState('');
  const [last, setLast] = useState('');
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [torch, setTorch] = useState<boolean | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [manual, setManual] = useState(false);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const detectorRef = useRef<Detector | null>(null);
  const cb = useRef(onCode);
  cb.current = onCode;
  const close = useRef(onClose);
  close.current = onClose;
  const seen = useRef({ code: '', at: 0 });

  const emit = (code: string) => {
    const s = seen.current;
    if (code === s.code && Date.now() - s.at < 2500) return false;
    seen.current = { code, at: Date.now() };
    navigator.vibrate?.(60);
    setLast(code);
    cb.current(code);
    if (!continuous) close.current();
    return true;
  };
  const emitRef = useRef(emit);
  emitRef.current = emit;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let run = true;
    let paused = false;
    const onVis = () => { paused = document.hidden; };
    document.addEventListener('visibilitychange', onVis);
    setPhase('starting');
    setError('');
    (async () => {
      try {
        if (!window.isSecureContext) throw named('insecure');
        if (!navigator.mediaDevices?.getUserMedia) throw named('nomedia');
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } } });
        if (!run) return;
        const v = video.current!;
        v.srcObject = stream;
        v.muted = true;
        v.setAttribute('playsinline', 'true');
        await v.play().catch(() => undefined);
        const track = stream.getVideoTracks()[0];
        trackRef.current = track;
        const caps = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] };
        setTorch(caps.torch ? false : null);
        if (caps.focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => undefined);

        setPhase('loading');
        const detector = detectorRef.current ?? (await createQrDetector());
        detectorRef.current = detector;
        if (!run) return;
        setPhase('scanning');

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        let full = false;
        while (run) {
          if (!paused && v.readyState >= 2 && v.videoWidth) {
            const w = v.videoWidth, h = v.videoHeight;
            const side = full ? Math.min(w, h) : Math.min(w, h) * 0.75;
            const size = Math.min(720, Math.round(side));
            canvas.width = canvas.height = size;
            ctx.drawImage(v, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
            full = !full;
            try {
              const code = (await detector.detect(canvas))[0]?.rawValue?.trim();
              if (code && emitRef.current(code) && !continuous) return;
            } catch (e) {
              console.error('QR decode failed', e);
            }
          }
          await new Promise(r => setTimeout(r, 140));
        }
      } catch (e) {
        if (!run) return;
        console.error('Camera scanner failed', e);
        setError(cameraErrorText(e));
        setPhase('error');
      }
    })();
    return () => {
      run = false;
      document.removeEventListener('visibilitychange', onVis);
      stream?.getTracks().forEach(t => t.stop());
      trackRef.current = null;
    };
  }, [continuous, facing, attempt]);

  const toggleTorch = async () => {
    const t = trackRef.current;
    if (!t || torch === null) return;
    try {
      await t.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  };

  const fromPhoto = async (file?: File) => {
    if (!file) return;
    try {
      setError('');
      const det = detectorRef.current ?? (await createQrDetector());
      detectorRef.current = det;
      const bmp = await createImageBitmap(file);
      const code = (await det.detect(bmp))[0]?.rawValue?.trim();
      if (code) emit(code);
      else setError('در این عکس QR پیدا نشد. عکس را نزدیک‌تر و واضح‌تر بگیرید.');
    } catch (e) {
      setError(cameraErrorText(e));
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black" role="dialog" aria-label="اسکن QR">
      <video ref={video} playsInline muted autoPlay className="h-full w-full object-cover" />
      <div className="pointer-events-none absolute inset-0 grid place-items-center">
        <div className="h-64 w-64 rounded-3xl border-4 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,.45)]" />
      </div>
      <TopBar continuous={continuous} phase={phase} onClose={onClose} />
      {isInAppBrowser() && phase !== 'scanning' && (
        <p className="absolute inset-x-4 top-24 rounded-xl bg-amber-100 p-3 text-sm text-amber-950">برای اسکن، این صفحه را در Chrome یا Safari باز کنید؛ مرورگر داخل برنامه‌ها معمولاً دوربین را مسدود می‌کند.</p>
      )}
      {error && (
        <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-2xl bg-card p-4 text-card-foreground shadow-lg">
          <p className="text-sm leading-6">{error}</p>
          {phase === 'error' && (
            <button onClick={() => setAttempt(a => a + 1)} className="mt-3 h-12 w-full rounded-xl bg-primary font-semibold text-primary-foreground">تلاش دوباره</button>
          )}
        </div>
      )}
      {manual && <ManualEntry onSubmit={c => { setManual(false); emit(c); }} onCancel={() => setManual(false)} />}
      {last && !manual && (
        <div dir="ltr" className="absolute inset-x-0 bottom-32 mx-auto w-fit rounded-xl bg-white/90 px-4 py-2 font-mono text-black">{last}</div>
      )}
      <div className="absolute inset-x-0 bottom-0 flex justify-center gap-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <RoundBtn label="ورود دستی سریال" onClick={() => setManual(true)}><Keyboard /></RoundBtn>
        <label className="grid h-[52px] w-[52px] cursor-pointer place-items-center rounded-full bg-white/20 text-white" aria-label="اسکن از روی عکس">
          <ImageUp />
          <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={e => { void fromPhoto(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {torch !== null && <RoundBtn label="چراغ قوه" active={torch} onClick={() => void toggleTorch()}><Flashlight /></RoundBtn>}
        <RoundBtn label="تعویض دوربین" onClick={() => setFacing(f => (f === 'environment' ? 'user' : 'environment'))}><SwitchCamera /></RoundBtn>
      </div>
    </div>
  );
}

function TopBar({ continuous, phase, onClose }: { continuous?: boolean; phase: Phase; onClose: () => void }) {
  const text = phase === 'starting' ? 'در حال باز کردن دوربین…' : phase === 'loading' ? 'در حال آماده‌سازی اسکنر…' : phase === 'error' ? 'اسکن متوقف شد' : continuous ? 'اسکن پیوسته — QR بعدی را نشان دهید' : 'QR را داخل کادر بگیرید';
  return (
    <div className="absolute inset-x-0 top-0 flex items-center justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))] text-white">
      <span className="flex items-center gap-2 text-sm font-semibold" aria-live="polite"><Camera className="h-4 w-4" />{text}</span>
      <RoundBtn label="بستن دوربین" onClick={onClose}><X /></RoundBtn>
    </div>
  );
}

function RoundBtn({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-label={label} aria-pressed={active} className={`grid h-[52px] w-[52px] place-items-center rounded-full text-white ${active ? 'bg-amber-500' : 'bg-white/20'}`}>
      {children}
    </button>
  );
}

function ManualEntry({ onSubmit, onCancel }: { onSubmit: (code: string) => void; onCancel: () => void }) {
  const [v, setV] = useState('');
  return (
    <form
      onSubmit={e => { e.preventDefault(); if (v.trim()) onSubmit(v.trim()); }}
      className="absolute inset-x-4 bottom-28 rounded-2xl bg-card p-4 text-card-foreground shadow-lg"
    >
      <label className="text-sm font-semibold" htmlFor="manual-code">سریال یا کد را وارد کنید</label>
      <input id="manual-code" dir="ltr" autoFocus value={v} onChange={e => setV(e.target.value)} placeholder="P-12" className="mt-2 h-[52px] w-full rounded-xl border border-input bg-background px-3 font-mono" />
      <div className="mt-3 flex gap-2">
        <button type="submit" className="h-12 flex-1 rounded-xl bg-primary font-semibold text-primary-foreground">ثبت</button>
        <button type="button" onClick={onCancel} className="h-12 flex-1 rounded-xl border border-input">انصراف</button>
      </div>
    </form>
  );
}
