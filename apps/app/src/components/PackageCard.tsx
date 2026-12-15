import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, ArrowLeftRight, CheckCheck, Timer, Trash } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { Input } from '@project/components/ui/input';
import { consumePackages, disposePackage, lookupCode, recallBatch, transferPackage } from '../lib/ops.functions';
import { useSession } from '../lib/session';
import { dateTimeFa, fa, isoToJalali } from '../lib/jalali';
import { DISPOSE_REASONS } from '../lib/constants';
import { Card, Row, Section, Serial, StatusTag } from './ui-bits';
import { useConfirm } from './useConfirm';

type Data = Extract<Awaited<ReturnType<typeof lookupCode>>, { kind: 'package' }>;

export function PackageCard({ data }: { data: Data }) {
  const { pkg: p, history } = data;
  const { q, can, loc } = useSession();
  const qc = useQueryClient();
  const [dialog, ask] = useConfirm();
  const [form, setForm] = useState<null | 'use' | 'dispose' | 'recall'>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const done = (msg: string) => () => {
    toast.success(msg);
    setForm(null);
    setReason('');
    setNote('');
    return qc.invalidateQueries();
  };
  const onError = (e: Error) => toast.error(e.message);
  const use = useMutation({ mutationFn: (c: boolean) => consumePackages({ data: { ...q, packageIds: [p.id], confirmWithdrawal: c, usedFor: reason.trim() } }), onSuccess: done('مصرف ثبت شد'), onError });
  const dispose = useMutation({ mutationFn: () => disposePackage({ data: { ...q, packageId: p.id, reason, note } }), onSuccess: done('معدوم‌سازی ثبت شد'), onError });
  const move = useMutation({ mutationFn: (to: string) => transferPackage({ data: { ...q, packageId: p.id, to } }), onSuccess: done('انتقال ثبت شد'), onError });
  const recall = useMutation({ mutationFn: () => recallBatch({ data: { token: q.token, packageId: p.id, reason } }), onSuccess: r => done(`فراخوان ثبت شد (${fa(r.count)} بسته)`)(), onError });

  const here = p.locationId === loc;
  const usable = here && (p.status === 'active' || p.status === 'near') && can('admin', 'keeper', 'branch');
  const disposable = here && ['active', 'near', 'expired', 'recalled', 'missing'].includes(p.status) && can('admin', 'keeper');
  const movable = here && ['active', 'near', 'expired', 'recalled'].includes(p.status) && can('admin', 'keeper', 'branch') && p.transferTargets.length > 0;
  const recallable = !p.recallFlag && !['used', 'disposed'].includes(p.status) && can('admin', 'keeper');

  const onUse = () => {
    setReason('');
    setForm('use');
  };
  const confirmUse = () =>
    p.withdrawalDays
      ? ask({
          title: 'هشدار دوره منع مصرف',
          body: `این دارو دوره منع مصرف ${fa(p.withdrawalDays)} روزه دارد (دام مولد غذا). به دامدار اطلاع داده شد و ادامه می‌دهید؟`,
          onConfirm: () => use.mutate(true),
        })
      : use.mutate(false);

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <b className="text-lg">{p.itemName}</b>
          <StatusTag status={p.status} />
          {p.recallFlag && p.status !== 'recalled' && <StatusTag status="recalled" />}
        </div>
        <div className="mt-1 grid gap-0.5 text-sm text-muted-foreground">
          <span>سریال <Serial>{p.serial}</Serial> · بچ <span dir="ltr" className="font-mono">{p.batchNumber}</span></span>
          <span>انقضا {isoToJalali(p.expiryDate)} · محل: {p.locationName}</span>
          {p.withdrawalDays > 0 && (
            <span className="flex items-center gap-1 font-semibold text-warning">
              <Timer className="h-4 w-4" /> دوره منع مصرف: {fa(p.withdrawalDays)} روز
            </span>
          )}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {usable && <Button className="h-[52px] rounded-2xl" onClick={onUse}><CheckCheck className="h-5 w-5" /> مصرف</Button>}
          {movable && p.transferTargets.map(t => (
            <Button key={t.id} variant="outline" className="h-[52px] rounded-2xl" onClick={() => move.mutate(t.id)}><ArrowLeftRight className="h-5 w-5" /> انتقال به {t.name}</Button>
          ))}
          {disposable && <Button variant="outline" className="h-[52px] rounded-2xl text-destructive" onClick={() => { setReason(p.status === 'expired' ? 'انقضا' : ''); setForm('dispose'); }}><Trash className="h-5 w-5" /> معدوم‌سازی</Button>}
          {recallable && <Button variant="outline" className="h-[52px] rounded-2xl text-destructive" onClick={() => { setReason(''); setForm('recall'); }}><AlertTriangle className="h-5 w-5" /> فراخوان بچ</Button>}
        </div>
        {!here && p.inMyLocations && <p className="mt-3 text-xs text-muted-foreground">برای عملیات، محل جاری را به «{p.locationName}» تغییر دهید.</p>}
      </Card>
      <Section title="تاریخچه">
        <Card className="py-1">
          {history.map(h => (
            <Row key={h.id} aside={<span className="text-xs">{dateTimeFa(h.createdAt)}</span>}>
              <div className="text-sm">{h.text}</div>
              <div className="text-xs text-muted-foreground">{h.staffName}{h.location !== '—' ? ` · ${h.location}` : ''}</div>
            </Row>
          ))}
        </Card>
      </Section>

      <Dialog open={form !== null} onOpenChange={v => !v && setForm(null)}>
        <DialogContent dir="rtl" className="w-[92%] max-w-sm rounded-3xl">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>{form === 'use' ? `مصرف ${p.serial}` : form === 'dispose' ? `معدوم‌سازی ${p.serial}` : `فراخوان بچ ${p.batchNumber}`}</DialogTitle>
          </DialogHeader>
          {form === 'recall' && <p className="rounded-xl bg-danger-soft p-3 text-sm text-destructive">همه بسته‌های این بچ در همه محل‌ها (حتی در راه و داخل جعبه) مسدود می‌شوند.</p>}
          {form === 'dispose' && (
            <div className="flex flex-wrap gap-2">
              {DISPOSE_REASONS.map(r => (
                <button key={r} onClick={() => setReason(r)} className={`min-h-11 rounded-full border px-4 text-sm ${reason === r ? 'border-primary bg-secondary text-primary' : ''}`}>{r}</button>
              ))}
            </div>
          )}
          {form === 'use' ? (
            <>
              <label htmlFor="pkg-used-for" className="text-sm font-semibold">مصرف برای (مزرعه، سالن یا دام)</label>
              <Input id="pkg-used-for" className="h-[52px] rounded-2xl" placeholder="مثلاً مزرعه نمونه · سالن ۳" value={reason} onChange={e => setReason(e.target.value)} />
              <Button className="h-[52px] rounded-2xl" disabled={reason.trim().length < 2 || use.isPending} onClick={confirmUse}>
                تایید مصرف
              </Button>
            </>
          ) : (
            <>
          <Input className="h-[52px] rounded-2xl" aria-label={form === 'recall' ? 'علت فراخوان' : 'توضیح'} placeholder={form === 'recall' ? 'علت فراخوان' : 'توضیح (اختیاری)'} value={form === 'recall' ? reason : note} onChange={e => (form === 'recall' ? setReason(e.target.value) : setNote(e.target.value))} />
          <Button
            className="h-[52px] rounded-2xl bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={(form === 'recall' ? reason.trim().length < 2 : !reason) || dispose.isPending || recall.isPending}
            onClick={() => (form === 'dispose' ? dispose.mutate() : recall.mutate())}
          >
            {form === 'dispose' ? 'تایید معدوم‌سازی' : 'تایید فراخوان'}
          </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
      {dialog}
    </>
  );
}
