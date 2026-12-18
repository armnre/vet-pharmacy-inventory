import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { getControlledRegister } from '../../../lib/compliance.functions';
import { useSession } from '../../../lib/session';
import { dateTimeFa, fa } from '../../../lib/jalali';
import { exportXlsxMulti } from '../../../lib/excel';
import { BackHeader } from '../../../components/BackHeader';
import { ListSkeleton, RoleGate } from '../../../components/RoleGate';
import { ErrorState } from '../../../components/ds';
import { Card, Empty, Section, Serial } from '../../../components/ui-bits';

export const Route = createFileRoute('/_app/more/controlled')({
  component: () => (
    <RoleGate roles={['admin', 'keeper', 'viewer']}>
      <Controlled />
    </RoleGate>
  ),
});

function Controlled() {
  const { q } = useSession();
  const r = useQuery({ queryKey: ['packages', 'controlled'], queryFn: () => getControlledRegister({ data: { token: q.token } }) });
  const exportIt = () =>
    r.data &&
    exportXlsxMulti('دفتر-داروهای-تحت-کنترل', [
      { name: 'موجودی', columns: ['دارو', 'محل', 'تعداد بسته'], rows: r.data.stock.map(s => [s.itemName, s.locationName, s.count]) },
      { name: 'گردش', columns: ['زمان', 'دارو', 'سریال', 'رویداد', 'محل', 'کاربر'], rows: r.data.events.map(e => [dateTimeFa(e.createdAt), e.itemName, e.serialNo, e.text, e.locationName, e.staffName]) },
    ]);
  return (
    <div>
      <BackHeader title="داروهای تحت کنترل" subtitle="دفتر موجودی و گردش بسته‌به‌بسته" action={<Button variant="outline" className="h-11 rounded-xl" disabled={!r.data} onClick={exportIt}><Download className="h-4 w-4" /> اکسل</Button>} />
      {r.isError ? <ErrorState onRetry={() => r.refetch()} /> : !r.data ? <ListSkeleton /> : !r.data.stock.length && !r.data.events.length ? (
        <Empty>دارویی «تحت کنترل» علامت نخورده؛ از کاتالوگ داروها تنظیم کنید (فقط مدیر)</Empty>
      ) : (
        <>
          <Section title="موجودی">
            <div className="grid gap-2 lg:grid-cols-2">{r.data.stock.map(s => <Card key={s.itemName + s.locationName}><div className="flex justify-between gap-2"><b className="truncate">{s.itemName}</b><span>{s.locationName} · {fa(s.count)} بسته</span></div></Card>)}</div>
          </Section>
          <Section title="آخرین گردش‌ها">
            <div className="space-y-2">{r.data.events.map((e, i) => <Card key={i}><div className="text-sm"><b>{e.itemName}</b> · <Serial>{e.serialNo}</Serial> · {e.text}</div><div className="text-xs text-muted-foreground">{e.locationName} · {e.staffName} · {dateTimeFa(e.createdAt)}</div></Card>)}</div>
          </Section>
        </>
      )}
    </div>
  );
}
