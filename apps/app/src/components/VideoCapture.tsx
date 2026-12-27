import { useEffect, useRef, useState } from 'react';
import { Circle, Square, Trash2, Video } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { fa } from '../lib/jalali';

export type RecordedVideo = { blob: Blob; durationSec: number; name: string };

const pickType = () => ['video/mp4', 'video/webm;codecs=vp8', 'video/webm'].find(t => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) ?? '';

/** Short, low-bitrate (≈720p) video from the back camera; stops by itself at `maxSec`. */
export function VideoCapture({ maxSec, value, onChange, required = false }: { maxSec: number; value: RecordedVideo | null; onChange: (v: RecordedVideo | null) => void; required?: boolean }) {
  const live = useRef<HTMLVideoElement>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const [sec, setSec] = useState(0);
  const [on, setOn] = useState(false);
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');

  useEffect(() => {
    if (!value) {
      setUrl('');
      return;
    }
    const u = URL.createObjectURL(value.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [value]);
  useEffect(() => () => stream.current?.getTracks().forEach(t => t.stop()), []);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setSec(s => s + 1), 1000);
    return () => clearInterval(t);
  }, [on]);
  useEffect(() => {
    if (on && sec >= maxSec) stop();
  }, [sec, on, maxSec]);

  const start = async () => {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return setError('این مرورگر ضبط فیلم ندارد؛ با Chrome یا Safari باز کنید');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      stream.current = s;
      if (live.current) {
        live.current.srcObject = s;
        await live.current.play();
      }
      const type = pickType();
      const r = new MediaRecorder(s, { mimeType: type || undefined, videoBitsPerSecond: 1_200_000 });
      const chunks: Blob[] = [];
      const began = Date.now();
      r.ondataavailable = e => e.data.size && chunks.push(e.data);
      r.onstop = () => {
        s.getTracks().forEach(t => t.stop());
        const mime = (r.mimeType || 'video/webm').split(';')[0];
        onChange({ blob: new Blob(chunks, { type: mime }), durationSec: Math.round((Date.now() - began) / 1000), name: `usage-${Date.now()}.${mime.includes('mp4') ? 'mp4' : 'webm'}` });
      };
      rec.current = r;
      r.start(1000);
      setSec(0);
      setOn(true);
    } catch {
      setError('اجازهٔ دوربین داده نشد');
    }
  };
  const stop = () => {
    setOn(false);
    if (rec.current?.state === 'recording') rec.current.stop();
  };

  return (
    <div className="space-y-2 rounded-2xl border border-border/70 bg-card shadow-sm p-3">
      <div className="flex items-center gap-2 text-sm font-semibold"><Video className="h-4 w-4" /> فیلم مصرف ({required ? 'اجباری' : 'اختیاری'})</div>
      <p className="text-xs leading-6 text-muted-foreground">از باز کردن، ریختن یا مصرف دارو فیلم کوتاه بگیرید؛ حداکثر {fa(maxSec)} ثانیه، بدون صدا.{required ? ' با تنظیم فعلی، ثبت مصرف بدون فیلم ممکن نیست.' : ''} فیلم فقط برای کنترل مصرف نگهداری و پس از مدت مشخص پاک می‌شود.</p>
      <video ref={live} playsInline muted className={on ? 'aspect-video w-full rounded-xl bg-black object-cover' : 'hidden'} />
      {value && !on && url && <video src={url} controls playsInline className="aspect-video w-full rounded-xl bg-black" />}
      {error && <p className="text-xs font-semibold text-destructive">{error}</p>}
      <div className="flex gap-2">
        {on ? (
          <Button type="button" variant="destructive" className="h-12 flex-1 rounded-2xl" onClick={stop}><Square className="h-4 w-4" /> توقف ({fa(sec)}/{fa(maxSec)})</Button>
        ) : (
          <Button type="button" variant="outline" className="h-12 flex-1 rounded-2xl" onClick={start}><Circle className="h-4 w-4 text-destructive" /> {value ? 'ضبط دوباره' : 'شروع ضبط'}</Button>
        )}
        {value && !on && <Button type="button" variant="outline" className="h-12 rounded-2xl text-destructive" onClick={() => onChange(null)} aria-label="حذف فیلم"><Trash2 className="h-4 w-4" /></Button>}
      </div>
    </div>
  );
}
