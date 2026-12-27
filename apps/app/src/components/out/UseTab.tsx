import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Globe2, MapPinOff, Trash2 } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Textarea } from '@project/components/ui/textarea';
import { attachUsageVideo, checkForUse, checkUseGeo, consumePackages, type PkgView } from '../../lib/ops.functions';
import { getSystemSettings } from '../../lib/settings.functions';
import { geoErrorText, geoNoticeSeen, getPosition, markGeoNotice, type GeoAttempt } from '../../lib/geoCapture';
import type { GeoInput } from '../../lib/geo';
import { useSession } from '../../lib/session';
import { fa, isoToJalali } from '../../lib/jalali';
import { Card, Empty, Row, Serial, StatusTag } from '../ui-bits';
import { ScanInput } from '../ScanInput';
import { StepNav } from '../StepNav';
import { Stepper, StatusBadge } from '../ds';
import { VideoCapture, type RecordedVideo } from '../VideoCapture';

/** Notice (first request) and "record an exception with a reason" — both real, both dismissible. */
type GeoFlow = { phase: 'notice' } | { phase: 'exception'; error: string } | null;
const REASONS = ['درمان', 'پیشگیری / واکسن', 'ضدعفونی', 'مکمل', 'سایر'];

const toDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(new Error('خواندن فیلم ممکن نشد'));
    r.readAsDataURL(b);
  });

