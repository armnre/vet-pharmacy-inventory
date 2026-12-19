import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { FileText, Paperclip, Plus, X } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { createRequest } from '../../lib/requests.functions';
import { getCatalog } from '../../lib/ops.functions';
import { useSession } from '../../lib/session';
import { fa, normDigits } from '../../lib/jalali';
import { FormField, Stepper } from '../ds';
import { StepNav } from '../StepNav';
import { pickFile, type PickedFile } from '../invoice/files';
import { Card } from '../ui-bits';

const field = 'h-[52px] w-full rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 border-input bg-card px-3';

export function NewRequestForm({ sources }: { sources: { id: string; name: string; isParent: boolean }[] }) {
  const { q } = useSession();
  const qc = useQueryClient();
  const catalog = useQuery({ queryKey: ['items', 'catalog'], queryFn: () => getCatalog({ data: { token: q.token } }) });
  const def = sources.find(s => s.isParent)?.id ?? sources[0]?.id ?? '';
  const [to, setTo] = useState(def);
  const [lines, setLines] = useState<{ itemId: string; qty: string }[]>([{ itemId: '', qty: '1' }]);
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [step, setStep] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const parsed = lines.map(l => ({ itemId: l.itemId, quantity: Number(normDigits(l.qty)) }));
  const linesOk = parsed.every(l => l.itemId && l.quantity > 0 && l.quantity <= 1000);
  const setLine = (i: number, patch: Partial<{ itemId: string; qty: string }>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const create = useMutation({
    mutationFn: () => createRequest({ data: { ...q, toLocationId: to || def, lines: parsed, note, files } }),
    onSuccess: r => {
      toast.success(r.nos.length > 1 ? `${fa(r.nos.length)} قلم درخواست ثبت شد.` : `درخواست #${r.no} ثبت شد.`);
      setStep(0); setLines([{ itemId: '', qty: '1' }]); setNote(''); setFiles([]);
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
  const nameOf = (id: string) => catalog.data?.find(i => i.id === id)?.name ?? '';
  const toName = sources.find(s => s.id === (to || def))?.name ?? '';
  return (
    <Card className="space-y-3">
      <b>درخواست دارو از انبار</b>
      <Stepper steps={REQ_STEPS} current={step} />
      {step === 0 && (
        <>
          <FormField label="درخواست از" required>
            {p => (
              <select {...p} className={field} value={to || def} onChange={e => setTo(e.target.value)}>
                {sources.map(s => <option key={s.id} value={s.id}>{s.name}{s.isParent ? ' (انبار والد)' : ''}</option>)}
              </select>
            )}
          </FormField>
          <StepNav onNext={() => setStep(1)} />
        </>
      )}
      {step === 1 && (
        <>
          <div className="space-y-2">
            {lines.map((l, i) => {
              const n = Number(normDigits(l.qty));
              return (
                <div key={i} className="flex items-end gap-2">
                  <label className="min-w-0 flex-1 text-sm">
                    <span className="mb-1 block">دارو {lines.length > 1 ? fa(i + 1) : ''}</span>
                    <select className={field} value={l.itemId} onChange={e => setLine(i, { itemId: e.target.value })}>
                      <option value="">انتخاب دارو…</option>
                      {catalog.data?.filter(it => it.active).map(it => <option key={it.id} value={it.id}>{it.name}</option>)}
                    </select>
                  </label>
                  <label className="w-24 shrink-0 text-sm">
                    <span className="mb-1 block">تعداد</span>
                    <Input className={`h-[52px] rounded-2xl ${l.qty && !(n > 0) ? 'border-destructive' : ''}`} inputMode="numeric" value={l.qty} onChange={e => setLine(i, { qty: e.target.value })} />
                  </label>
                  {lines.length > 1 && (
                    <button type="button" aria-label="حذف این دارو" className="grid h-[52px] w-11 shrink-0 place-items-center text-destructive" onClick={() => setLines(lines.filter((_, k) => k !== i))}><X className="h-4 w-4" /></button>
                  )}
                </div>
              );
            })}
            {lines.length < 20 && (
              <Button type="button" variant="outline" className="h-11 w-full rounded-xl" onClick={() => setLines([...lines, { itemId: '', qty: '1' }])}><Plus className="h-4 w-4" /> افزودن داروی دیگر</Button>
            )}
            {!linesOk && <p className="text-xs text-muted-foreground">برای هر ردیف دارو و تعداد (۱ تا ۱۰۰۰) را وارد کنید.</p>}
          </div>
          <FormField label="توضیح یا علت درخواست">
            {p => <Input {...p} className="h-[52px] rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30" value={note} onChange={e => setNote(e.target.value)} placeholder="اختیاری" />}
          </FormField>
          <StepNav onBack={() => setStep(0)} onNext={() => setStep(2)} nextDisabled={!linesOk} />
        </>
      )}
      {step === 2 && (
        <>
          <Button type="button" variant="outline" className="h-12 w-full rounded-xl" disabled={files.length >= 3} onClick={() => input.current?.click()}><Paperclip className="h-4 w-4" /> پیوست نسخه (عکس یا PDF، حداکثر ۳ فایل)</Button>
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
          ) : <p className="text-caption text-muted-foreground">پیوست نسخه اختیاری است.</p>}
          <StepNav onBack={() => setStep(1)} onNext={() => setStep(3)} nextLabel={files.length ? 'ادامه' : 'ادامه بدون پیوست'} />
        </>
      )}
      {step === 3 && (
        <>
          <dl className="space-y-1 text-sm">
            <div>از: <b>{toName}</b></div>
            <div>داروها:<ul className="mt-1 list-inside list-disc">{parsed.map((l, i) => <li key={i}><b>{nameOf(l.itemId)}</b> · {fa(l.quantity)} بسته</li>)}</ul></div>
            {note && <div>توضیح: {note}</div>}
            <div>پیوست: {files.length ? `${fa(files.length)} فایل` : 'ندارد'}</div>
          </dl>
          <Button className="h-[52px] w-full rounded-2xl text-base" disabled={create.isPending} onClick={() => create.mutate()}>{create.isPending ? 'در حال ارسال…' : 'ارسال درخواست'}</Button>
          <Button variant="ghost" className="h-12 w-full" onClick={() => setStep(2)}>بازگشت</Button>
        </>
      )}
    </Card>
  );
}

const REQ_STEPS = ['مقصد', 'داروها و تعداد', 'پیوست', 'ارسال'];
