import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2, PackageCheck, Send } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Textarea } from '@project/components/ui/textarea';
import { sendShipment } from '../../lib/shipping.functions';
import { useSession } from '../../lib/session';
import { fa } from '../../lib/jalali';
import { Card } from '../ui-bits';
import { ScanInput } from '../ScanInput';
import { FormField, Stepper } from '../ds';

type Person = { id: string; name: string; role: string };
const sel = 'h-[52px] w-full min-w-0 rounded-2xl border border-input bg-card px-3 shadow-sm';
export const SEND_STEPS = ['اسکن بسته‌ها', 'تحویل و توضیح', 'ارسال و چاپ حواله'];

/** Last step of a draft waybill: recipient and note, then send. No box re-scan unless the legacy flag is on. */
export function SendBoxForm({ box, people, requireBoxScan, onBack, onSent }: { box: { id: string; waybill: string; to: string; packages: unknown[] }; people: Person[]; requireBoxScan: boolean; onBack: () => void; onSent: (id: string) => void }) {
  const { q } = useSession();
  const qc = useQueryClient();
  const [recipient, setRecipient] = useState('');
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const send = useMutation({
    mutationFn: () => sendShipment({ data: { ...q, shipmentId: box.id, labelCode: label || undefined, recipientStaffId: recipient || undefined, note: note.trim() || undefined } }),
    onSuccess: r => {
      toast.success('ارسال شد؛ بسته‌ها «در راه»اند تا مقصد دریافت را تأیید کند.');
      onSent(r.id);
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });
  return (
    <div className="space-y-3">
      <Stepper steps={SEND_STEPS} current={1} />
      <Card className="space-y-3">
        <b className="flex items-center gap-2"><PackageCheck className="h-5 w-5 text-primary" /><span dir="ltr" className="font-mono">{box.waybill}</span> · {fa(box.packages.length)} بسته → {box.to}</b>
        <FormField label="تحویل‌گیرنده" hint={!people.length ? 'کاربری برای این مقصد ثبت نشده است.' : undefined}>
          {p => (
            <select {...p} className={sel} value={recipient} onChange={e => setRecipient(e.target.value)}>
              <option value="">انتخاب فرد (اختیاری)…</option>
              {people.map(x => <option key={x.id} value={x.id}>{x.name} ({x.role})</option>)}
            </select>
          )}
        </FormField>
        <FormField label="توضیحات">
          {p => <Textarea {...p} className="min-h-20 rounded-2xl" maxLength={500} placeholder="مثلاً: داروهای یخچالی داخل یونولیت" value={note} onChange={e => setNote(e.target.value)} />}
        </FormField>
        {requireBoxScan && (label ? <div dir="ltr" className="rounded-xl bg-secondary p-3 font-mono text-sm">{label.split('.')[0]}</div> : <ScanInput label="ثبت" placeholder="برچسب جعبه را اسکن کنید (TAG-…)" onCode={c => setLabel(c.trim())} />)}
        <Button className="h-[52px] w-full rounded-2xl text-base" disabled={send.isPending || (requireBoxScan && !label)} onClick={() => send.mutate()}>
          {send.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />} ارسال و چاپ حواله
        </Button>
        <Button variant="ghost" className="h-12 w-full" onClick={onBack}>بازگشت</Button>
      </Card>
    </div>
  );
}
