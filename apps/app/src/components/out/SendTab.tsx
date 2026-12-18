import { ErrorState } from '../ds';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { PackageOpen, Printer, Send, Trash2 } from 'lucide-react';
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

/** Box flow: start a box → scan each package into it → close: destination, recipient, raw QR label, note → send. */
export function SendTab() {
  const { q } = useSession();
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['shipments', q.loc], queryFn: () => getShipping({ data: q }) });
  const [closing, setClosing] = useState(false);
  const [labels, setLabels] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['shipments'] });
  const onErr = (e: Error) => toast.error(e.message);
  const create = useMutation({ mutationFn: () => createShipment({ data: q }), onSuccess: refresh, onError: onErr });
  const add = useMutation({ mutationFn: (code: string) => addToShipment({ data: { ...q, shipmentId: data.data!.open!.id, code } }), onSuccess: refresh, onError: onErr });
  const remove = useMutation({ mutationFn: (packageId: string) => removeFromShipment({ data: { ...q, shipmentId: data.data!.open!.id, packageId } }), onSuccess: refresh, onError: onErr });
  const cancel = useMutation({ mutationFn: () => cancelShipment({ data: { ...q, shipmentId: data.data!.open!.id } }), onSuccess: refresh, onError: onErr });

  if (data.isError) return <ErrorState onRetry={() => data.refetch()} />;
  if (!data.data) return <ListSkeleton />;
  const { open, outgoing, destinations, people } = data.data;
  if (labels) return <RawLabels onClose={() => setLabels(false)} />;

  if (!open)
    return (
      <div className="space-y-3">
        <Button className="h-[52px] w-full rounded-2xl text-base" disabled={create.isPending} onClick={() => create.mutate()}>
          <PackageOpen className="h-5 w-5" /> شروع ارسال جعبه
        </Button>
        <Button variant="outline" className="h-12 w-full rounded-2xl" onClick={() => setLabels(true)}>
          <Printer className="h-4 w-4" /> چاپ برچسب QR خام برای جعبه‌ها
        </Button>
        <Section title="ارسال‌های اخیر">
          {outgoing.length ? (
            <Card className="py-1">
              {outgoing.map(b => (
                <Row key={b.id} aside={<Tag tone={b.status === 'partial' ? 'bad' : b.status === 'sent' ? 'info' : 'ok'}>{SHIP_STATUS[b.status]}</Tag>}>
                  <Serial>{b.code}</Serial> → {b.to}
                  <div className="text-xs text-muted-foreground">
                    {dateTimeFa(b.sentAt)} · فرستنده: {b.sender || '—'}
                    {b.recipient && <> · تحویل‌گیرنده: {b.recipient}</>}
                    {b.receiver && <> · دریافت: {b.receiver}</>}
                  </div>
                  {b.note && <div className="text-xs text-muted-foreground">توضیح: {b.note}</div>}
                </Row>
              ))}
            </Card>
          ) : (
            <Empty>ارسالی ثبت نشده</Empty>
          )}
        </Section>
      </div>
    );

  if (closing) return <SendBoxForm box={open} destinations={destinations} people={people} onBack={() => setClosing(false)} />;

  return (
    <div className="space-y-3">
      <Stepper steps={SEND_STEPS} current={0} />
      <Card className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <b className="font-mono" dir="ltr">{open.code}</b>
          <div className="text-sm text-muted-foreground">داروها را یکی‌یکی اسکن کنید و داخل جعبه بگذارید</div>
        </div>
        <b aria-live="polite" className="text-2xl text-primary">{fa(open.packages.length)} <span className="text-sm font-normal text-muted-foreground">بسته</span></b>
      </Card>
      {open.requestId && <Tag tone="warn">بر اساس درخواست</Tag>}
      <ScanInput continuous busy={add.isPending} onCode={c => add.mutateAsync(c).catch(() => {})} />
      {open.packages.length ? (
        <Card className="py-1">
          {open.packages.map(p => (
            <Row key={p.id} aside={<button aria-label={`خارج کردن ${p.itemName}`} onClick={() => remove.mutate(p.id)} className="grid h-11 w-11 place-items-center rounded-xl text-destructive"><Trash2 className="h-5 w-5" /></button>}>
              <div className="text-sm font-semibold">{p.itemName} {p.recallFlag && <StatusTag status="recalled" />}</div>
              <div className="text-xs text-muted-foreground"><Serial>{p.serial}</Serial> · بچ {p.batchNumber}</div>
            </Row>
          ))}
        </Card>
      ) : (
        <Empty>جعبه خالی است. بسته‌ها را یکی‌یکی اسکن کنید.</Empty>
      )}
      <div className="flex gap-2">
        <Button className="h-[52px] flex-1 rounded-2xl" disabled={!open.packages.length} onClick={() => setClosing(true)}>
          <Send className="h-5 w-5" /> ادامه: بستن جعبه
        </Button>
        {!open.packages.length && (
          <Button variant="outline" className="h-[52px] rounded-2xl" onClick={() => cancel.mutate()}>
            حذف جعبه
          </Button>
        )}
      </div>
    </div>
  );
}
