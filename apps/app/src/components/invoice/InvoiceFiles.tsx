import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Camera, FileText, Paperclip, ScanText, X } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { pickFile, type PickedFile } from './files';

export function InvoiceFiles({ files, onChange, onScan, scanning, ocr }: { files: PickedFile[]; onChange: (f: PickedFile[]) => void; onScan: (f: PickedFile) => void; scanning: boolean; ocr: boolean }) {
  const cam = useRef<HTMLInputElement>(null);
  const any = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      const picked = await Promise.all([...list].slice(0, 5 - files.length).map(pickFile));
      onChange([...files, ...picked]);
      const firstImage = picked.find(p => p.isImage);
      if (ocr && firstImage && !files.length) onScan(firstImage);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      if (cam.current) cam.current.value = '';
      if (any.current) any.current.value = '';
    }
  };
  return (
    <div className="rounded-2xl border-[1.5px] border-dashed border-input bg-card p-3">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-11 flex-1 rounded-xl" disabled={busy || files.length >= 5} onClick={() => cam.current?.click()}><Camera className="h-4 w-4" /> عکس از فاکتور</Button>
        <Button type="button" variant="outline" className="h-11 flex-1 rounded-xl" disabled={busy || files.length >= 5} onClick={() => any.current?.click()}><Paperclip className="h-4 w-4" /> پیوست فایل</Button>
      </div>
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={e => add(e.target.files)} />
      <input ref={any} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple hidden onChange={e => add(e.target.files)} />
      <p className="mt-2 text-xs text-muted-foreground">{ocr ? 'با عکس فاکتور، اقلام خودکار خوانده و در جدول زیر پر می‌شوند؛ قبل از ثبت بررسی کنید.' : 'خواندن خودکار فعال نیست؛ فایل فقط پیوست می‌شود و اقلام را دستی وارد کنید.'} حداکثر ۵ فایل.</p>
      {files.length > 0 && (
        <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {files.map((f, i) => (
            <li key={i} className="relative overflow-hidden rounded-xl border bg-muted">
              {f.isImage ? <img src={f.data} alt={f.name} className="h-24 w-full object-cover" /> : <div className="flex h-24 items-center justify-center gap-1 text-xs"><FileText className="h-5 w-5" /> PDF</div>}
              <div className="flex items-center gap-1 p-1">
                <span className="min-w-0 flex-1 truncate text-[11px]">{f.name}</span>
                {ocr && f.isImage && <button type="button" aria-label="خواندن اقلام" disabled={scanning} onClick={() => onScan(f)} className="rounded-md p-1 text-primary disabled:opacity-40"><ScanText className="h-4 w-4" /></button>}
                <button type="button" aria-label="حذف" onClick={() => onChange(files.filter((_, k) => k !== i))} className="rounded-md p-1 text-destructive"><X className="h-4 w-4" /></button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
