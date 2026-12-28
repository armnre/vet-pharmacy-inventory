import { ErrorState } from '../ds';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, ChevronLeft, ScanLine, TriangleAlert } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { checkInbound, findInboundBox, getShipping, receiveShipment } from '../../lib/shipping.functions';
import { useSession } from '../../lib/session';
import { dateTimeFa, fa, normDigits } from '../../lib/jalali';
import { Card, Empty, Serial } from '../ui-bits';
import { ScanInput } from '../ScanInput';
import { ListSkeleton } from '../RoleGate';
import { useConfirm } from '../useConfirm';
import { Stepper } from '../ds';

const IN_STEPS = ['باز کردن جعبه', 'بررسی محتویات', 'تأیید دریافت'];

type Group = { key: string; name: string; batch: string; ids: string[]; scanned: number };

export function InboundTab() {
  const { q } = useSession();
  const qc = useQueryClient();
  const [dialog, ask] = useConfirm();
  const data = useQuery({ queryKey: ['shipments', q.loc], queryFn: () => getShipping({ data: q }) });
  const [boxId, setBoxId] = useState<string | null>(null);
  const [mismatch, setMismatch] = useState<Record<string, string>>({});
  const [scanOpen, setScanOpen] = useState(false);
  const onErr = (e: Error) => toast.error(e.message);
  useEffect(() => {
    setMismatch({});
    setScanOpen(false);
  }, [boxId]);
  const check = useMutation({
    mutationFn: (code: string) => checkInbound({ data: { ...q, shipmentId: boxId!, code } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['shipments'] }),
    onError: onErr,
  });
  const done = useMutation({
    mutationFn: (v: { mode: 'all' | 'mark'; missingIds?: string[] }) => receiveShipment({ data: { ...q, shipmentId: boxId!, mode: v.mode, missingIds: v.missingIds } }),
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

  const checkedSet = new Set(box.checked);
  const map = new Map<string, Group>();
  box.packages.forEach(p => {
    const key = `${p.itemName}|${p.batchNumber}`;
    const g = map.get(key) ?? { key, name: p.itemName, batch: p.batchNumber, ids: [], scanned: 0 };
    g.ids.push(p.id);
    if (checkedSet.has(p.id)) g.scanned++;
    map.set(key, g);
  });
  const groups = [...map.values()];
  const receivedOf = (g: Group) => {
    const raw = mismatch[g.key];
    if (raw === undefined) return g.ids.length;
    const n = Number(normDigits(raw));
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(g.ids.length - 1, Math.floor(n));
  };
  const missingIds = groups.flatMap(g => {
    if (mismatch[g.key] === undefined) return [];
    const missCount = g.ids.length - receivedOf(g);
    // Unscanned packages are the first candidates for "missing"; scanned ones next.
    const ordered = [...g.ids].sort((a, b) => Number(checkedSet.has(a)) - Number(checkedSet.has(b)));
    return ordered.slice(0, missCount);
  });
  const missTotal = missingIds.length;
  const toggle = (g: Group) => {
    setMismatch(prev => {
      const next = { ...prev };
      if (next[g.key] === undefined) next[g.key] = String(g.ids.length - 1);
      else delete next[g.key];
      return next;
    });
  };
  const submit = () => {
    if (!missTotal) {
      ask({ title: 'تأیید دریافت همهٔ بسته‌ها؟', body: `همه ${fa(box.packages.length)} بسته سالم رسیده‌اند و در این محل فعال می‌شوند.`, onConfirm: () => done.mutate({ mode: 'all' }) });
      return;
    }
    ask({
      title: 'ثبت دریافت با مغایرت؟',
      body: `${fa(missTotal)} بسته «مفقود» ثبت می‌شود و ${fa(box.packages.length - missTotal)} بسته سالم فعال می‌شود.`,
      danger: true,
      onConfirm: () => done.mutate({ mode: 'mark', missingIds }),
    });
  };

  return (
    <div className="space-y-3">
      <Stepper steps={IN_STEPS} current={missTotal || box.checked.length ? 2 : 1} />
      <div aria-live="polite" className={`rounded-2xl px-4 py-3 text-center ${missTotal ? 'bg-destructive/10' : 'bg-secondary'}`}>
        {missTotal ? (
          <>
            <b className="text-2xl text-destructive">{fa(missTotal)} مغایرت</b>
            <span className="ms-2 text-sm text-destructive">از {fa(box.packages.length)} بسته</span>
          </>
        ) : (
          <>
            <b className="text-2xl text-success">{fa(box.packages.length)} بسته سالم</b>
            <span className="ms-2 text-sm text-secondary-foreground">آمادهٔ تأیید</span>
          </>
        )}
      </div>
      <Card>
        <Serial>{box.waybill}</Serial> از {box.from}
        {box.sender && <div className="text-sm">فرستنده: {box.sender}</div>}
        {box.recipient && <div className="text-sm">تحویل‌گیرنده: {box.recipient}</div>}
        {box.note && <div className="text-sm">توضیح: {box.note}</div>}
        <div className="text-sm text-muted-foreground">محتویات جعبه را با فهرست زیر مقایسه کنید.</div>
      </Card>
      <p className="rounded-2xl bg-muted/60 p-3 text-sm">
        <b>پیش‌فرض: همهٔ اقلام سالم رسیده‌اند.</b> فقط اگر قلم یا بسته‌ای کم بود، روی «ثبت مغایرت» همان قلم بزنید تا «مفقود» ثبت شود.
      </p>
      <div className="space-y-2">
        {groups.map(g => {
          const marked = mismatch[g.key] !== undefined;
          const got = receivedOf(g);
          const miss = g.ids.length - got;
          return (
            <div key={g.key} className={`rounded-2xl border p-3 ${marked ? 'border-destructive/50 bg-destructive/5' : 'bg-card'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <b className="block truncate">{g.name}</b>
                  <div className="text-xs text-muted-foreground">
                    بچ <span dir="ltr" className="font-mono">{g.batch}</span> · {fa(g.ids.length)} بسته
                    {g.scanned > 0 && <> · اسکن‌شده: {fa(g.scanned)} از {fa(g.ids.length)}</>}
                  </div>
                </div>
                <Button
                  type="button"
                  variant={marked ? 'destructive' : 'outline'}
                  className="h-[52px] shrink-0 rounded-2xl px-3"
                  aria-pressed={marked}
                  onClick={() => toggle(g)}
                >
                  {marked ? <TriangleAlert className="h-4 w-4" /> : null}
                  {marked ? 'مغایرت ثبت شد' : 'ثبت مغایرت'}
                </Button>
              </div>
              {marked && (
                <div className="mt-3 space-y-2 border-t border-destructive/20 pt-3">
                  {g.ids.length > 1 ? (
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={`got-${g.key}`} className="text-sm font-semibold">تعداد دریافتی از {fa(g.ids.length)} بسته</label>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          className="h-[52px] w-[52px] rounded-2xl p-0 text-lg"
                          aria-label="کاهش دریافتی"
                          disabled={got <= 0}
                          onClick={() => setMismatch(p => ({ ...p, [g.key]: String(got - 1) }))}
                        >−</Button>
                        <Input
                          id={`got-${g.key}`}
                          className="h-[52px] w-16 rounded-2xl text-center text-lg font-bold"
                          inputMode="numeric"
                          value={String(got)}
                          onChange={e => setMismatch(p => ({ ...p, [g.key]: e.target.value }))}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          className="h-[52px] w-[52px] rounded-2xl p-0 text-lg"
                          aria-label="افزایش دریافتی"
                          disabled={got >= g.ids.length - 1}
                          onClick={() => setMismatch(p => ({ ...p, [g.key]: String(got + 1) }))}
                        >+</Button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm">این بسته مفقود ثبت می‌شود.</p>
                  )}
                  <p className="text-xs font-semibold text-destructive">{fa(miss)} بسته از این قلم «مفقود» ثبت می‌شود{g.scanned > 0 && got < g.scanned ? ' (بسته‌های اسکن‌نشده اولویت دارند)' : ''}.</p>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div>
        <Button type="button" variant="ghost" className="h-[52px] w-full rounded-2xl" aria-expanded={scanOpen} onClick={() => setScanOpen(v => !v)}>
          <ScanLine className="h-5 w-5" /> اسکن بسته‌ها برای راهنما (اختیاری)
        </Button>
        {scanOpen && (
          <div className="mt-2 space-y-2">
            <p className="text-xs text-muted-foreground">اسکن فقط برای کمک به شمارش است؛ دریافت با دکمهٔ پایین ثبت می‌شود و اقلام بدون مغایرت کامل تأیید می‌شوند.</p>
            <ScanInput continuous busy={check.isPending} onCode={c => check.mutateAsync(c).catch(() => {})} />
          </div>
        )}
      </div>
      <Button className="h-[52px] w-full rounded-2xl text-base" disabled={done.isPending} onClick={submit}>
        {missTotal ? <TriangleAlert className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
        {done.isPending ? 'در حال ثبت…' : missTotal ? `ثبت دریافت با ${fa(missTotal)} مغایرت` : `تأیید دریافت ${fa(box.packages.length)} بسته`}
      </Button>
      <Button variant="ghost" className="h-12 w-full" onClick={() => setBoxId(null)}>بازگشت به فهرست</Button>
      {dialog}
    </div>
  );
}
