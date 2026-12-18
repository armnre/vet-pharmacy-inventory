import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, Loader2, PackageCheck, Send } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Textarea } from '@project/components/ui/textarea';
import { sendShipment } from '../../lib/shipping.functions';
import { useSession } from '../../lib/session';
import { fa } from '../../lib/jalali';
import { Card } from '../ui-bits';
import { ScanInput } from '../ScanInput';
import { FormField, Stepper } from '../ds';
import { StepNav } from '../StepNav';

type Person = { id: string; name: string; role: string };
const sel = 'h-[52px] w-full min-w-0 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 border-input bg-card px-3';
export const SEND_STEPS = ['اسکن بسته‌ها', 'بستن جعبه', 'مقصد و تحویل', 'ارسال'];

/** Steps 2–4 of sending a box: close it (raw label) → destination, recipient, note → review and send. */
export function SendBoxForm({ box, destinations, people, onBack }: { box: { id: string; code: string; packages: unknown[] }; destinations: { id: string; name: string }[]; people: Record<string, Person[]>; onBack: () => void }) {
  const { q } = useSession();
  const qc = useQueryClient();
  const [step, setStep] = useState(1);
  const [to, setTo] = useState('');
  const [recipient, setRecipient] = useState('');
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const atDest = to ? people[to] ?? [] : [];
  const send = useMutation({
    mutationFn: () => sendShipment({ data: { ...q, shipmentId: box.id, to, labelCode: label || undefined, recipientStaffId: recipient || undefined, note: note.trim() || undefined } }),
    onSuccess: () => {
      toast.success('جعبه ارسال شد و از موجودی این محل خارج شد.');
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });
  const toName = destinations.find(d => d.id === to)?.name ?? '';
  const recName = atDest.find(p => p.id === recipient)?.name;
  return (
    <div className="space-y-3">
      <Stepper steps={SEND_STEPS} current={step} />
      <Card className="space-y-3">
        <b className="flex items-center gap-2"><PackageCheck className="h-5 w-5 text-primary" />{box.code} · {fa(box.packages.length)} بسته</b>
        {step === 1 && (
          <>
            <p className="text-sm text-muted-foreground">جعبه را ببندید و برچسب QR خام روی آن را اسکن کنید (اختیاری).</p>
            {label ? (
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-secondary p-3 text-sm">
                <span className="flex min-w-0 items-center gap-2"><CheckCircle2 className="h-5 w-5 shrink-0 text-primary" /><span dir="ltr" className="truncate font-mono">{label.split('.')[0]}</span></span>
                <button className="min-h-11 px-2 text-xs font-semibold text-muted-foreground" onClick={() => setLabel('')}>تعویض</button>
              </div>
            ) : (
              <ScanInput label="ثبت" placeholder="برچسب خام را اسکن کنید (TAG-…)" onCode={c => setLabel(c.trim())} />
            )}
            <StepNav onBack={onBack} onNext={() => setStep(2)} nextLabel={label ? 'ادامه' : 'ادامه بدون برچسب'} />
          </>
        )}
        {step === 2 && (
          <>
            <FormField label="مقصد" required error={undefined}>
              {p => (
                <select {...p} className={sel} value={to} onChange={e => { setTo(e.target.value); setRecipient(''); }}>
                  <option value="">انتخاب مقصد…</option>
                  {destinations.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              )}
            </FormField>
            <FormField label="تحویل‌گیرنده" hint={to && !atDest.length ? 'کاربری برای این مقصد ثبت نشده است.' : undefined}>
              {p => (
                <select {...p} className={sel} value={recipient} disabled={!to} onChange={e => setRecipient(e.target.value)}>
                  <option value="">{to ? 'انتخاب فرد (اختیاری)…' : 'اول مقصد را انتخاب کنید'}</option>
                  {atDest.map(x => <option key={x.id} value={x.id}>{x.name} ({x.role})</option>)}
                </select>
              )}
            </FormField>
            <FormField label="توضیحات">
              {p => <Textarea {...p} className="min-h-20 rounded-2xl" maxLength={500} placeholder="مثلاً: داروهای یخچالی داخل یونولیت" value={note} onChange={e => setNote(e.target.value)} />}
            </FormField>
            <StepNav onBack={() => setStep(1)} onNext={() => setStep(3)} nextDisabled={!to} />
          </>
        )}
        {step === 3 && (
          <>
            <dl className="space-y-1 text-sm">
              <div>مقصد: <b>{toName}</b></div>
              <div>تحویل‌گیرنده: {recName ?? '—'}</div>
              <div>برچسب: {label ? <span dir="ltr" className="font-mono">{label.split('.')[0]}</span> : '—'}</div>
              {note.trim() && <div>توضیح: {note}</div>}
            </dl>
            <Button className="h-[52px] w-full rounded-2xl text-base" disabled={send.isPending} onClick={() => send.mutate()}>
              {send.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />} ارسال نهایی
            </Button>
            <Button variant="ghost" className="h-12 w-full" onClick={() => setStep(2)}>بازگشت</Button>
          </>
        )}
      </Card>
    </div>
  );
}
