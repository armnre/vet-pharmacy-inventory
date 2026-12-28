import { ErrorState } from '../ds';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { ChevronLeft, FilePlus2, Printer, Send, Trash2 } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { addToShipment, cancelShipment, createShipment, getShipping, removeFromShipment } from '../../lib/shipping.functions';
import { useSession } from '../../lib/session';
import { dateTimeFa, fa } from '../../lib/jalali';
import { SHIP_STATUS } from '../../lib/constants';
import { Card, Empty, Row, Section, Serial, StatusTag, Tag } from '../ui-bits';
import { ScanInput } from '../ScanInput';
import { ListSkeleton } from '../RoleGate';
import { SendBoxForm, SEND_STEPS } from './SendBoxForm';
import { Stepper } from '../ds';
import { RawLabels } from './RawLabels';
import { Waybill } from './Waybill';

const sel = 'h-[52px] w-full min-w-0 rounded-2xl border border-input bg-card px-3 shadow-sm';

/** Method B: choose destination → scan packages into the draft waybill → send (no box re-scan) → print waybill. */
export function SendTab({ initialDraftId }: { initialDraftId?: string }) {
  const { q } = useSession();
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['shipments', q.loc], queryFn: () => getShipping({ data: q }) });
  const [activeId, setActiveId] = useState<string | null>(initialDraftId ?? null);
  const [closing, setClosing] = useState(false);
  const [labels, setLabels] = useState(false);
  const [print, setPrint] = useState<{ id: string; reprint: boolean } | null>(null);
  const [to, setTo] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['shipments'] });
  const onErr = (e: Error) => toast.error(e.message);
  const create = useMutation({ mutationFn: () => createShipment({ data: { ...q, to } }), onSuccess: r => { setActiveId(r.id); setTo(''); return refresh(); }, onError: onErr });

  if (data.isError) return <ErrorState onRetry={() => data.refetch()} />;
  if (!data.data) return <ListSkeleton />;
  const { drafts, outgoing, destinations, people, requireBoxScan } = data.data;
  if (labels) return <RawLabels onClose={() => setLabels(false)} />;
  if (print) return <Waybill shipmentId={print.id} reprint={print.reprint} onClose={() => setPrint(null)} />;
  const active = drafts.find(d => d.id === activeId);

  if (active && closing)
    return <SendBoxForm box={active} people={people[active.toId] ?? []} requireBoxScan={requireBoxScan} onBack={() => setClosing(false)} onSent={id => { setClosing(false); setActiveId(null); setPrint({ id, reprint: false }); }} />;
  if (active) return <DraftView box={active} onBack={() => setActiveId(null)} onClose={() => setClosing(true)} />;

  return (
    <div className="space-y-3">
      <Card className="space-y-2">
        <b className="flex items-center gap-2"><FilePlus2 className="h-5 w-5 text-primary" /> حواله جدید</b>
        <select className={sel} value={to} onChange={e => setTo(e.target.value)} aria-label="مقصد">
          <option value="">انتخاب مقصد…</option>
          {destinations.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <Button className="h-[52px] w-full rounded-2xl text-base" disabled={!to || create.isPending} onClick={() => create.mutate()}>شروع اسکن بسته‌ها</Button>
        {!destinations.length && <p className="text-xs text-muted-foreground">مقصدی خارج از گروه این انبار تعریف نشده است.</p>}
      </Card>
      {drafts.length > 0 && (
        <Section title="پیش‌نویس‌های باز">
          {drafts.map(b => (
            <Card key={b.id} onClick={() => setActiveId(b.id)} className="flex items-center justify-between gap-2">
              <div className="min-w-0"><Serial>{b.waybill}</Serial> → {b.to}<div className="text-xs text-muted-foreground">{fa(b.packages.length)} بسته{b.requestId && ' · بر اساس درخواست'}</div></div>
              <ChevronLeft className="h-5 w-5 text-muted-foreground" />
            </Card>
          ))}
        </Section>
      )}
      {requireBoxScan && <Button variant="outline" className="h-12 w-full rounded-2xl" onClick={() => setLabels(true)}><Printer className="h-4 w-4" /> چاپ برچسب QR خام برای جعبه‌ها</Button>}
      <Section title="ارسال‌های اخیر">
        {outgoing.length ? (
          <Card className="py-1">
            {outgoing.map(b => (
              <Row key={b.id} aside={<div className="flex items-center gap-1"><Tag tone={b.status === 'partial' ? 'bad' : b.status === 'sent' ? 'info' : 'ok'}>{SHIP_STATUS[b.status]}</Tag><button aria-label="چاپ مجدد حواله" onClick={() => setPrint({ id: b.id, reprint: true })} className="grid h-11 w-11 place-items-center rounded-xl"><Printer className="h-5 w-5" /></button></div>}>
                <Serial>{b.waybill}</Serial> → {b.to}
                <div className="text-xs text-muted-foreground">
                  {dateTimeFa(b.sentAt)} · فرستنده: {b.sender || '—'}
                  {b.recipient && <> · تحویل‌گیرنده: {b.recipient}</>}
                  {b.receiver && <> · گیرنده: {b.receiver}</>}
                </div>
              </Row>
            ))}
          </Card>
        ) : <Empty>ارسالی ثبت نشده</Empty>}
      </Section>
    </div>
  );
}

