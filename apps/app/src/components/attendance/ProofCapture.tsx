import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, FileImage, ShieldCheck, Square, Trash2, Video } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { fa } from '../../lib/jalali';
import type { ProofPayload } from '../../lib/attendanceClient';

const PHOTO_MAX_CHARS = 2_000_000;
const VIDEO_MAX_BYTES = 8 * 1024 * 1024;
const VIDEO_MAX_SEC = 8;
const VIDEO_RE = /^video\/(webm|mp4|quicktime)$/;

type Props = {
  required: boolean;
  pointName: string;
  locationName: string;
  /** Shown as the pending action (ورود / خروج). */
  actionLabel: string;
  busy: boolean;
  onCancel: () => void;
  onContinue: (proof: ProofPayload | undefined) => void;
};

const pickMime = () => ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(t => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) ?? '';

/**
 * Photo/video proof step of an attendance scan (employer requirement #3): the server combines the
 * QR (what), the geofence position (where) and this proof (who/when) to deter buddy punching.
 * A photo is captured from the camera (or compressed from a file) as a JPEG data URL; a video is
 * recorded for at most 8 seconds (or picked from a file). Without a camera the file picker still works.
 */
export function ProofCapture({ required, pointName, locationName, actionLabel, busy, onCancel, onContinue }: Props) {
  const [mode, setMode] = useState<'choose' | 'photo' | 'video'>('choose');
  const [camReady, setCamReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [sec, setSec] = useState(0);
  const [error, setError] = useState('');
  const [proof, setProof] = useState<ProofPayload | null>(null);
  const liveRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const alive = useRef(true);

  const stopStream = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const r = recRef.current;
    recRef.current = null;
    if (r && r.state !== 'inactive') {
      try {
        r.onstop = null;
        r.stop();
      } catch {
        /* already stopped */
      }
    }
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stopStream();
    };
  }, [stopStream]);

  useEffect(() => {
    if (mode === 'choose' || !camReady) return;
    const v = liveRef.current;
    const s = streamRef.current;
    if (v && s) {
      v.srcObject = s;
      void v.play().catch(() => undefined);
    }
  }, [mode, camReady]);

  const openCamera = async (target: 'photo' | 'video') => {
    setError('');
    setProof(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMode(target);
      setError('این مرورگر به دوربین دسترسی ندارد؛ از «انتخاب فایل» استفاده کنید.');
      return;
    }
    stopStream();
    setCamReady(false);
    setMode(target);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      if (!alive.current) {
        s.getTracks().forEach(t => t.stop());
        return;
      }
      streamRef.current = s;
      setCamReady(true);
    } catch {
      if (alive.current) setError('اجازهٔ دوربین داده نشد؛ از «انتخاب فایل» استفاده کنید یا اجازهٔ دوربین را در مرورگر فعال کنید.');
    }
  };

  const backToChoose = () => {
    stopStream();
    setCamReady(false);
    setRecording(false);
    setMode('choose');
    setError('');
  };

  const takePhoto = () => {
    const v = liveRef.current;
    if (!v || !v.videoWidth) {
      setError('تصویر دوربین آماده نیست؛ چند لحظه صبر کنید و دوباره تلاش کنید.');
      return;
    }
    const w = Math.min(960, v.videoWidth);
    const h = Math.max(1, Math.round((v.videoHeight / v.videoWidth) * w));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) {
      setError('پردازش عکس ممکن نشد؛ دوباره تلاش کنید.');
      return;
    }
    ctx.drawImage(v, 0, 0, w, h);
    const data = c.toDataURL('image/jpeg', 0.75);
    if (data.length > PHOTO_MAX_CHARS) {
      setError('حجم عکس زیاد است؛ دوباره عکس بگیرید.');
      return;
    }
    stopStream();
    setCamReady(false);
    setMode('choose');
    setError('');
    setProof({ kind: 'photo', data });
  };

  const startRec = () => {
    const s = streamRef.current;
    if (!s || typeof MediaRecorder === 'undefined') {
      setError('ضبط فیلم در این مرورگر ممکن نیست؛ از «گرفتن عکس» یا «انتخاب فایل» استفاده کنید.');
      return;
    }
    let r: MediaRecorder;
    try {
      const type = pickMime();
      r = new MediaRecorder(s, { mimeType: type || undefined, videoBitsPerSecond: 700_000 });
    } catch {
      setError('ضبط فیلم در این مرورگر ممکن نیست؛ از «گرفتن عکس» یا «انتخاب فایل» استفاده کنید.');
      return;
    }
    setError('');
    chunksRef.current = [];
    const began = Date.now();
    r.ondataavailable = e => {
      if (e.data.size) chunksRef.current.push(e.data);
    };
    r.onstop = () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setRecording(false);
      stopStream();
      setCamReady(false);
      if (!alive.current) return;
      const mime = (r.mimeType || 'video/webm').split(';')[0];
      const blob = new Blob(chunksRef.current, { type: mime });
      const dur = Math.max(1, Math.round((Date.now() - began) / 1000));
      if (blob.size > VIDEO_MAX_BYTES) {
        setError('حجم فیلم زیاد است؛ فیلم کوتاه‌تری بگیرید.');
        setMode('choose');
        return;
      }
      const fr = new FileReader();
      fr.onload = () => {
        if (alive.current && typeof fr.result === 'string') {
          setProof({ kind: 'video', data: fr.result, durationSec: dur });
          setMode('choose');
        }
      };
      fr.onerror = () => setError('خواندن فیلم ممکن نشد؛ دوباره تلاش کنید.');
      fr.readAsDataURL(blob);
    };
    recRef.current = r;
    r.start(500);
    setSec(0);
    setRecording(true);
    timerRef.current = setInterval(() => {
      const n = Math.min(VIDEO_MAX_SEC, Math.round((Date.now() - began) / 1000));
      setSec(n);
      if (n >= VIDEO_MAX_SEC && recRef.current?.state === 'recording') {
        try {
          recRef.current.stop();
        } catch {
          /* already stopped */
        }
      }
    }, 250);
  };

  const stopRec = () => {
    if (recRef.current?.state === 'recording') {
      try {
        recRef.current.stop();
      } catch {
        /* already stopped */
      }
    }
  };

  const onFile = (f: File | null | undefined) => {
    if (!f) return;
    setError('');
    if (f.type.startsWith('image/')) {
      if (f.size > 12 * 1024 * 1024) {
        setError('حجم عکس زیاد است؛ عکس کوچک‌تری انتخاب کنید.');
        return;
      }
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const nw = img.naturalWidth || 960;
        const nh = img.naturalHeight || 720;
        const w = Math.min(960, nw);
        const h = Math.max(1, Math.round((nh / nw) * w));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) {
          setError('پردازش عکس ممکن نشد؛ دوباره تلاش کنید.');
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const data = c.toDataURL('image/jpeg', 0.75);
        if (data.length > PHOTO_MAX_CHARS) {
          setError('حجم عکس زیاد است؛ عکس کوچک‌تری انتخاب کنید.');
          return;
        }
        stopStream();
        setCamReady(false);
        setMode('choose');
        setProof({ kind: 'photo', data });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        setError('فایل عکس خوانده نشد.');
      };
      img.src = url;
      return;
    }
    if (f.type.startsWith('video/')) {
      if (!VIDEO_RE.test(f.type)) {
        setError('فرمت فیلم پشتیبانی نمی‌شود؛ WebM یا MP4 انتخاب کنید.');
        return;
      }
      if (f.size > VIDEO_MAX_BYTES) {
        setError('حجم فیلم زیاد است؛ فیلم کوتاه‌تری انتخاب کنید.');
        return;
      }
      const fr = new FileReader();
      fr.onload = () => {
        if (alive.current && typeof fr.result === 'string') {
          stopStream();
          setCamReady(false);
          setMode('choose');
          setProof({ kind: 'video', data: fr.result });
        }
      };
      fr.onerror = () => setError('فایل فیلم خوانده نشد.');
      fr.readAsDataURL(f);
      return;
    }
    setError('فقط فایل عکس یا فیلم قابل انتخاب است.');
  };

  const fileButton = (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,video/webm,video/mp4,video/quicktime"
        className="hidden"
        aria-label="انتخاب عکس یا فیلم از فایل"
        onChange={e => {
          const f = e.target.files?.[0];
          onFile(f);
          e.target.value = '';
        }}
      />
      <Button type="button" variant="outline" className="min-h-[52px] flex-1 rounded-2xl" onClick={() => fileRef.current?.click()}>
        <FileImage aria-hidden className="h-4 w-4" /> انتخاب فایل
      </Button>
    </>
  );

  const errorBox = error ? (
    <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm leading-6 text-destructive">
      {error}
    </p>
  ) : null;

  return (
    <Dialog
      open
      onOpenChange={v => {
        if (!v && !busy) {
          stopStream();
          onCancel();
        }
      }}
    >
      <DialogContent
        dir="rtl"
        className="max-h-[94dvh] w-[94%] max-w-md overflow-y-auto rounded-3xl"
        onEscapeKeyDown={e => {
          if (busy) e.preventDefault();
        }}
        onPointerDownOutside={e => {
          if (busy) e.preventDefault();
        }}
      >
        <DialogHeader className="text-right sm:text-right">
          <DialogTitle className="text-right">عکس یا فیلم {actionLabel === 'ثبت خروج' ? 'خروج' : 'حضور'}</DialogTitle>
        </DialogHeader>
        <p className="text-sm leading-7 text-muted-foreground">
          محل: <b className="text-foreground">{locationName}</b>
          {pointName ? ` · ${pointName}` : ''}
          <br />
          {required ? 'ارسال عکس یا فیلم الزامی است؛ بدون آن ثبت انجام نمی‌شود.' : 'ارسال عکس یا فیلم اختیاری است؛ برای جلوگیری از تقلب توصیه می‌شود.'}
        </p>

        {proof ? (
          <div className="space-y-2.5">
            {proof.kind === 'photo' ? (
              <img src={proof.data} alt="پیش‌نمایش عکس حضور" className="max-h-64 w-full rounded-2xl border bg-black object-contain" />
            ) : (
              <video src={proof.data} controls playsInline className="max-h-64 w-full rounded-2xl border bg-black" />
            )}
            <Button className="h-[52px] w-full rounded-2xl text-base" disabled={busy} onClick={() => onContinue(proof)}>
              {busy ? 'در حال ثبت…' : 'تایید و ثبت'}
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="min-h-[52px] flex-1 rounded-2xl" disabled={busy} onClick={() => { setProof(null); setError(''); }}>
                <Trash2 aria-hidden className="h-4 w-4" /> حذف و تکرار
              </Button>
              {!required && (
                <Button type="button" variant="outline" className="min-h-[52px] flex-1 rounded-2xl" disabled={busy} onClick={() => onContinue(undefined)}>
                  بدون عکس ادامه
                </Button>
              )}
            </div>
          </div>
        ) : mode === 'choose' ? (
          <div className="space-y-2.5">
            {errorBox}
            <Button className="min-h-[52px] w-full rounded-2xl text-base" onClick={() => void openCamera('photo')}>
              <Camera aria-hidden className="h-5 w-5" /> گرفتن عکس
            </Button>
            <Button variant="outline" className="min-h-[52px] w-full rounded-2xl text-base" onClick={() => void openCamera('video')}>
              <Video aria-hidden className="h-5 w-5" /> ضبط فیلم (حداکثر {fa(VIDEO_MAX_SEC)} ثانیه)
            </Button>
            <div className="flex gap-2">{fileButton}</div>
            {!required && (
              <Button variant="ghost" className="min-h-[52px] w-full rounded-2xl text-muted-foreground" disabled={busy} onClick={() => onContinue(undefined)}>
                بدون عکس ادامه
              </Button>
            )}
            <Button type="button" variant="ghost" className="min-h-[52px] w-full rounded-2xl" disabled={busy} onClick={() => { stopStream(); onCancel(); }}>
              انصراف
            </Button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="relative">
              <video
                ref={liveRef}
                playsInline
                muted
                className={`aspect-video w-full rounded-2xl bg-black object-cover ${camReady ? '' : 'hidden'}`}
              />
              {!camReady && (
                <div role="status" className="grid aspect-video w-full place-items-center rounded-2xl border bg-muted text-sm text-muted-foreground">
                  {error ? 'دوربین در دسترس نیست' : 'در حال روشن‌شدن دوربین…'}
                </div>
              )}
              {mode === 'video' && recording && (
                <span role="status" className="absolute left-3 top-3 rounded-full bg-black/70 px-2.5 py-1 text-xs font-bold text-white">
                  {fa(sec)} / {fa(VIDEO_MAX_SEC)} ثانیه
                </span>
              )}
            </div>
            {errorBox}
            {mode === 'photo' ? (
              camReady ? (
                <Button className="min-h-[52px] w-full rounded-2xl text-base" onClick={takePhoto}>
                  <Camera aria-hidden className="h-5 w-5" /> گرفتن عکس
                </Button>
              ) : (
                <div className="flex gap-2">{fileButton}</div>
              )
            ) : recording ? (
              <Button variant="destructive" className="min-h-[52px] w-full rounded-2xl text-base" onClick={stopRec}>
                <Square aria-hidden className="h-5 w-5" /> پایان ضبط
              </Button>
            ) : camReady ? (
              <Button className="min-h-[52px] w-full rounded-2xl text-base" onClick={startRec}>
                <Video aria-hidden className="h-5 w-5" /> شروع ضبط (حداکثر {fa(VIDEO_MAX_SEC)} ثانیه)
              </Button>
            ) : (
              <div className="flex gap-2">{fileButton}</div>
            )}
            {!recording && (
              <Button type="button" variant="ghost" className="min-h-[52px] w-full rounded-2xl" onClick={backToChoose}>
                بازگشت
              </Button>
            )}
            {required && (
              <p className="flex items-center gap-1.5 text-caption text-muted-foreground">
                <ShieldCheck aria-hidden className="h-4 w-4 text-primary" /> بدون عکس یا فیلم، ثبت انجام نمی‌شود.
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
