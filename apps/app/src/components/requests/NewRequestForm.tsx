import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { FileText, Paperclip, X } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { createRequest } from '../../lib/requests.functions';
import { getCatalog } from '../../lib/ops.functions';
import { useSession } from '../../lib/session';
import { normDigits } from '../../lib/jalali';
import { pickFile, type PickedFile } from '../invoice/files';
import { Card } from '../ui-bits';

const field = 'h-[52px] w-full rounded-2xl border-[1.5px] border-input bg-card px-3';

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
  const qn = Number(normDigits(qty));
  const create = useMutation({
    mutationFn: () => createRequest({ data: { ...q, toLocationId: to || def, itemId, quantity: qn, note, files } }),
    onSuccess: r => {
      toast.success(`درخواست #${r.no} ثبت شد`);
      setItemId(''); setQty('1'); setNote(''); setFiles([]);
      return qc.invalidateQueries({ queryKey: ['requests'] });
    },
    onError: e => toast.error(e.message),
  });
  const add = async (list: FileList | null) => {
    try {
      const picked = await Promise.all([...(list ?? [])].slice(0, 3 - files.length).map(pickFile));
      setFiles([...files, ...picked]);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      if (input.current) input.current.value = '';
    }
  };
  if (!sources.length) return <Card className="text-sm text-muted-foreground">برای این محل انبار تامین‌کننده‌ای تعریف نشده است. از بخش محل‌ها «والد» یا «انبار مرکزی» را مشخص کنید.</Card>;
  return (
    <Card className="space-y-2">
      <b>درخواست دارو از انبار</b>
      <label className="block text-xs text-muted-foreground">درخواست از</label>
      <select className={field} value={to || def} onChange={e => setTo(e.target.value)}>
        {sources.map(s => <option key={s.id} value={s.id}>{s.name}{s.isParent ? ' (انبار والد)' : ''}</option>)}
      </select>
      <select className={field} value={itemId} onChange={e => setItemId(e.target.value)}>
        <option value="">انتخاب دارو…</option>
        {catalog.data?.filter(i => i.active).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
      </select>
      <Input className="h-[52px] rounded-2xl border-[1.5px]" inputMode="numeric" value={qty} onChange={e => setQty(e.target.value)} placeholder="تعداد بسته" />
      {qty && !(qn > 0) && <p className="text-sm text-destructive">تعداد را درست وارد کنید</p>}
      <Input className="h-[52px] rounded-2xl border-[1.5px]" value={note} onChange={e => setNote(e.target.value)} placeholder="توضیح / علت درخواست (اختیاری)" />
      <Button type="button" variant="outline" className="h-11 w-full rounded-xl" disabled={files.length >= 3} onClick={() => input.current?.click()}><Paperclip className="h-4 w-4" /> پیوست نسخه (عکس یا PDF، اختیاری)</Button>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple hidden onChange={e => add(e.target.files)} />
      {files.length > 0 && (
        <ul className="space-y-1">
          {files.map((f, i) => (
            <li key={i} className="flex items-center gap-2 rounded-xl bg-muted px-2 py-1 text-xs">
              <FileText className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1 truncate">{f.name}</span>
              <button type="button" aria-label="حذف" className="p-1 text-destructive" onClick={() => setFiles(files.filter((_, k) => k !== i))}><X className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}
      <Button className="h-[52px] w-full rounded-2xl" disabled={!itemId || !(qn > 0) || create.isPending} onClick={() => create.mutate()}>ارسال درخواست</Button>
    </Card>
  );
}