type Draft = { id: string; waybill: string; to: string; requestId: string; packages: { id: string; itemName: string; serial: string; batchNumber: string; recallFlag: boolean }[] };

function DraftView({ box, onBack, onClose }: { box: Draft; onBack: () => void; onClose: () => void }) {
  const { q } = useSession();
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['shipments'] });
  const onErr = (e: Error) => toast.error(e.message);
  const add = useMutation({ mutationFn: (code: string) => addToShipment({ data: { ...q, shipmentId: box.id, code } }), onSuccess: refresh, onError: onErr });
  const remove = useMutation({ mutationFn: (packageId: string) => removeFromShipment({ data: { ...q, shipmentId: box.id, packageId } }), onSuccess: refresh, onError: onErr });
  const cancel = useMutation({ mutationFn: () => cancelShipment({ data: { ...q, shipmentId: box.id } }), onSuccess: () => { onBack(); return refresh(); }, onError: onErr });
  return (
    <div className="space-y-3">
      <Stepper steps={SEND_STEPS} current={0} />
      <Card className="flex items-center justify-between gap-3">
        <div className="min-w-0"><b className="font-mono" dir="ltr">{box.waybill}</b><div className="text-sm text-muted-foreground">مقصد: {box.to}</div></div>
        <b aria-live="polite" className="text-2xl text-primary">{fa(box.packages.length)} <span className="text-sm font-normal text-muted-foreground">بسته</span></b>
      </Card>
      {box.requestId && <Tag tone="warn">بر اساس درخواست</Tag>}
      <ScanInput continuous busy={add.isPending} onCode={c => add.mutateAsync(c).catch(() => {})} />
      {box.packages.length ? (
        <Card className="py-1">
          {box.packages.map(p => (
            <Row key={p.id} aside={<button aria-label={`خارج کردن ${p.itemName}`} onClick={() => remove.mutate(p.id)} className="grid h-11 w-11 place-items-center rounded-xl text-destructive"><Trash2 className="h-5 w-5" /></button>}>
              <div className="text-sm font-semibold">{p.itemName} {p.recallFlag && <StatusTag status="recalled" />}</div>
              <div className="text-xs text-muted-foreground"><Serial>{p.serial}</Serial> · بچ {p.batchNumber}</div>
            </Row>
          ))}
        </Card>
      ) : <Empty>بسته‌ها را یکی‌یکی اسکن کنید.</Empty>}
      <div className="flex gap-2">
        <Button className="h-[52px] flex-1 rounded-2xl" disabled={!box.packages.length} onClick={onClose}><Send className="h-5 w-5" /> ادامه: ارسال</Button>
        {!box.packages.length && <Button variant="outline" className="h-[52px] rounded-2xl" onClick={() => cancel.mutate()}>حذف پیش‌نویس</Button>}
      </div>
      <Button variant="ghost" className="h-12 w-full" onClick={onBack}>بازگشت به فهرست</Button>
    </div>
  );
}
