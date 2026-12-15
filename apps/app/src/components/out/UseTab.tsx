import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Globe2, Trash2 } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Textarea } from '@project/components/ui/textarea';
import { checkForUse, consumePackages, type PkgView } from '../../lib/ops.functions';
import { getSystemSettings } from '../../lib/settings.functions';
import { geoErrorText, geoNoticeSeen, getPosition, markGeoNotice, type GeoAttempt } from '../../lib/geoCapture';
import type { GeoInput } from '../../lib/geo';
import { useSession } from '../../lib/session';
import { fa, isoToJalali } from '../../lib/jalali';
import { Card, Empty, Row, Serial, StatusTag } from '../ui-bits';
import { ScanInput } from '../ScanInput';
import { useConfirm } from '../useConfirm';

/** Notice (first request) and "record an exception with a reason" — both real, both dismissible. */
type GeoFlow = { phase: 'notice' } | { phase: 'exception'; error: string } | null;

export function UseTab() {
  const { q, locInfo } = useSession();
  const qc = useQueryClient();
  const [cart, setCart] = useState<PkgView[]>([]);
  const [usedFor, setUsedFor] = useState('');
  const [dialog, ask] = useConfirm();
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => getSystemSettings({ data: { token: q.token } }), staleTime: 30_000 });
  const st = settings.data;
  const geoNeeded = Boolean(st && (st.geoRecord || st.geoEnforce) && st.geoOps.includes('use'));

  // --- geolocation flow ----------------------------------------------------
  const [geoFlow, setGeoFlow] = useState<GeoFlow>(null);
  const [exceptionReason, setExceptionReason] = useState('');
  const flowResolve = useRef<((v: string | 'cancel') => void) | null>(null);
  const askFlow = (flow: GeoFlow) =>
    new Promise<string | 'cancel'>(res => {
      setExceptionReason('');
      flowResolve.current = res;
      setGeoFlow(flow);
    });
  const closeFlow = (v: string | 'cancel') => {
    setGeoFlow(null);
    const r = flowResolve.current;
    flowResolve.current = null;
    r?.(v);
  };

  const add = useMutation({
    mutationFn: (code: string) => checkForUse({ data: { ...q, code } }),
    onSuccess: p => setCart(c => (c.some(x => x.id === p.id) ? c : [...c, p])),
    onError: e => toast.error(e.message),
  });
  const consume = useMutation({
    mutationFn: (v: { confirmWithdrawal: boolean; geo?: GeoInput; exceptionReason?: string }) => {
      // an exception travels with the (possibly missing) position, in one payload
      const geo: GeoInput | undefined = v.exceptionReason ? { ...(v.geo ?? {}), exceptionReason: v.exceptionReason } : v.geo;
      return consumePackages({ data: { ...q, packageIds: cart.map(p => p.id), confirmWithdrawal: v.confirmWithdrawal, usedFor: usedFor.trim(), geo } });
    },
    onSuccess: r => {
      toast.success(`مصرف ${fa(r.count)} بسته ثبت شد`);
      setCart([]);
      setUsedFor('');
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });

  /** Captures the position of this very operation, then hands over to the server. */
  const runConsume = async (confirmWithdrawal: boolean) => {
    let geo: GeoInput | undefined;
    let exception: string | undefined;
    if (geoNeeded && st) {
      let attempt: GeoAttempt = { ok: false, error: 'denied' };
      const seen = geoNoticeSeen();
      const answer = seen ? 'ok' : await askFlow({ phase: 'notice' });
      if (answer !== 'cancel') {
        if (!seen) markGeoNotice();
        attempt = await getPosition();
      }
      if (!attempt.ok) {
        const why = answer === 'cancel' ? geoErrorText('denied') : geoErrorText(attempt.error);
        if (st.geoEnforce && st.geoAllowException) {
          const reason = await askFlow({ phase: 'exception', error: why });
          if (reason === 'cancel') return; // the operator aborted the operation
          exception = reason;
        } else if (st.geoEnforce) {
          // No exception allowed: ask anyway — the server answers with the authoritative message.
          toast.error(why);
        }
      } else {
        geo = attempt.geo;
      }
    }
    consume.mutate({ confirmWithdrawal, geo, exceptionReason: exception });
  };

  const submit = () => {
    const w = [...new Map(cart.filter(p => p.withdrawalDays > 0).map(p => [p.itemId, p])).values()];
    if (!w.length) return void runConsume(false);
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
      onConfirm: () => void runConsume(true),
    });
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">QR بسته‌ها را پشت‌سرهم در {locInfo.name} اسکن کنید.</p>
      {geoNeeded && st && (
        <p className="flex items-center gap-1.5 rounded-2xl bg-secondary px-3 py-2 text-xs font-medium text-secondary-foreground">
          <Globe2 className="h-4 w-4 shrink-0" />
          {st.geoEnforce
            ? `ثبت مصرف فقط داخل محدودهٔ مجاز (دقت حداکثر ${fa(st.geoAccuracyM)} متر)${st.geoAllowException ? '؛ در صورت نیاز، ثبت استثنا با ذکر علت ممکن است' : ''}`
            : 'موقعیت مکانی در لحظهٔ ثبت مصرف ذخیره می‌شود (بدون ردیابی دائمی)'}
        </p>
      )}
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
        <div className="space-y-1.5">
          <label htmlFor="used-for" className="text-sm font-semibold">مصرف برای (مزرعه، سالن یا دام)</label>
          <Input id="used-for" value={usedFor} onChange={e => setUsedFor(e.target.value)} placeholder="مثلاً مزرعه نمونه · سالن ۳" className="h-12 rounded-2xl border-[1.5px]" />
        </div>
      )}
      {cart.length > 0 && (
        <Button onClick={submit} disabled={consume.isPending || usedFor.trim().length < 2} className="h-[52px] w-full rounded-2xl text-base">
          ثبت مصرف {fa(cart.length)} بسته
        </Button>
      )}
      {dialog}
      <GeoPrompt flow={geoFlow} reason={exceptionReason} setReason={setExceptionReason} onClose={closeFlow} />
    </div>
  );
}

