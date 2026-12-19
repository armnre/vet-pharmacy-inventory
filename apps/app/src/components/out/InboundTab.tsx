import { ErrorState } from '../ds';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, ChevronLeft } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { checkInbound, findInboundBox, getShipping, receiveShipment } from '../../lib/shipping.functions';
import { useSession } from '../../lib/session';
import { dateTimeFa, fa } from '../../lib/jalali';
import { Card, Empty, Row, Serial } from '../ui-bits';
import { ScanInput } from '../ScanInput';
import { ListSkeleton } from '../RoleGate';
import { useConfirm } from '../useConfirm';
import { Stepper } from '../ds';

const IN_STEPS = ['باز کردن جعبه', 'اسکن بسته‌ها', 'تأیید یا مغایرت'];

export function InboundTab() {
  const { q } = useSession();
  const qc = useQueryClient();
  const [dialog, ask] = useConfirm();
  const data = useQuery({ queryKey: ['shipments', q.loc], queryFn: () => getShipping({ data: q }) });
  const [boxId, setBoxId] = useState<string | null>(null);
  const onErr = (e: Error) => toast.error(e.message);
  const check = useMutation({
    mutationFn: (code: string) => checkInbound({ data: { ...q, shipmentId: boxId!, code } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['shipments'] }),
    onError: onErr,
  });
  const done = useMutation({
    mutationFn: (mode: 'all' | 'single') => receiveShipment({ data: { ...q, shipmentId: boxId!, mode } }),
    onSuccess: r => {
      toast[r.missing ? 'warning' : 'success'](r.missing ? `دریافت ناقص ثبت شد (${fa(r.missing)} مفقود).` : 'دریافت تأیید شد.');
      setBoxId(null);
      return qc.invalidateQueries();
    },
    onError: onErr,
  });

  const find = useMutation({ mutationFn: (code: string) => findInboundBox({ data: { ...q, code } }), onSuccess: r => setBoxId(r.id), onError: onErr });

  if (data.isError) return <ErrorState onRetry={() => data.refetch()} />;
  if (!data.data) return <ListSkeleton />;
  const box = data.data.incoming.find(b => b.id === boxId);

  if (!box)
    return (
      <div className="space-y-3">
        <Stepper steps={IN_STEPS} current={0} />
        <ScanInput
          placeholder="QR حواله را اسکن کنید یا از فهرست «در راه» انتخاب کنید"
          label="باز کردن"
          busy={find.isPending}
          onCode={c => find.mutateAsync(c).catch(() => {})}
        />
        {data.data.incoming.length ? (
          data.data.incoming.map(b => (
            <Card key={b.id} onClick={() => setBoxId(b.id)} className="flex items-center justify-between gap-2">
              <div>
                <Serial>{b.waybill}</Serial> از {b.from}
                <div className="text-xs text-muted-foreground">{fa(b.packages.length)} بسته · ارسال {dateTimeFa(b.sentAt)}{b.sender && <> · فرستنده: {b.sender}</>}</div>
                {b.recipient && <div className="text-xs text-muted-foreground">تحویل‌گیرنده: {b.recipient}</div>}
                {b.note && <div className="text-xs text-muted-foreground">توضیح: {b.note}</div>}
              </div>
              <ChevronLeft className="h-5 w-5 text-muted-foreground" />
            </Card>
          ))
        ) : (
          <Empty>جعبه‌ای در انتظار دریافت نیست.</Empty>
        )}
      </div>
    );

  const groups = new Map<string, { name: string; batch: string; total: number; got: number }>();
  box.packages.forEach(p => {
    const k = `${p.itemName}|${p.batchNumber}`;
    const g = groups.get(k) ?? { name: p.itemName, batch: p.batchNumber, total: 0, got: 0 };
    g.total++;
    if (box.checked.includes(p.id)) g.got++;
    groups.set(k, g);
  });

  return (
    <div className="space-y-3">
      <Stepper steps={IN_STEPS} current={box.checked.length ? 2 : 1} />
      <div aria-live="polite" className="rounded-2xl bg-secondary px-4 py-3 text-center">
        <b className="text-2xl text-primary">{fa(box.checked.length)} از {fa(box.packages.length)}</b>
        <span className="ms-2 text-sm text-secondary-foreground">اسکن شد</span>
      </div>
      <Card>
        <Serial>{box.waybill}</Serial> از {box.from}
        {box.sender && <div className="text-sm">فرستنده: {box.sender}</div>}
        {box.recipient && <div className="text-sm">تحویل‌گیرنده: {box.recipient}</div>}
        {box.note && <div className="text-sm">توضیح: {box.note}</div>}
        <div className="text-sm text-muted-foreground">محتویات را با جعبه فیزیکی مقایسه کنید.</div>
      </Card>
      <Card className="py-1">
        {[...groups.entries()].map(([k, g]) => (
          <Row key={k} aside={<b className={g.got === g.total ? 'text-success' : ''}>{fa(g.got)} از {fa(g.total)}</b>}>
            {g.name} · بچ <span dir="ltr" className="font-mono">{g.batch}</span>
          </Row>
        ))}
      </Card>
      <p className="text-sm text-muted-foreground">بسته‌ها را یکی‌یکی اسکن کنید. اگر همه‌ی بسته‌ها سالم رسیده، «تأیید دریافت» را بزنید.</p>
      <ScanInput continuous busy={check.isPending} onCode={c => check.mutateAsync(c).catch(() => {})} />
      <div className="flex gap-2">
        <Button className="h-[52px] flex-1 rounded-2xl" disabled={done.isPending} onClick={() => ask({ title: 'تأیید دریافت همه‌ی بسته‌ها؟', body: `همه ${fa(box.packages.length)} بسته در این محل فعال می‌شوند.`, onConfirm: () => done.mutate('all') })}>
          <CheckCircle2 className="h-5 w-5" /> تأیید دریافت
        </Button>
        <Button
          variant="outline"
          className="h-[52px] flex-1 rounded-2xl"
          disabled={!box.checked.length || done.isPending}
          onClick={() => {
            const miss = box.packages.length - box.checked.length;
            ask({ title: miss ? 'ثبت مغایرت؟' : 'پایان دریافت؟', body: miss ? `${fa(miss)} بسته اسکن نشده و «مفقود» ثبت می‌شود.` : 'همه بسته‌ها اسکن شده‌اند.', danger: miss > 0, onConfirm: () => done.mutate('single') });
          }}
        >
          {box.checked.length < box.packages.length ? 'ثبت مغایرت' : 'پایان دریافت'}
        </Button>
      </div>
      <Button variant="ghost" className="h-12 w-full" onClick={() => setBoxId(null)}>بازگشت به فهرست</Button>
      {dialog}
    </div>
  );
}
