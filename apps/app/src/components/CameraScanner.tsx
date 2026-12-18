import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { createQrDetector } from './qr-detector';

/** Full-screen camera that reads QR codes. In continuous mode it keeps scanning (ignoring repeats). */
export function CameraScanner({ onCode, onClose, continuous }: { onCode: (code: string) => void; onClose: () => void; continuous?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [last, setLast] = useState('');
  const cb = useRef(onCode);
  cb.current = onCode;
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let run = true;
    let lastCode = '';
    let lastAt = 0;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          toast.error('این مرورگر به دوربین دسترسی ندارد. سایت را با Chrome یا Safari باز کنید (نه داخل تلگرام/ایتا/بله)');
          close.current();
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      } catch {
        toast.error('اجازه دوربین داده نشد؛ از تنظیمات مرورگر اجازه دوربین را بدهید یا سریال را تایپ کنید');
        close.current();
        return;
      }
      try {
        const detector = await createQrDetector();
        if (!video.current) return;
        const v = video.current;
        v.srcObject = stream;
        v.setAttribute('playsinline', 'true');
        await v.play().catch(() => undefined);
        if (v.readyState < 2) await new Promise(r => v.addEventListener('loadeddata', r, { once: true }));
        const track = stream.getVideoTracks()[0];
        try {
          // Continuous autofocus where the phone supports it; ignored elsewhere.
          await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] });
        } catch {
          /* not supported */
        }
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        let full = false;
        while (run) {
          try {
            // Read the centre square of the frame, scaled down: small, sharp frames decode far more reliably on phones.
            const w = v.videoWidth, h = v.videoHeight;
            if (!w || !h) throw new Error('no frame');
            const side = full ? Math.min(w, h) : Math.min(w, h) * 0.75;
            const size = Math.min(720, Math.round(side));
            canvas.width = canvas.height = size;
            ctx.drawImage(v, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
            full = !full;
            const r = await detector.detect(canvas);
            const code = r[0]?.rawValue;
            if (code && (code !== lastCode || Date.now() - lastAt > 2500)) {
              lastCode = code;
              lastAt = Date.now();
              navigator.vibrate?.(60);
              setLast(code);
              cb.current(code);
              if (!continuous) {
                close.current();
                return;
              }
            }
          } catch {
            /* frame not ready */
          }
          await new Promise(r => setTimeout(r, 120));
        }
      } catch (e) {
        console.error('QR reader failed to start', e);
        toast.error('خواننده QR بالا نیامد؛ صفحه را یک بار تازه کنید یا سریال را تایپ کنید');
        close.current();
      }
    })();
    return () => {
      run = false;
      stream?.getTracks().forEach(t => t.stop());
    };
  }, [continuous]);

  return (
    <div className="fixed inset-0 z-[80] bg-black">
      <video ref={video} playsInline muted className="h-full w-full object-cover" />
      <div className="pointer-events-none absolute inset-0 grid place-items-center">
        <div className="h-64 w-64 rounded-3xl border-4 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,.45)]" />
      </div>
      <div className="absolute inset-x-0 top-0 flex items-center justify-between p-4 pt-[max(1rem,env(safe-area-inset-top))] text-white">
        <span className="text-sm font-semibold">{continuous ? 'اسکن پیوسته — QR بعدی را نشان دهید' : 'QR را داخل کادر بگیرید'}</span>
        <button onClick={onClose} aria-label="بستن دوربین" className="grid h-12 w-12 place-items-center rounded-full bg-white/20">
          <X />
        </button>
      </div>
      {last && (
        <div dir="ltr" className="absolute inset-x-0 bottom-10 mx-auto w-fit rounded-xl bg-white/90 px-4 py-2 font-mono text-black">
          {last}
        </div>
      )}
    </div>
  );
}
