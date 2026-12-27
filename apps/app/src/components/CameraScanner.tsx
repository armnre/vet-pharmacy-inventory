import { useEffect, useRef, useState } from 'react';
import { Camera, Flashlight, ImageUp, Keyboard, SwitchCamera, X } from 'lucide-react';
import { ReaderLoadError, createQrDetector, type Detector } from './qr-detector';

type Phase = 'starting' | 'loading' | 'scanning' | 'error';
type ZoomCap = { min: number; max: number; step: number };
type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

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

/** Camera stream: facingMode + ideal 1280×720 first; on OverconstrainedError retry with simpler constraints. */
async function openStream(facing: 'environment' | 'user'): Promise<MediaStream> {
  const md = navigator.mediaDevices;
  try {
    return await md.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  } catch (e) {
    const name = (e as { name?: string })?.name ?? '';
    if (!/Overconstrained|ConstraintNotSatisfied|TypeError/i.test(name)) throw e;
    try {
      return await md.getUserMedia({ audio: false, video: { facingMode: facing } });
    } catch (e2) {
      const n2 = (e2 as { name?: string })?.name ?? '';
      if (!/Overconstrained|ConstraintNotSatisfied/i.test(n2)) throw e2;
      return md.getUserMedia({ audio: false, video: true });
    }
  }
}

let audio: AudioContext | null = null;
/** Short confirmation tone after a successful read (best-effort; never blocks scanning). */
function beep() {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    audio ??= new Ctor();
    if (audio.state === 'suspended') void audio.resume();
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1100;
    gain.gain.value = 0.06;
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + 0.09);
  } catch (e) {
    console.debug('beep unavailable', e);
  }
}

