import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, ChevronLeft } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { checkInbound, getShipping, receiveShipment } from '../../lib/shipping.functions';
import { useSession } from '../../lib/session';
import { dateTimeFa, fa } from '../../lib/jalali';
import { Card, Empty, Row, Serial } from '../ui-bits';
import { ScanInput } from '../ScanInput';
import { ListSkeleton } from '../RoleGate';
import { useConfirm } from '../useConfirm';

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
      toast[r.missing ? 'warning' : 'success'](r.missing ? `دریافت ناقص ثبت شد (${fa(r.missing)} مفقود)` : 'دریافت تایید شد');
      setBoxId(null);
      return qc.invalidateQueries();
    },
    onError: onErr,
  });

  if (!data.data) return <ListSkeleton />;
  const box = data.data.incoming.find(b => b.id === boxId);

  if (!box)
    return (
      <div className="space-y-3">
        <ScanInput
          placeholder="QR جعبه را اسکن کنید (BOX-…)"
          label="باز کردن"
          onCode={c => {
            const code = c.toUpperCase().replace(/\s/g, '');
            const b = data.data!.incoming.find(x => x.code === code || x.code === code.replace(/^BOX(\d)/, 'BOX-$1'));
            if (b) setBoxId(b.id);
            else toast.error('این جعبه در انتظار دریافت در این محل نیست');
          }}
        />
        {data.data.incoming.length ? (
          data.data.incoming.map(b => (
            <Card key={b.id} onClick={() => setBoxId(b.id)} className="flex items-center justify-between gap-2">
              <div>
                <Serial>{b.code}</Serial> از {b.from}
                <div className="text-xs text-muted-foreground">{fa(b.packages.length)} بسته · ارسال {dateTimeFa(b.sentAt)}</div>
              </div>
              <ChevronLeft className="h-5 w-5 text-muted-foreground" />
            </Card>
          ))
        ) : (
          <Empty>جعبه‌ای در انتظار دریافت نیست</Empty>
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
      <Card>
        <Serial>{box.code}</Serial> از {box.from}
        <div className="text-sm text-muted-foreground">محتویات را با جعبه فیزیکی مقایسه کنید.</div>
      </Card>
      <Card className="py-1">
        {[...groups.entries()].map(([k, g]) => (
          <Row key={k} aside={<b className={g.got === g.total ? 'text-success' : ''}>{fa(g.got)} از {fa(g.total)}</b>}>
            {g.name} · بچ <span dir="ltr" className="font-mono">{g.batch}</span>
          </Row>
        ))}
      </Card>
      <p className="text-sm text-muted-foreground">برای دریافت تکی، بسته‌ها را اسکن کنید:</p>
      <ScanInput continuous busy={check.isPending} onCode={c => check.mutateAsync(c).catch(() => {})} />
      <div className="flex gap-2">
        <Button className="h-[52px] flex-1 rounded-2xl" disabled={done.isPending} onClick={() => ask({ title: 'تایید کلی دریافت؟', body: `همه ${fa(box.packages.length)} بسته در این محل فعال می‌شوند.`, onConfirm: () => done.mutate('all') })}>
          <CheckCircle2 className="h-5 w-5" /> تایید کلی
        </Button>
        <Button
          variant="outline"
          className="h-[52px] flex-1 rounded-2xl"
          disabled={!box.checked.length || done.isPending}
          onClick={() => {
            const miss = box.packages.length - box.checked.length;
            ask({ title: 'پایان دریافت تکی؟', body: miss ? `${fa(miss)} بسته اسکن نشده و «مفقود» ثبت می‌شود.` : 'همه بسته‌ها اسکن شده‌اند.', danger: miss > 0, onConfirm: () => done.mutate('single') });
          }}
        >
          پایان دریافت تکی
        </Button>
      </div>
      <Button variant="ghost" className="h-12 w-full" onClick={() => setBoxId(null)}>بازگشت به فهرست</Button>
      {dialog}
    </div>
  );
}
