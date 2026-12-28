import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { FileText, Minus, Paperclip, Plus, Send, X } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { createRequest } from '../../lib/requests.functions';
import { getCatalog } from '../../lib/ops.functions';
import { useSession } from '../../lib/session';
import { fa, normDigits } from '../../lib/jalali';
import { FormField } from '../ds';
import { pickFile, type PickedFile } from '../invoice/files';
import { Card } from '../ui-bits';

const field = 'h-[52px] w-full rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 border-input bg-card px-3';

export function NewRequestForm({ sources }: { sources: { id: string; name: string; isParent: boolean }[] }) {
  const { q } = useSession();
  const qc = useQueryClient();
  const catalog = useQuery({ queryKey: ['items', 'catalog'], queryFn: () => getCatalog({ data: { token: q.token } }) });
  const def = sources.find(s => s.isParent)?.id ?? sources[0]?.id ?? '';
  const [to, setTo] = useState(def);
  const [itemId, setItemId] = useState('');
  const [qty, setQty] = useState('1');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<PickedFile[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const n = Number(normDigits(qty));
  const qtyOk = Number.isInteger(n) && n > 0 && n <= 1000;
  const drugs = (catalog.data ?? []).filter(it => it.active);
  const picked = catalog.data?.find(it => it.id === itemId);
  const create = useMutation({
    mutationFn: () => createRequest({ data: { ...q, toLocationId: to || def, itemId, quantity: n, note, files } }),
    onSuccess: r => {
      toast.success(`درخواست #${r.no} ثبت شد.`);
      setItemId('');
      setQty('1');
      setNote('');
      setFiles([]);
      return qc.invalidateQueries({ queryKey: ['requests'] });
    },
    onError: e => toast.error(e.message),
  });
  const add = async (list: FileList | null) => {
    try {
      const pickedFiles = await Promise.all([...(list ?? [])].slice(0, 3 - files.length).map(pickFile));
      setFiles([...files, ...pickedFiles]);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      if (input.current) input.current.value = '';
    }
  };
  const bump = (d: 1 | -1) => setQty(String(Math.min(1000, Math.max(1, (qtyOk ? n : 1) + d))));
  if (!sources.length) return <Card className="text-sm text-muted-foreground">برای این محل انبار تامین‌کننده‌ای تعریف نشده است. از بخش محل‌ها «والد» یا «انبار مرکزی» را مشخص کنید.</Card>;
  return (
    <Card className="space-y-3">
      <div>
        <b className="text-base">درخواست دارو از انبار</b>
        <p className="mt-0.5 text-xs text-muted-foreground">هر درخواست برای یک دارو است؛ برای داروی دیگر درخواست جداگانه بفرستید. بعد از ثبت، انبار درخواست را تأیید و جعبه را آماده می‌کند.</p>
      </div>
      <FormField label="درخواست از" required>
        {p => (
          <select {...p} className={field} value={to || def} onChange={e => setTo(e.target.value)}>
            {sources.map(s => <option key={s.id} value={s.id}>{s.name}{s.isParent ? ' (انبار والد)' : ''}</option>)}
          </select>
        )}
      </FormField>
      <FormField label="دارو" required hint={picked ? [picked.category, picked.unit].filter(Boolean).join(' · ') || undefined : undefined}>
        {p => (
          <select {...p} className={field} value={itemId} onChange={e => setItemId(e.target.value)}>
            <option value="">انتخاب دارو…</option>
            {drugs.map(it => <option key={it.id} value={it.id}>{it.name}</option>)}
          </select>
        )}
      </FormField>
      <FormField label="تعداد" required error={qty && !qtyOk ? 'تعداد بین ۱ تا ۱۰۰۰' : undefined}>
        {p => (
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" className="h-[52px] w-[52px] shrink-0 rounded-2xl p-0" aria-label="کاهش تعداد" disabled={!qtyOk || n <= 1} onClick={() => bump(-1)}><Minus className="h-5 w-5" /></Button>
            <Input {...p} className={`h-[52px] flex-1 rounded-2xl text-center text-lg font-bold ${qty && !qtyOk ? 'border-destructive' : ''}`} inputMode="numeric" value={qty} onChange={e => setQty(e.target.value)} />
            <Button type="button" variant="outline" className="h-[52px] w-[52px] shrink-0 rounded-2xl p-0" aria-label="افزایش تعداد" disabled={!qtyOk || n >= 1000} onClick={() => bump(1)}><Plus className="h-5 w-5" /></Button>
          </div>
        )}
      </FormField>
      <FormField label="توضیح یا علت درخواست">
        {p => <Input {...p} className="h-[52px] rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30" value={note} onChange={e => setNote(e.target.value)} placeholder="اختیاری" />}
      </FormField>
      <div className="space-y-2">
        <Button type="button" variant="outline" className="h-[52px] w-full rounded-2xl" disabled={files.length >= 3} onClick={() => input.current?.click()}>
          <Paperclip className="h-4 w-4" /> پیوست نسخه (عکس یا PDF، حداکثر ۳ فایل)
        </Button>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple hidden onChange={e => add(e.target.files)} />
        {files.length > 0 ? (
          <ul className="space-y-1">
            {files.map((f, i) => (
              <li key={i} className="flex items-center gap-2 rounded-xl bg-muted px-2 py-1 text-xs">
                <FileText className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1 truncate">{f.name}</span>
                <button type="button" aria-label={`حذف ${f.name}`} className="grid h-11 w-11 place-items-center text-destructive" onClick={() => setFiles(files.filter((_, k) => k !== i))}><X className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">پیوست نسخه اختیاری است.</p>
        )}
      </div>
      <Button className="h-[52px] w-full rounded-2xl text-base" disabled={!itemId || !qtyOk || create.isPending} onClick={() => create.mutate()}>
        <Send className="h-5 w-5" /> {create.isPending ? 'در حال ارسال…' : `ارسال درخواست${picked && qtyOk ? ` (${fa(n)} بسته)` : ''}`}
      </Button>
    </Card>
  );
}
