import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Thermometer } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { addColdReading, listColdReadings } from '../../../lib/compliance.functions';
import { useSession } from '../../../lib/session';
import { dateTimeFa, fa, normDigits } from '../../../lib/jalali';
import { BackHeader } from '../../../components/BackHeader';
import { ListSkeleton } from '../../../components/RoleGate';
import { ErrorState } from '../../../components/ds';
import { Card, Empty, Tag } from '../../../components/ui-bits';

export const Route = createFileRoute('/_app/more/cold-chain')({ component: ColdChain });

function ColdChain() {
  const { q, can } = useSession();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['coldReadings', q.loc], queryFn: () => listColdReadings({ data: q }) });
  const [temp, setTemp] = useState('');
  const [note, setNote] = useState('');
  const value = Number(normDigits(temp).replace('/', '.'));
  const valid = temp.trim() !== '' && Number.isFinite(value) && value >= -40 && value <= 60;
  const add = useMutation({
    mutationFn: () => addColdReading({ data: { ...q, tempC: value, note } }),
    onSuccess: r => {
      if (r.outOfRange) toast.error('دما خارج از محدوده است؛ هشدار ثبت شد');
      else toast.success('ثبت شد');
      setTemp('');
      setNote('');
      return qc.invalidateQueries({ queryKey: ['coldReadings'] });
    },
    onError: e => toast.error(e.message),
  });
  return (
    <div>
      <BackHeader title="زنجیرهٔ سرد" subtitle={`ثبت دمای یخچال محل جاری · مجاز ${fa(list.data?.min ?? 2)} تا ${fa(list.data?.max ?? 8)} درجه`} />
      {can('admin', 'keeper', 'branch') && (
        <Card className="mb-3">
          <div className="flex gap-2">
            <Input aria-label="دما (°C)" className="h-[52px] w-32 rounded-2xl" dir="ltr" inputMode="decimal" placeholder="°C" value={temp} onChange={e => setTemp(e.target.value)} />
            <Input aria-label="یادداشت" className="h-[52px] min-w-0 flex-1 rounded-2xl" placeholder="یادداشت (اختیاری)" value={note} onChange={e => setNote(e.target.value)} />
          </div>
          {temp && !valid && <p className="mt-1 text-xs text-destructive">دما باید عددی بین ۴۰- و ۶۰ باشد</p>}
          <Button className="mt-2 h-12 w-full rounded-2xl" disabled={!valid || add.isPending} onClick={() => add.mutate()}><Thermometer className="h-4 w-4" /> ثبت دما</Button>
        </Card>
      )}
      {list.isError ? <ErrorState onRetry={() => list.refetch()} /> : !list.data ? <ListSkeleton /> : list.data.readings.length ? (
        <div className="space-y-2">
          {list.data.readings.map(r => (
            <Card key={r.id}>
              <div className="flex items-center gap-2">
                <b dir="ltr" className="text-lg">{fa(r.tempC)}°C</b>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{r.staffName} · {dateTimeFa(r.createdAt)}{r.note && ` · ${r.note}`}</span>
                <Tag tone={r.outOfRange ? 'bad' : 'ok'}>{r.outOfRange ? 'خارج از محدوده' : 'مجاز'}</Tag>
              </div>
            </Card>
          ))}
        </div>
      ) : <Empty>هنوز دمایی ثبت نشده</Empty>}
    </div>
  );
}
