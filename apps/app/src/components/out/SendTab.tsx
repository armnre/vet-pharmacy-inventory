import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Send, Trash2 } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { addToShipment, cancelShipment, createShipment, getShipping, removeFromShipment, sendShipment } from '../../lib/shipping.functions';
import { useSession } from '../../lib/session';
import { dateTimeFa, fa } from '../../lib/jalali';
import { SHIP_STATUS } from '../../lib/constants';
import { Card, Empty, Qr, Row, Section, Serial, StatusTag, Tag } from '../ui-bits';
import { ScanInput } from '../ScanInput';
import { ListSkeleton } from '../RoleGate';

export function SendTab() {
  const { q } = useSession();
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['shipments', q.loc], queryFn: () => getShipping({ data: q }) });
  const [to, setTo] = useState('');
  const [sending, setSending] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['shipments'] });
  const onErr = (e: Error) => toast.error(e.message);
  const create = useMutation({ mutationFn: () => createShipment({ data: { ...q, to } }), onSuccess: refresh, onError: onErr });
  const add = useMutation({ mutationFn: (code: string) => addToShipment({ data: { ...q, shipmentId: data.data!.open!.id, code } }), onSuccess: refresh, onError: onErr });
  const remove = useMutation({ mutationFn: (packageId: string) => removeFromShipment({ data: { ...q, shipmentId: data.data!.open!.id, packageId } }), onSuccess: refresh, onError: onErr });
  const cancel = useMutation({ mutationFn: () => cancelShipment({ data: { ...q, shipmentId: data.data!.open!.id } }), onSuccess: refresh, onError: onErr });
  const send = useMutation({
    mutationFn: (boxCode: string) => sendShipment({ data: { ...q, shipmentId: data.data!.open!.id, boxCode } }),
    onSuccess: () => {
      toast.success('جعبه ارسال شد');
      setSending(false);
      return qc.invalidateQueries();
    },
    onError: onErr,
  });

  if (!data.data) return <ListSkeleton />;
  const { open, outgoing, destinations } = data.data;

  if (!open)
    return (
      <div className="space-y-3">
        <label className="block text-sm font-semibold text-muted-foreground">مقصد</label>
        <select className="h-[52px] w-full rounded-2xl border-[1.5px] border-input bg-card px-3" value={to} onChange={e => setTo(e.target.value)}>
          <option value="">انتخاب مقصد…</option>
          {destinations.map(d => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <Button className="h-[52px] w-full rounded-2xl text-base" disabled={!to || create.isPending} onClick={() => create.mutate()}>
          ساخت جعبه جدید
        </Button>
        <Section title="ارسال‌های اخیر">
          {outgoing.length ? (
            <Card className="py-1">
              {outgoing.map(b => (
                <Row key={b.id} aside={<Tag tone={b.status === 'partial' ? 'bad' : b.status === 'sent' ? 'info' : 'ok'}>{SHIP_STATUS[b.status]}</Tag>}>
                  <Serial>{b.code}</Serial> → {b.to}
                  <div className="text-xs text-muted-foreground">{dateTimeFa(b.sentAt)}</div>
                </Row>
              ))}
            </Card>
          ) : (
            <Empty>ارسالی ثبت نشده</Empty>
          )}
        </Section>
      </div>
    );

  return (
    <div className="space-y-3">
      <Card className="flex items-center gap-4">
        <div className="w-24 shrink-0 rounded-lg bg-white p-2">
          <Qr text={open.code} />
        </div>
        <div className="min-w-0">
          <b className="font-mono" dir="ltr">{open.code}</b>
          <div className="text-sm">مقصد: {open.to}</div>
          <Tag tone="info" className="mt-1">{fa(open.packages.length)} بسته</Tag>
          {open.requestId && <Tag tone="warn" className="mr-1 mt-1">بر اساس درخواست</Tag>}
        </div>
      </Card>
      <p className="text-xs text-muted-foreground">این QR را چاپ و روی جعبه بچسبانید. سپس بسته‌ها را اسکن کنید.</p>
      {!sending ? (
        <>
          <ScanInput continuous busy={add.isPending} onCode={c => add.mutateAsync(c).catch(() => {})} />
          {open.packages.length ? (
            <Card className="py-1">
              {open.packages.map(p => (
                <Row key={p.id} aside={<button aria-label="خارج کردن" onClick={() => remove.mutate(p.id)} className="grid h-11 w-11 place-items-center rounded-xl text-destructive"><Trash2 className="h-5 w-5" /></button>}>
                  <div className="text-sm font-semibold">{p.itemName} {p.recallFlag && <StatusTag status="recalled" />}</div>
                  <div className="text-xs text-muted-foreground"><Serial>{p.serial}</Serial> · بچ {p.batchNumber}</div>
                </Row>
              ))}
            </Card>
          ) : (
            <Empty>جعبه خالی است</Empty>
          )}
          <div className="flex gap-2">
            <Button className="h-[52px] flex-1 rounded-2xl" disabled={!open.packages.length} onClick={() => setSending(true)}>
              <Send className="h-5 w-5" /> بستن و ارسال
            </Button>
            {!open.packages.length && (
              <Button variant="outline" className="h-[52px] rounded-2xl" onClick={() => cancel.mutate()}>
                حذف جعبه
              </Button>
            )}
          </div>
        </>
      ) : (
        <Card className="space-y-3 border-primary">
          <b>برای ارسال، QR جعبه را دوباره اسکن کنید</b>
          <ScanInput label="ارسال" placeholder="کد جعبه (مثلاً BOX-3)" busy={send.isPending} onCode={c => send.mutateAsync(c).catch(() => {})} />
          <Button variant="ghost" className="h-12 w-full" onClick={() => setSending(false)}>بازگشت</Button>
        </Card>
      )}
    </div>
  );
}