function GeoPrompt({
  flow,
  reason,
  setReason,
  onClose,
}: {
  flow: GeoFlow;
  reason: string;
  setReason: (v: string) => void;
  onClose: (v: string | 'cancel') => void;
}) {
  if (!flow) return null;
  if (flow.phase === 'notice') {
    return (
      <div role="dialog" aria-modal="true" aria-label="اطلاع‌رسانی موقعیت مکانی" className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
        <div className="w-full max-w-sm rounded-3xl bg-card p-5 shadow-xl">
          <h3 className="text-base font-extrabold">ثبت موقعیت مکانی عملیات</h3>
          <p className="mt-2 text-sm leading-7 text-muted-foreground">
            برای ثبت موقعیت مکانی عملیات، مرورگر از شما اجازه می‌خواهد. موقعیت فقط در لحظهٔ ثبت عملیات ذخیره می‌شود؛ ردیابی دائمی در کار نیست.
          </p>
          <div className="mt-4 flex gap-2">
            <Button className="h-[52px] flex-1 rounded-2xl" onClick={() => onClose('ok')}>ادامه</Button>
            <Button variant="outline" className="h-[52px] flex-1 rounded-2xl" onClick={() => onClose('cancel')}>انصراف</Button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div role="dialog" aria-modal="true" aria-label="ثبت استثنا" className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
      <div className="w-full max-w-sm rounded-3xl bg-card p-5 shadow-xl">
        <h3 className="text-base font-extrabold">ثبت استثنا با ذکر علت</h3>
        <p className="mt-2 text-sm leading-7 text-muted-foreground">{flow.error}</p>
        <label htmlFor="geo-exception" className="mt-3 block text-sm font-semibold">علت (اجباری)</label>
        <Textarea
          id="geo-exception"
          value={reason}
          onChange={e => setReason(e.target.value)}
          rows={3}
          placeholder="مثلاً آنتن ضعیف است؛ عملیات در محوطهٔ داخلی انجام شد"
          className="mt-1 rounded-2xl border-[1.5px]"
        />
        <div className="mt-4 flex gap-2">
          <Button className="h-[52px] flex-1 rounded-2xl" disabled={reason.trim().length < 3} onClick={() => onClose(reason.trim())}>ثبت استثنا</Button>
          <Button variant="outline" className="h-[52px] flex-1 rounded-2xl" onClick={() => onClose('cancel')}>انصراف</Button>
        </div>
      </div>
    </div>
  );
}
