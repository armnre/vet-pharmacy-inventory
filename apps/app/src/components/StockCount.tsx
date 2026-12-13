import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import { Progress } from '@project/components/ui/progress';
import { applyStockCount, scanStockCount, setStockCountStatus } from '../lib/counts.functions';
import { useSession } from '../lib/session';
import { fa } from '../lib/jalali';
import { Card, Empty, Row, Section, Serial } from './ui-bits';
import { ScanInput } from './ScanInput';
import { useConfirm } from './useConfirm';

type Count = NonNullable<Awaited<ReturnType<typeof import('../lib/counts.functions').getStockCount>>>;

export function StockCount({ count: c }: { count: Count }) {
  const { q, locInfo, can } = useSession();
  const qc = useQueryClient();
  const [dialog, ask] = useConfirm();
  const refresh = () => qc.invalidateQueries({ queryKey: ['counts'] });
  const scan = useMutation({
    mutationFn: (code: string) => scanStockCount({ data: { ...q, code } }),
    onSuccess: r => {
      if (r.duplicate) toast(`${r.serial} قبلاً شمرده شده`);
      return refresh();
    },
    onError: e => toast.error(e.message),
  });
  const status = useMutation({
    mutationFn: (action: 'finish' | 'reopen' | 'cancel') => setStockCountStatus({ data: { ...q, action } }),
    onSuccess: refresh,
    onError: e => toast.error(e.message),
  });
  const apply = useMutation({
    mutationFn: () => applyStockCount({ data: q }),
    onSuccess: r => {
      toast.success(`موجودی اصلاح شد: ${fa(r.missing)} مفقود، ${fa(r.fixed)} اصلاح محل`);
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });
  const writer = can('admin', 'keeper', 'branch');

  if (c.status === 'open')
    return (
      <div className="space-y-3">
        <Card>
          <b>انبارگردانی {locInfo.name}</b>
          <div className="mt-1 text-sm text-muted-foreground">
            {fa(c.scannedCount)} اسکن شده از {fa(c.expectedCount)} بسته ثبت‌شده · {c.staffName}
          </div>
          <Progress value={c.expectedCount ? (Math.min(c.scannedCount, c.expectedCount) / c.expectedCount) * 100 : 0} className="mt-3 h-2" />
        </Card>
        {writer && <ScanInput continuous busy={scan.isPending} onCode={code => scan.mutateAsync(code).catch(() => {})} />}
        <Card className="py-1">
          {c.groups.length ? c.groups.map(g => (
            <Row key={g.key} aside={<b className={g.found === g.total ? 'text-success' : ''}>{fa(g.found)} از {fa(g.total)}</b>}>
              {g.itemName} · بچ <span dir="ltr" className="font-mono">{g.batchNumber}</span>
            </Row>
          )) : <div className="py-4 text-center text-sm text-muted-foreground">بسته‌ای در این محل ثبت نشده</div>}
        </Card>
        {writer && (
          <div className="flex gap-2">
            <Button className="h-[52px] flex-1 rounded-2xl" onClick={() => status.mutate('finish')} disabled={status.isPending}>
              پایان شمارش
            </Button>
            <Button variant="outline" className="h-[52px] flex-1 rounded-2xl" onClick={() => ask({ title: 'انبارگردانی لغو شود؟', body: 'اسکن‌های انجام‌شده پاک می‌شوند.', danger: true, confirm: 'لغو انبارگردانی', onConfirm: () => status.mutate('cancel') })}>
              لغو
            </Button>
          </div>
        )}
        {dialog}
      </div>
    );

  return (
    <div>
      <Card>
        <b>نتیجه شمارش {locInfo.name}</b>
        <div className="mt-1 text-sm text-muted-foreground">پیش از ثبت، فهرست‌ها را بررسی کنید.</div>
      </Card>
      <Section title={`ناموجود (${fa(c.missing.length)})`}>
        {c.missing.length ? <Card className="py-1">{c.missing.map(p => <Row key={p.id} aside={<Serial>{p.serial}</Serial>}>{p.itemName}</Row>)}</Card> : <Empty>مغایرتی نیست</Empty>}
      </Section>
      <Section title={`اضافی یا جابه‌جا (${fa(c.extra.length)})`}>
        {c.extra.length ? (
          <Card className="py-1">{c.extra.map(p => <Row key={p.id} aside={<Serial>{p.serial}</Serial>}>{p.itemName}<div className="text-xs text-muted-foreground">ثبت‌شده در {p.location}</div></Row>)}</Card>
        ) : (
          <Empty>بسته اضافی پیدا نشد</Empty>
        )}
      </Section>
      {writer && (
        <div className="mt-4 flex gap-2">
          <Button className="h-[52px] flex-1 rounded-2xl" disabled={apply.isPending} onClick={() => ask({ title: 'نتیجه ثبت و موجودی اصلاح شود؟', body: 'ناموجودها «مفقود» و بسته‌های جابه‌جا به این محل منتقل می‌شوند.', onConfirm: () => apply.mutate() })}>
            ثبت نتیجه و اصلاح موجودی
          </Button>
          <Button variant="outline" className="h-[52px] rounded-2xl" onClick={() => status.mutate('reopen')}>
            ادامه شمارش
          </Button>
        </div>
      )}
      {dialog}
    </div>
  );
}
