import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { z } from 'zod';
import { useDraft } from '../../lib/useDraft';
import { FileText, Inbox, Package, QrCode } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { getCatalog, receiveGoods } from '../../lib/ops.functions';
import { useSession } from '../../lib/session';
import { jalaliToIso, jalaliToday, normDigits, todayIso, fa } from '../../lib/jalali';
import { JalaliPicker } from '../../components/JalaliPicker';
import { LabelSheet } from '../../components/LabelSheet';
import { PageHeader } from '../../components/BackHeader';
import { PackagePlus } from 'lucide-react';
import { RoleGate } from '../../components/RoleGate';
import { Segmented } from '../../components/Segmented';
import { InvoiceReceive } from '../../components/invoice/InvoiceReceive';
import { InboundTab } from '../../components/out/InboundTab';
import { getShipping } from '../../lib/shipping.functions';

type Mode = 'invoice' | 'single' | 'box';

export const Route = createFileRoute('/_app/receive')({
  validateSearch: z.object({ mode: z.enum(['invoice', 'single', 'box']).optional() }),
  component: () => (
    <RoleGate roles={['admin', 'keeper', 'branch']}>
      <Receive />
    </RoleGate>
  ),
});

const field = 'h-[52px] rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30';
const num = (s: string) => Number(normDigits(s) || 0);

const schema = z.object({
  batchNumber: z.string().min(1, { error: 'شماره بچ را وارد کنید' }),
  count: z.number().int({ error: 'تعداد باید عدد صحیح باشد' }).min(1, { error: 'تعداد حداقل ۱ است' }).max(500, { error: 'حداکثر ۵۰۰ بسته در هر ورود' }),
});

function Receive() {
  const { locInfo, can, q } = useSession();
  const inbound = useQuery({ queryKey: ['shipments', q.loc], queryFn: () => getShipping({ data: q }) });
  const n = inbound.data?.incoming.length ?? 0;
  const boxLabel = n ? `دریافت جعبه (${fa(n)} در راه)` : 'دریافت جعبه';
  const canStock = can('admin', 'keeper');
  const search = Route.useSearch();
  const nav = useNavigate({ from: '/receive' });
  const mode: Mode = canStock ? (search.mode ?? 'invoice') : 'box';
  const options: { value: Mode; label: string; icon: typeof Inbox }[] = canStock
    ? [{ value: 'invoice', label: 'با فاکتور', icon: FileText }, { value: 'single', label: 'تک‌قلم', icon: Package }, { value: 'box', label: boxLabel, icon: Inbox }]
    : [{ value: 'box', label: boxLabel, icon: Inbox }];
  return (
    <div>
      <div className="no-print">
        <PageHeader icon={PackagePlus} title="ورود کالا" subtitle={mode === 'box' ? `دریافت جعبه‌های ارسالی به ${locInfo.name}` : `ثبت بسته‌های جدید در ${locInfo.name}`} />
        {options.length > 1 && <Segmented<Mode> value={mode} onChange={m => nav({ search: { mode: m } })} options={options} />}
      </div>
      {mode === 'invoice' ? <InvoiceReceive /> : mode === 'single' ? <SingleReceive /> : <InboundTab />}
    </div>
  );
}