/** «ثبت مصرف»: check location → scan drugs → who / why / where → optional video → submit. */
export function UseTab({ initialCode }: { initialCode?: string }) {
  const { q, locInfo, me } = useSession();
  const qc = useQueryClient();
  const [cart, setCart] = useState<PkgView[]>([]);
  const [usedFor, setUsedFor] = useState('');
  const [consumer, setConsumer] = useState(`${me.name}${me.roleTitle ? ` (${me.roleTitle})` : ''}`);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [video, setVideo] = useState<RecordedVideo | null>(null);
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => getSystemSettings({ data: { token: q.token } }), staleTime: 30_000 });
  const st = settings.data;
  const geoNeeded = Boolean(st && (st.geoRecord || st.geoEnforce) && st.geoOps.includes('use'));
  const videoRequired = Boolean(st?.videoRequired);

  // --- geolocation flow ----------------------------------------------------
  const [geoFlow, setGeoFlow] = useState<GeoFlow>(null);
  const [exceptionReason, setExceptionReason] = useState('');
  const [gate, setGate] = useState<{ ok: boolean; message: string; geo?: GeoInput; exception?: string } | null>(null);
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

  /** Captures the position now; returns what the server needs (position and/or exception). */
  const capture = async (): Promise<{ geo?: GeoInput; exception?: string } | 'cancel'> => {
    if (!geoNeeded || !st) return {};
    let attempt: GeoAttempt = { ok: false, error: 'denied' };
    const seen = geoNoticeSeen();
    const answer = seen ? 'ok' : await askFlow({ phase: 'notice' });
    if (answer !== 'cancel') {
      if (!seen) markGeoNotice();
      attempt = await getPosition();
    }
    if (attempt.ok) return { geo: attempt.geo };
    const why = answer === 'cancel' ? geoErrorText('denied') : geoErrorText(attempt.error);
    if (st.geoEnforce && st.geoAllowException && me.geoRequired !== false) {
      const r = await askFlow({ phase: 'exception', error: why });
      return r === 'cancel' ? 'cancel' : { exception: r };
    }
    return {};
  };
  const withException = (geo?: GeoInput, exception?: string): GeoInput | undefined => (exception ? { ...(geo ?? {}), exceptionReason: exception } : geo);

  const check = useMutation({
    mutationFn: async () => {
      const c = await capture();
      if (c === 'cancel') return null;
      const r = await checkUseGeo({ data: { ...q, geo: withException(c.geo, c.exception) } });
      return { ...r, ...c };
    },
    onSuccess: r => r && setGate(r),
    onError: e => toast.error(e.message),
  });
  // start: check right away so the operator knows whether consumption is open here
  useEffect(() => {
    if (st && !gate && !check.isPending) check.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st, q.loc]);

  const add = useMutation({
    mutationFn: (code: string) => checkForUse({ data: { ...q, code } }),
    onSuccess: p => setCart(c => (c.some(x => x.id === p.id) ? c : [...c, p])),
    onError: e => toast.error(e.message),
  });
  useEffect(() => {
    if (initialCode) add.mutate(initialCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCode]);

  const consume = useMutation({
    mutationFn: async (confirmWithdrawal: boolean) => {
      if (videoRequired && !video) throw new Error('ضبط فیلم برای ثبت مصرف اجباری است.');
      // fresh position at the moment of the operation
      const c = geoNeeded ? await capture() : {};
      if (c === 'cancel') throw new Error('ثبت مصرف لغو شد.');
      const base = { ...q, packageIds: cart.map(p => p.id), confirmWithdrawal, usedFor: usedFor.trim(), consumer: consumer.trim(), reason: reason.trim(), note: note.trim() || undefined, geo: withException(c.geo, c.exception) };
      if (videoRequired && video) {
        // Required mode (C5): the video travels with the consumption so the server stores both or neither.
        const r = await consumePackages({ data: { ...base, video: { name: video.name, data: await toDataUrl(video.blob), durationSec: video.durationSec } } });
        return { ...r, videoFailed: false };
      }
      const r = await consumePackages({ data: base });
      let videoFailed = false;
      if (video) {
        try {
          await attachUsageVideo({ data: { ...q, usageId: r.usageId, name: video.name, data: await toDataUrl(video.blob), durationSec: video.durationSec } });
        } catch (e) {
          videoFailed = true;
          toast.error(`مصرف ثبت شد ولی فیلم بارگذاری نشد: ${e instanceof Error ? e.message : ''}`);
        }
      }
      return { ...r, videoFailed };
    },
    onSuccess: r => {
      toast.success(`مصرف ${fa(r.count)} بسته ثبت شد${video && !r.videoFailed ? ' (با فیلم)' : ''}.`);
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });

  const withdrawal = [...new Map(cart.filter(p => p.withdrawalDays > 0).map(p => [p.itemId, p])).values()];
  const [informed, setInformed] = useState(false);
  const [step, setStep] = useState(0);
  // the location step clears itself once the check passes, so the operator lands on scanning
  useEffect(() => {
    if (step === 0 && gate?.ok) setStep(1);
  }, [gate, step]);

  if (me.canConsume === false) return <Empty>نقش شما ({me.roleTitle}) اجازه‌ی ثبت مصرف ندارد.</Empty>;
  const blocked = Boolean(gate && !gate.ok);
  const detailsOk = usedFor.trim().length >= 2 && consumer.trim().length >= 2 && reason.trim().length >= 2;
  const reset = () => { setCart([]); setUsedFor(''); setReason(''); setNote(''); setVideo(null); setInformed(false); setStep(1); };

  return (
    <div className="space-y-4">
      <Stepper steps={USE_STEPS} current={step} />
      {step === 0 && (
        <div className={`flex items-start gap-2 rounded-2xl px-3 py-3 text-sm font-medium ${blocked ? 'bg-destructive/10 text-destructive' : 'bg-secondary text-secondary-foreground'}`}>
          {blocked ? <MapPinOff className="mt-0.5 h-4 w-4 shrink-0" /> : gate ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <Globe2 className="mt-0.5 h-4 w-4 shrink-0" />}
          <div className="min-w-0 flex-1">
            <b>بررسی محدوده · {locInfo.name}</b>
            <div className="text-xs leading-6">{check.isPending ? 'در حال بررسی موقعیت…' : gate?.message ?? (geoNeeded ? 'موقعیت هنوز بررسی نشده است.' : 'محدودیت موقعیت برای مصرف فعال نیست.')}</div>
          </div>
          <Button size="sm" variant="outline" className="shrink-0 rounded-xl" disabled={check.isPending} onClick={() => check.mutate()}>بررسی دوباره</Button>
        </div>
      )}
      {step === 1 && (
        <div className="space-y-3">
          <ScanInput continuous busy={add.isPending} onCode={c => add.mutateAsync(c).catch(() => {})} />
          <div aria-live="polite" className="flex items-center justify-between rounded-2xl bg-secondary px-4 py-3">
            <span className="text-sm text-secondary-foreground">بسته‌های اسکن‌شده</span>
            <b className="text-2xl text-primary">{fa(cart.length)}</b>
          </div>
          {cart.length ? (
            <Card className="py-1">
              {cart.map(p => (
                <Row key={p.id} aside={<button aria-label={`حذف ${p.itemName}`} onClick={() => setCart(c => c.filter(x => x.id !== p.id))} className="grid h-11 w-11 place-items-center rounded-xl text-destructive"><Trash2 className="h-5 w-5" /></button>}>
                  <div className="flex flex-wrap items-center gap-2"><b className="text-sm">{p.itemName}</b> <StatusTag status={p.status} />{p.withdrawalDays > 0 && <StatusBadge tone="warning" icon={AlertTriangle}>منع مصرف {fa(p.withdrawalDays)} روز</StatusBadge>}</div>
                  <div className="text-xs text-muted-foreground"><Serial>{p.serial}</Serial> · بچ {p.batchNumber} · {isoToJalali(p.expiryDate)}</div>
                </Row>
              ))}
            </Card>
          ) : <Empty>هنوز بسته‌ای اسکن نشده است. QR بسته‌ها را پشت‌سرهم اسکن کنید.</Empty>}
          <StepNav onNext={() => setStep(2)} nextDisabled={!cart.length} />
        </div>
      )}
      {step === 2 && (
        <div className="space-y-3">
          <Field id="consumer" label="مصرف‌کننده (دامپزشک یا کارگر)" value={consumer} onChange={setConsumer} placeholder="نام و نقش" />
          <div>
            <span className="text-xs font-semibold text-muted-foreground">علت مصرف</span>
            <div className="mt-1 flex flex-wrap gap-2">
              {REASONS.map(r => (
                <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r === 'سایر' ? '' : r)} className={`min-h-10 rounded-full border px-3 text-sm ${reason === r ? 'border-primary bg-secondary font-semibold text-primary' : ''}`}>{r}</button>
              ))}
            </div>
            <Input aria-label="علت مصرف" className="mt-2 h-12 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30" placeholder="یا علت را بنویسید" value={reason} onChange={e => setReason(e.target.value)} />
          </div>
          <Field id="used-for" label="محل مصرف (مزرعه، سالن یا دام)" value={usedFor} onChange={setUsedFor} placeholder="مثلاً سالن ۳ · گله‌ی شیری" />
          <Textarea aria-label="توضیح" className="rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30" rows={2} placeholder="توضیح کوتاه (اختیاری)" value={note} onChange={e => setNote(e.target.value)} />
          {!detailsOk && <p className="text-caption text-muted-foreground">مصرف‌کننده، علت و محل مصرف هر کدام دست‌کم ۲ حرف باشد.</p>}
          <StepNav onBack={() => setStep(1)} onNext={() => setStep(3)} nextDisabled={!detailsOk} />
        </div>
      )}
      {step === 3 && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{videoRequired ? 'ضبط فیلم برای ثبت مصرف اجباری است؛ ابتدا فیلم کوتاه بگیرید.' : 'ضبط فیلم اختیاری است؛ می‌توانید از این مرحله رد شوید.'}</p>
          <VideoCapture maxSec={st?.videoMaxSec ?? 30} value={video} onChange={setVideo} required={videoRequired} />
          <StepNav onBack={() => setStep(2)} onNext={() => setStep(4)} nextLabel={video ? 'ادامه' : videoRequired ? 'ابتدا فیلم را ضبط کنید' : 'ادامه بدون فیلم'} nextDisabled={videoRequired && !video} />
        </div>
      )}
      {step === 4 && (
        <div className="space-y-3">
          <Card className="space-y-1 text-sm">
            <div><b>{fa(cart.length)}</b> بسته · {locInfo.name}</div>
            <div className="text-muted-foreground">مصرف‌کننده: {consumer} · علت: {reason} · محل: {usedFor}</div>
            <div className="text-muted-foreground">فیلم: {video ? 'دارد' : videoRequired ? 'ندارد (اجباری)' : 'ندارد'}</div>
          </Card>
          {videoRequired && !video && (
            <p role="alert" className="rounded-2xl bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">با تنظیم فعلی، ثبت مصرف بدون فیلم ممکن نیست؛ به مرحلهٔ فیلم برگردید و فیلم بگیرید.</p>
          )}
          {withdrawal.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-warning/40 bg-warning/10 p-3 text-sm">
              <StatusBadge tone="warning" icon={AlertTriangle}>دوره‌ی منع مصرف</StatusBadge>
              <ul className="list-inside list-disc">{withdrawal.map(p => <li key={p.itemId}>{p.itemName}: {fa(p.withdrawalDays)} روز</li>)}</ul>
              <label className="flex min-h-11 items-center gap-2 font-semibold">
                <input type="checkbox" className="h-5 w-5 accent-primary" checked={informed} onChange={e => setInformed(e.target.checked)} />
                به دامدار اطلاع داده شد.
              </label>
            </div>
          )}
          <Button onClick={() => consume.mutate(withdrawal.length > 0, { onSuccess: reset })} disabled={consume.isPending || (withdrawal.length > 0 && !informed) || (videoRequired && !video)} className="h-[52px] w-full rounded-2xl text-base">
            {consume.isPending ? 'در حال ثبت…' : `ثبت مصرف ${fa(cart.length)} بسته`}
          </Button>
          <Button variant="ghost" className="h-12 w-full" onClick={() => setStep(3)}>بازگشت</Button>
        </div>
      )}
      <GeoPrompt flow={geoFlow} reason={exceptionReason} setReason={setExceptionReason} onClose={closeFlow} />
    </div>
  );
}

const USE_STEPS = ['محدوده', 'اسکن', 'جزئیات', 'فیلم', 'تأیید'];

function Field({ id, label, value, onChange, placeholder }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div>
      <label htmlFor={id} className="text-xs font-semibold text-muted-foreground">{label}</label>
      <Input id={id} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className="h-12 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30" />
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
          className="mt-1 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30"
        />
        <div className="mt-4 flex gap-2">
          <Button className="h-[52px] flex-1 rounded-2xl" disabled={reason.trim().length < 3} onClick={() => onClose(reason.trim())}>ثبت استثنا</Button>
          <Button variant="outline" className="h-[52px] flex-1 rounded-2xl" onClick={() => onClose('cancel')}>انصراف</Button>
        </div>
      </div>
    </div>
  );
}