/** Full-screen camera that reads QR codes. In continuous mode it keeps scanning (ignoring repeats within 1.5 s). */
export function CameraScanner({ onCode, onClose, continuous }: { onCode: (code: string) => void; onClose: () => void; continuous?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>('starting');
  const [error, setError] = useState('');
  const [scanMsg, setScanMsg] = useState('');
  const [hint, setHint] = useState('');
  const [last, setLast] = useState('');
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [torch, setTorch] = useState<boolean | null>(null);
  const [zoomCap, setZoomCap] = useState<ZoomCap | null>(null);
  const [zoom, setZoom] = useState(1);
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
    if (code === s.code && Date.now() - s.at < 1500) return false;
    seen.current = { code, at: Date.now() };
    navigator.vibrate?.(60);
    beep();
    setLast(code);
    cb.current(code);
    if (!continuous) close.current();
    return true;
  };
  const emitRef = useRef(emit);
  emitRef.current = emit;

  useEffect(() => {
    let run = true;
    let paused = document.hidden;
    let stream: MediaStream | null = null;
    let timer = 0;
    let rafId = 0;
    let rafEl: VideoWithFrameCallback | null = null;
    let cleanupLoop: () => void = () => undefined;
    const stopStream = () => {
      stream?.getTracks().forEach(t => t.stop());
      stream = null;
      trackRef.current = null;
      if (video.current) video.current.srcObject = null;
    };
    const onVis = () => {
      paused = document.hidden;
      if (paused) stopStream();
      else if (run) setAttempt(a => a + 1);
    };
    document.addEventListener('visibilitychange', onVis);
    setPhase('starting');
    setError('');
    setScanMsg('');
    setHint('');
    setTorch(null);
    setZoomCap(null);
    (async () => {
      try {
        if (!window.isSecureContext) throw named('insecure');
        if (!navigator.mediaDevices?.getUserMedia) throw named('nomedia');
        stream = await openStream(facing);
        if (!run) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        const v = video.current!;
        v.srcObject = stream;
        v.muted = true;
        v.setAttribute('playsinline', 'true');
        await v.play().catch(() => undefined);
        const track = stream.getVideoTracks()[0];
        trackRef.current = track;
        const caps = (track?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean; focusMode?: string[]; zoom?: Partial<ZoomCap> };
        setTorch(caps.torch ? false : null);
        if (caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number' && caps.zoom.max > caps.zoom.min) {
          setZoomCap({ min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step && caps.zoom.step > 0 ? caps.zoom.step : 0.1 });
          const s = track.getSettings?.() as { zoom?: number } | undefined;
          setZoom(typeof s?.zoom === 'number' ? s.zoom : caps.zoom.min);
        } else {
          setZoomCap(null);
        }
        if (caps.focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => undefined);

        setPhase('loading');
        const detector = detectorRef.current ?? (await createQrDetector());
        detectorRef.current = detector;
        if (!run) return;
        setPhase('scanning');

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        const tiny = document.createElement('canvas');
        tiny.width = tiny.height = 16;
        const tctx = tiny.getContext('2d', { willReadFrequently: true })!;
        let stopped = false;
        let busy = false;
        let lastDecode = 0;
        let lastRead = Date.now();
        let lastBright = 0;
        let bright = 128;
        let lastHint = '';
        const setHintOnce = (h: string) => {
          if (h !== lastHint) {
            lastHint = h;
            setHint(h);
          }
        };

        const decodeOnce = async () => {
          if (busy || stopped || paused || !run) return;
          const el = video.current;
          if (!el || el.readyState < 2 || !el.videoWidth) return;
          const t = performance.now();
          if (t - lastDecode < 90) return;
          lastDecode = t;
          busy = true;
          try {
            const w = el.videoWidth;
            const h = el.videoHeight;
            const side = Math.min(w, h) * 0.7;
            const size = Math.max(1, Math.min(800, Math.round(side)));
            canvas.width = canvas.height = size;
            ctx.drawImage(el, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
            if (t - lastBright > 400) {
              lastBright = t;
              tctx.drawImage(canvas, 0, 0, 16, 16);
              const px = tctx.getImageData(0, 0, 16, 16).data;
              let sum = 0;
              for (let i = 0; i < px.length; i += 4) sum += px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
              bright = sum / (px.length / 4);
            }
            const code = (await detector.detect(canvas))[0]?.rawValue?.trim();
            if (code) {
              lastRead = Date.now();
              setHintOnce('');
              if (emitRef.current(code) && !continuous) {
                stopped = true;
                return;
              }
            }
            const stall = Date.now() - lastRead;
            if (!code && stall > 1500 && bright < 55) setHintOnce('نور بیشتر');
            else if (!code && stall > 3500) setHintOnce(Math.floor((stall - 3500) / 3000) % 2 === 0 ? 'کمی نزدیک‌تر بگیرید' : 'کمی دورتر بگیرید تا کل کد داخل کادر باشد');
            else if (stall <= 1500) setHintOnce('');
          } catch (e) {
            console.warn('QR decode failed', e);
            setScanMsg('خواندن کد ممکن نشد؛ از «اسکن از روی عکس» یا «ورود دستی» استفاده کنید.');
          } finally {
            busy = false;
          }
        };

        const el = video.current!;
        if (typeof el.requestVideoFrameCallback === 'function') {
          rafEl = el;
          const onFrame = () => {
            if (stopped || !run) return;
            void decodeOnce().finally(() => {
              if (!stopped && run && rafEl) rafId = rafEl.requestVideoFrameCallback!(onFrame);
            });
          };
          rafId = el.requestVideoFrameCallback(onFrame);
        } else {
          timer = window.setInterval(() => void decodeOnce(), 100);
        }
        cleanupLoop = () => {
          stopped = true;
          if (timer) window.clearInterval(timer);
          if (rafId && rafEl?.cancelVideoFrameCallback) rafEl.cancelVideoFrameCallback(rafId);
        };
      } catch (e) {
        if (!run) return;
        console.error('Camera scanner failed', e);
        setError(cameraErrorText(e));
        setPhase('error');
      }
    })();
    return () => {
      run = false;
      cleanupLoop();
      document.removeEventListener('visibilitychange', onVis);
      stopStream();
    };
  }, [continuous, facing, attempt]);

  const toggleTorch = async () => {
    const t = trackRef.current;
    if (!t || torch === null) return;
    try {
      await t.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch (e) {
      console.warn('torch failed', e);
      setTorch(null);
    }
  };

  const applyZoom = async (v: number) => {
    setZoom(v);
    try {
      await trackRef.current?.applyConstraints({ advanced: [{ zoom: v } as MediaTrackConstraintSet] });
    } catch (e) {
      console.warn('zoom failed', e);
      setZoomCap(null);
    }
  };

  const fromPhoto = async (file?: File) => {
    if (!file) return;
    try {
      setError('');
      setScanMsg('');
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
        <div className="relative">
          <div className="h-64 w-64 rounded-3xl border-4 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,.45)]" />
          {hint && phase === 'scanning' && (
            <p role="status" className="absolute inset-x-0 -bottom-12 mx-auto w-fit rounded-full bg-black/75 px-4 py-1.5 text-center text-sm font-semibold text-white">
              {hint}
            </p>
          )}
        </div>
      </div>
      <TopBar continuous={continuous} phase={phase} onClose={onClose} />
      <div className="absolute inset-x-4 top-20 space-y-2">
        {isInAppBrowser() && (
          <p className="rounded-xl bg-amber-100 p-3 text-sm leading-6 text-amber-950">برای اسکن، این صفحه را در Chrome یا Safari باز کنید؛ مرورگر داخل برنامه‌ها (تلگرام، ایتا، بله، اینستاگرام) معمولاً دوربین را مسدود می‌کند. اسکن از روی عکس و ورود دستی همچنان کار می‌کند.</p>
        )}
        {scanMsg && phase === 'scanning' && (
          <p role="status" className="rounded-xl bg-amber-100 p-3 text-sm leading-6 text-amber-950">{scanMsg}</p>
        )}
      </div>
      {error && (
        <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-2xl bg-card p-4 text-card-foreground shadow-lg" role="alert">
          <p className="text-sm leading-6">{error}</p>
          <button onClick={() => setAttempt(a => a + 1)} className="mt-3 h-[52px] w-full rounded-xl bg-primary font-semibold text-primary-foreground">تلاش دوباره</button>
        </div>
      )}
      {manual && <ManualEntry onSubmit={c => { setManual(false); emit(c); }} onCancel={() => setManual(false)} />}
      {last && !manual && (
        <div dir="ltr" className="absolute inset-x-0 bottom-40 mx-auto w-fit rounded-xl bg-white/90 px-4 py-2 font-mono text-black">{last}</div>
      )}
      {zoomCap && phase === 'scanning' && (
        <div className="absolute inset-x-0 bottom-24 flex h-[52px] items-center gap-3 px-6" dir="ltr">
          <input
            type="range"
            aria-label="بزرگ‌نمایی دوربین"
            min={zoomCap.min}
            max={zoomCap.max}
            step={zoomCap.step}
            value={zoom}
            onChange={e => void applyZoom(Number(e.target.value))}
            className="h-[52px] w-full accent-white"
          />
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 flex justify-center gap-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <RoundBtn label="ورود دستی سریال و کد کنترلی" onClick={() => setManual(true)}><Keyboard /></RoundBtn>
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
    <button type="button" onClick={onClick} aria-label={label} aria-pressed={active} className={`grid h-[52px] w-[52px] place-items-center rounded-full text-white ${active ? 'bg-amber-500' : 'bg-white/20'}`}>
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
      <label className="text-sm font-semibold" htmlFor="manual-code">سریال + کد کنترلی (مثل P-12-K7QX) یا کد QR</label>
      <input id="manual-code" dir="ltr" autoFocus value={v} onChange={e => setV(e.target.value)} placeholder="P-12-K7QX" className="mt-2 h-[52px] w-full rounded-xl border border-input bg-background px-3 font-mono" />
      <div className="mt-3 flex gap-2">
        <button type="submit" className="h-[52px] flex-1 rounded-xl bg-primary font-semibold text-primary-foreground">ثبت</button>
        <button type="button" onClick={onCancel} className="h-[52px] flex-1 rounded-xl border border-input">انصراف</button>
      </div>
    </form>
  );
}