function SingleReceive() {
  const { q } = useSession();
  const qc = useQueryClient();
  const catalog = useQuery({ queryKey: ['items', 'catalog'], queryFn: () => getCatalog({ data: { token: q.token } }) });
  const [itemId, setItemId] = useDraft(`single-item:${q.loc}`, '');
  const [nw, setNw] = useDraft(`single-new:${q.loc}`, { name: '', category: '', unit: '', minStock: '', withdrawalDays: '', storage: '' });
  const [batch, setBatch, clearBatch] = useDraft(`single-batch:${q.loc}`, '');
  const [supplier, setSupplier] = useDraft(`single-supplier:${q.loc}`, '');
  const [count, setCount, clearCount] = useDraft(`single-count:${q.loc}`, '1');
  const today = jalaliToday();
  const [date, setDate] = useState<[number, number, number]>([today[0] + 1, today[1], today[2]]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Awaited<ReturnType<typeof receiveGoods>> | null>(null);

  const save = useMutation({
    mutationFn: (v: Parameters<typeof receiveGoods>[0]['data']) => receiveGoods({ data: v }),
    onSuccess: r => {
      setResult(r);
      clearBatch();
      clearCount();
      toast.success(`${r.serials.length} بسته ثبت شد.`);
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });

  const submit = () => {
    const errs: Record<string, string> = {};
    const p = schema.safeParse({ batchNumber: batch.trim(), count: num(count) });
    if (!p.success) p.error.issues.forEach(i => (errs[String(i.path[0])] = i.message));
    const isNew = itemId === 'new';
    if (!itemId) errs.item = 'دارو را انتخاب کنید';
    if (isNew && nw.name.trim().length < 2) errs.name = 'نام دارو را وارد کنید';
    const iso = jalaliToIso(...date);
    if (!iso) errs.date = 'این تاریخ در تقویم وجود ندارد';
    else if (iso < todayIso()) errs.date = 'تاریخ انقضا گذشته است';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    save.mutate({
      ...q,
      itemId: isNew ? undefined : itemId,
      newItem: isNew ? { name: nw.name.trim(), category: nw.category, unit: nw.unit, storage: nw.storage, minStock: num(nw.minStock), withdrawalDays: num(nw.withdrawalDays) } : undefined,
      batchNumber: batch.trim(),
      expiryDate: iso!,
      supplier,
      count: num(count),
    });
  };

  const err = (k: string) => errors[k] && <p className="text-sm text-destructive">{errors[k]}</p>;
  const label = (t: string, id?: string) => <label htmlFor={id} className="mt-2 block text-sm font-semibold text-muted-foreground">{t}</label>;

  return (
    <div>
      <div className="no-print space-y-1.5 rounded-3xl border border-border/60 bg-card p-4 shadow-sm sm:p-6">
        <p className="text-caption text-muted-foreground">پیش‌نویس این فرم در همین مرورگر نگه داشته می‌شود.</p>
        {label('دارو', 'r-item')}
        <select id="r-item" className={`${field} w-full border-input bg-card px-3`} value={itemId} onChange={e => setItemId(e.target.value)}>
          <option value="">انتخاب کنید…</option>
          {catalog.data?.filter(i => i.active).map(i => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
          <option value="new">+ تعریف داروی جدید</option>
        </select>
        {err('item')}
        {itemId === 'new' && (
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-secondary/60 p-3">
            <Input className={`${field} col-span-2`} placeholder="نام دارو" value={nw.name} onChange={e => setNw({ ...nw, name: e.target.value })} />
            <Input className={field} placeholder="دسته (مثلاً واکسن)" value={nw.category} onChange={e => setNw({ ...nw, category: e.target.value })} />
            <Input className={field} placeholder="واحد (ویال ۵۰ میلی)" value={nw.unit} onChange={e => setNw({ ...nw, unit: e.target.value })} />
            <Input className={field} inputMode="numeric" placeholder="حداقل موجودی" value={nw.minStock} onChange={e => setNw({ ...nw, minStock: e.target.value })} />
            <Input className={field} inputMode="numeric" placeholder="منع مصرف (روز)" value={nw.withdrawalDays} onChange={e => setNw({ ...nw, withdrawalDays: e.target.value })} />
            <Input className={`${field} col-span-2`} placeholder="شرایط نگهداری (مثلاً یخچال ۲ تا ۸)" value={nw.storage} onChange={e => setNw({ ...nw, storage: e.target.value })} />
            {err('name')}
          </div>
        )}
        {label('شماره بچ', 'r-batch')}
        <Input id="r-batch" dir="ltr" className={`${field} text-left font-mono uppercase`} value={batch} onChange={e => setBatch(e.target.value)} placeholder="OX-2291" />
        {err('batchNumber')}
        {label('تاریخ انقضا (شمسی)')}
        <JalaliPicker value={date} onChange={setDate} years={Array.from({ length: 9 }, (_, k) => today[0] + k)} />
        {err('date')}
        {label('تأمین‌کننده (اختیاری)', 'r-supplier')}
        <Input id="r-supplier" className={field} value={supplier} onChange={e => setSupplier(e.target.value)} />
        {label('تعداد بسته', 'r-count')}
        <Input id="r-count" className={field} inputMode="numeric" value={count} onChange={e => setCount(e.target.value)} />
        {err('count')}
        <Button onClick={submit} disabled={save.isPending} className="mt-4 h-[52px] w-full rounded-2xl text-base">
          <QrCode className="h-5 w-5" /> {save.isPending ? 'در حال ثبت…' : 'ثبت ورود و ساخت QR'}
        </Button>
      </div>
      {result && <LabelSheet {...result} />}
    </div>
  );
}
