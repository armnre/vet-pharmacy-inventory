import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { createRequest, getRequests, prepareRequest, rejectRequest } from '../../lib/shipping.functions';
import { getCatalog } from '../../lib/ops.functions';
import { useSession } from '../../lib/session';
import { dateTimeFa, fa, normDigits } from '../../lib/jalali';
import { REQ_STATUS } from '../../lib/constants';
import { Card, Empty, Row, Section, Tag } from '../ui-bits';
import { ListSkeleton } from '../RoleGate';
import { useConfirm } from '../useConfirm';

const tone = (s: string) => (s === 'rej' ? 'bad' : s === 'done' ? 'ok' : s === 'new' ? 'warn' : 'info');

export function RequestsTab() {
  const { q, can } = useSession();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [dialog, ask] = useConfirm();
  const data = useQuery({ queryKey: ['requests', q.loc], queryFn: () => getRequests({ data: q }) });
  const catalog = useQuery({ queryKey: ['items', 'catalog'], queryFn: () => getCatalog({ data: { token: q.token } }) });
  const [itemId, setItemId] = useState('');
  const [qty, setQty] = useState('1');
  const [note, setNote] = useState('');
  const onErr = (e: Error) => toast.error(e.message);
  const refresh = () => qc.invalidateQueries({ queryKey: ['requests'] });
  const create = useMutation({
    mutationFn: () => createRequest({ data: { ...q, itemId, quantity: Number(normDigits(qty)), note } }),
    onSuccess: () => {
      toast.success('درخواست به انبار مرکزی ارسال شد');
      setItemId('');
      setQty('1');
      setNote('');
      return refresh();
    },
    onError: onErr,
  });
  const prep = useMutation({
    mutationFn: (requestId: string) => prepareRequest({ data: { ...q, requestId } }),
    onSuccess: async () => {
      await qc.invalidateQueries();
      nav({ to: '/out', search: { tab: 'send' } });
    },
    onError: onErr,
  });
  const reject = useMutation({ mutationFn: (requestId: string) => rejectRequest({ data: { ...q, requestId } }), onSuccess: refresh, onError: onErr });

  if (!data.data) return <ListSkeleton />;
  const { mine, incoming, canRequest } = data.data;
  const qn = Number(normDigits(qty));

  return (
    <div>
      {canRequest && (
        <Card className="space-y-2">
          <b>درخواست دارو از انبار مرکزی</b>
          <select className="h-[52px] w-full rounded-2xl border-[1.5px] border-input bg-card px-3" value={itemId} onChange={e => setItemId(e.target.value)}>
            <option value="">انتخاب دارو…</option>
            {catalog.data?.filter(i => i.active).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <Input className="h-[52px] rounded-2xl border-[1.5px]" inputMode="numeric" value={qty} onChange={e => setQty(e.target.value)} placeholder="تعداد بسته" />
          {qty && !(qn > 0) && <p className="text-sm text-destructive">تعداد را درست وارد کنید</p>}
          <Input className="h-[52px] rounded-2xl border-[1.5px]" value={note} onChange={e => setNote(e.target.value)} placeholder="توضیح (اختیاری)" />
          <Button className="h-[52px] w-full rounded-2xl" disabled={!itemId || !(qn > 0) || create.isPending} onClick={() => create.mutate()}>
            ارسال درخواست
          </Button>
        </Card>
      )}
      {incoming.length > 0 && (
        <Section title="درخواست‌های رسیده">
          <div className="space-y-2">
            {incoming.map(r => (
              <Card key={r.id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <b>{r.location}</b>
                  <Tag tone={tone(r.status)}>{REQ_STATUS[r.status]}</Tag>
                </div>
                <div className="mt-1 text-sm">{r.itemName} × {fa(r.quantity)} بسته</div>
                {r.note && <div className="text-xs text-muted-foreground">{r.note}</div>}
                <div className="text-xs text-muted-foreground">#{fa(r.no)} · {dateTimeFa(r.createdAt)}</div>
                {r.status === 'new' && can('admin', 'keeper') && (
                  <div className="mt-3 flex gap-2">
                    <Button className="h-[52px] flex-1 rounded-2xl" disabled={prep.isPending} onClick={() => prep.mutate(r.id)}>آماده‌سازی</Button>
                    <Button variant="outline" className="h-[52px] flex-1 rounded-2xl text-destructive" onClick={() => ask({ title: 'درخواست رد شود؟', danger: true, confirm: 'رد درخواست', onConfirm: () => reject.mutate(r.id) })}>رد</Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        </Section>
      )}
      <Section title="درخواست‌های این محل">
        {mine.length ? (
          <Card className="py-1">
            {mine.map(r => (
              <Row key={r.id} aside={<Tag tone={tone(r.status)}>{REQ_STATUS[r.status]}</Tag>}>
                {r.itemName} × {fa(r.quantity)}
                <div className="text-xs text-muted-foreground">#{fa(r.no)} · {dateTimeFa(r.createdAt)}</div>
              </Row>
            ))}
          </Card>
        ) : (
          <Empty>درخواستی ثبت نشده</Empty>
        )}
      </Section>
      {dialog}
    </div>
  );
}
