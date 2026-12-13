import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';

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
        const { BarcodeDetector } = await import('barcode-detector/pure');
        const detector = new BarcodeDetector({ formats: ['qr_code'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        while (run) {
          try {
            const r = await detector.detect(video.current);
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
          await new Promise(r => setTimeout(r, 200));
        }
      } catch {
        toast.error('دسترسی به دوربین ممکن نشد؛ سریال را تایپ کنید');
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
