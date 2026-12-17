import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, Loader2, Send } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Textarea } from '@project/components/ui/textarea';
import { sendShipment } from '../../lib/shipping.functions';
import { useSession } from '../../lib/session';
import { fa } from '../../lib/jalali';
import { Card } from '../ui-bits';
import { ScanInput } from '../ScanInput';

type Person = { id: string; name: string; role: string; locationIds: string[]; everywhere: boolean };
const sel = 'h-[52px] w-full min-w-0 rounded-2xl border-[1.5px] border-input bg-card px-3';

export function SendBoxForm({ box, destinations, people, onBack }: { box: { id: string; code: string; packages: unknown[] }; destinations: { id: string; name: string }[]; people: Person[]; onBack: () => void }) {
  const { q } = useSession();
  const qc = useQueryClient();
  const [to, setTo] = useState('');
  const [recipient, setRecipient] = useState('');
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const atDest = people.filter(p => to && (p.locationIds.includes(to) || p.everywhere));
  const send = useMutation({
    mutationFn: () => sendShipment({ data: { ...q, shipmentId: box.id, to, labelCode: label || undefined, recipientStaffId: recipient || undefined, note: note.trim() || undefined } }),
    onSuccess: () => {
      toast.success('جعبه ارسال شد و از موجودی این محل خارج شد');
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });
  return (
    <Card className="space-y-3 border-primary">
      <b className="block">بستن {box.code} ({fa(box.packages.length)} بسته)</b>
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">مقصد</span>
        <select className={sel} value={to} onChange={e => { setTo(e.target.value); setRecipient(''); }}>
          <option value="">انتخاب مقصد…</option>
          {destinations.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">تحویل‌گیرنده</span>
        <select className={sel} value={recipient} disabled={!to} onChange={e => setRecipient(e.target.value)}>
          <option value="">{to ? (atDest.length ? 'انتخاب فرد…' : 'کاربری برای این مقصد ثبت نشده') : 'اول مقصد را انتخاب کنید'}</option>
          {atDest.map(p => <option key={p.id} value={p.id}>{p.name} ({p.role})</option>)}
        </select>
      </label>
      <div className="space-y-1.5">
        <span className="text-sm font-semibold">برچسب QR خام روی جعبه</span>
        {label ? (
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-secondary p-3 text-sm">
            <span className="flex min-w-0 items-center gap-2"><CheckCircle2 className="h-5 w-5 shrink-0 text-primary" /><span dir="ltr" className="truncate font-mono">{label.split('.')[0]}</span></span>
            <button className="text-xs font-semibold text-muted-foreground" onClick={() => setLabel('')}>تعویض</button>
          </div>
        ) : (
          <ScanInput label="ثبت" placeholder="برچسب خام را اسکن کنید (TAG-…)" onCode={c => setLabel(c.trim())} />
        )}
      </div>
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">توضیحات</span>
        <Textarea className="min-h-20 rounded-2xl" maxLength={500} placeholder="مثلاً: داروهای یخچالی داخل یونولیت" value={note} onChange={e => setNote(e.target.value)} />
      </label>
      <Button className="h-[52px] w-full rounded-2xl" disabled={!to || send.isPending} onClick={() => send.mutate()}>
        {send.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />} ارسال نهایی
      </Button>
      <Button variant="ghost" className="h-12 w-full" onClick={onBack}>بازگشت به جعبه</Button>
    </Card>
  );
}
