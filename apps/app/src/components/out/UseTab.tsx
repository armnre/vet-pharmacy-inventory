import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { checkForUse, consumePackages, type PkgView } from '../../lib/ops.functions';
import { useSession } from '../../lib/session';
import { fa, isoToJalali } from '../../lib/jalali';
import { Card, Empty, Row, Serial, StatusTag } from '../ui-bits';
import { ScanInput } from '../ScanInput';
import { useConfirm } from '../useConfirm';

export function UseTab() {
  const { q, locInfo } = useSession();
  const qc = useQueryClient();
  const [cart, setCart] = useState<PkgView[]>([]);
  const [dialog, ask] = useConfirm();
  const add = useMutation({
    mutationFn: (code: string) => checkForUse({ data: { ...q, code } }),
    onSuccess: p => setCart(c => (c.some(x => x.id === p.id) ? c : [...c, p])),
    onError: e => toast.error(e.message),
  });
  const consume = useMutation({
    mutationFn: (confirmWithdrawal: boolean) => consumePackages({ data: { ...q, packageIds: cart.map(p => p.id), confirmWithdrawal } }),
    onSuccess: r => {
      toast.success(`مصرف ${fa(r.count)} بسته ثبت شد`);
      setCart([]);
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });
  const submit = () => {
    const w = [...new Map(cart.filter(p => p.withdrawalDays > 0).map(p => [p.itemId, p])).values()];
    if (!w.length) return consume.mutate(false);
    ask({
      title: 'هشدار دوره منع مصرف',
      body: (
        <div>
          این داروها برای دام مولد غذا دوره منع مصرف دارند:
          <ul className="mt-2 list-inside list-disc font-semibold text-foreground">
            {w.map(p => (
              <li key={p.itemId}>
                {p.itemName}: {fa(p.withdrawalDays)} روز
              </li>
            ))}
          </ul>
          <div className="mt-2">به دامدار اطلاع داده شد و ادامه می‌دهید؟</div>
        </div>
      ),
      confirm: 'تایید و ثبت مصرف',
      onConfirm: () => consume.mutate(true),
    });
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">QR بسته‌ها را پشت‌سرهم در {locInfo.name} اسکن کنید.</p>
      <ScanInput continuous busy={add.isPending} onCode={c => add.mutateAsync(c).catch(() => {})} />
      {cart.length ? (
        <Card className="py-1">
          {cart.map(p => (
            <Row
              key={p.id}
              aside={
                <button aria-label="حذف" onClick={() => setCart(c => c.filter(x => x.id !== p.id))} className="grid h-11 w-11 place-items-center rounded-xl text-destructive">
                  <Trash2 className="h-5 w-5" />
                </button>
              }
            >
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-sm">{p.itemName}</b> <StatusTag status={p.status} />
              </div>
              <div className="text-xs text-muted-foreground">
                <Serial>{p.serial}</Serial> · بچ {p.batchNumber} · {isoToJalali(p.expiryDate)}
                {p.withdrawalDays > 0 && <span className="text-warning"> · منع مصرف {fa(p.withdrawalDays)} روز</span>}
              </div>
            </Row>
          ))}
        </Card>
      ) : (
        <Empty>هنوز بسته‌ای اسکن نشده</Empty>
      )}
      {cart.length > 0 && (
        <Button onClick={submit} disabled={consume.isPending} className="h-[52px] w-full rounded-2xl text-base">
          ثبت مصرف {fa(cart.length)} بسته
        </Button>
      )}
      {dialog}
    </div>
  );
}
