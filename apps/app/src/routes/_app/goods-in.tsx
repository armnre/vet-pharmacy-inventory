import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { z } from 'zod';
import { useDraft } from '../../lib/useDraft';
import { Factory, FileText, Package, Plus, QrCode } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { getCatalog, receiveGoods } from '../../lib/ops.functions';
import { listManufacturers, listSuppliers, quickAddSupplier } from '../../lib/procurement.functions';
import { useSession } from '../../lib/session';
import { jalaliToIso, jalaliToday, normDigits, todayIso } from '../../lib/jalali';
import { JalaliPicker } from '../../components/JalaliPicker';
import { LabelSheet } from '../../components/LabelSheet';
import { PageHeader } from '../../components/BackHeader';
import { PackagePlus } from 'lucide-react';
import { RoleGate } from '../../components/RoleGate';
import { Segmented } from '../../components/Segmented';
import { InvoiceReceive } from '../../components/invoice/InvoiceReceive';
import { NewItemDialog, emptyNewItemDraft, intOf, normNewItemDraft, type NewItemDraft } from '../../components/invoice/NewItemDialog';

type Mode = 'invoice' | 'single';

/** Goods-in (ورود کالا): new stock from a purchase invoice or a single line. Receiving boxes lives in /receive. */
export const Route = createFileRoute('/_app/goods-in')({
  validateSearch: z.object({ mode: z.enum(['invoice', 'single']).optional() }),
  component: () => (
    <RoleGate roles={['admin', 'keeper']} perm="receive-goods">
      <GoodsIn />
    </RoleGate>
  ),
});

const field = 'h-[52px] rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30';
const num = (s: string) => Number(normDigits(s) || 0);

const schema = z.object({
  batchNumber: z.string().min(1, { error: 'شماره بچ را وارد کنید' }),
  count: z.number().int({ error: 'تعداد باید عدد صحیح باشد' }).min(1, { error: 'تعداد حداقل ۱ است' }).max(500, { error: 'حداکثر ۵۰۰ بسته در هر ورود' }),
});

function GoodsIn() {
  const { locInfo } = useSession();
  const search = Route.useSearch();
  const nav = useNavigate({ from: '/goods-in' });
  const mode: Mode = search.mode ?? 'invoice';
  const options: { value: Mode; label: string; icon: typeof FileText }[] = [
    { value: 'invoice', label: 'با فاکتور', icon: FileText },
    { value: 'single', label: 'تک‌قلم', icon: Package },
  ];
  return (
    <div>
      <div className="no-print">
        <PageHeader icon={PackagePlus} title="ورود کالا" subtitle={`ثبت بسته‌های جدید در ${locInfo.name}`} />
        <Segmented<Mode> value={mode} onChange={m => nav({ search: { mode: m } })} options={options} />
        <p className="mb-3 mt-2 rounded-2xl bg-muted/60 p-3 text-xs leading-5 text-muted-foreground">
          {mode === 'invoice'
            ? 'با فاکتور: چند قلم از یک فاکتور خرید را یکجا ثبت کنید؛ جمع مبلغ، تخفیف و مالیات حساب می‌شود و برای هر بچ برچسب QR ساخته می‌شود.'
            : 'تک‌قلم: یک دارو و یک بچ را سریع ثبت کنید؛ مناسب ورودهای جزئی یا بدون فاکتور.'}
        </p>
      </div>
      {mode === 'invoice' ? <InvoiceReceive /> : <SingleReceive />}
    </div>
  );
}

function SingleReceive() {
  const { q } = useSession();
  const qc = useQueryClient();
  const catalog = useQuery({ queryKey: ['items', 'catalog'], queryFn: () => getCatalog({ data: { token: q.token } }) });
  const sups = useQuery({ queryKey: ['suppliers'], queryFn: () => listSuppliers({ data: { token: q.token } }) });
  const makersQ = useQuery({ queryKey: ['manufacturers'], queryFn: () => listManufacturers({ data: { token: q.token } }) });
  const [itemId, setItemId] = useDraft(`single-item:${q.loc}`, '');
  const [nwRaw, setNwRaw] = useDraft<NewItemDraft>(`single-new:${q.loc}`, emptyNewItemDraft());
  // Stable reference: the dialog re-seeds its state when this prop changes, so a fresh object each render would wipe quick-added choices.
  const nw = useMemo(() => normNewItemDraft(nwRaw), [nwRaw]);
  const [batch, setBatch, clearBatch] = useDraft(`single-batch:${q.loc}`, '');
  const [supplierDraft, setSupplierId] = useDraft(`single-supplier:${q.loc}`, '');
  const [count, setCount, clearCount] = useDraft(`single-count:${q.loc}`, '1');
  const today = jalaliToday();
  const [date, setDate] = useState<[number, number, number]>([today[0] + 1, today[1], today[2]]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Awaited<ReturnType<typeof receiveGoods>> | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [qSup, setQSup] = useState(false);
  const [qSupName, setQSupName] = useState('');
  // A draft saved before suppliers were a select holds a free-text name; only accept real ids.
  const supId = (sups.data ?? []).some(s => s.id === supplierDraft) ? supplierDraft : '';
  const makerName = (id: string) => (makersQ.data ?? []).find(m => m.id === id)?.name ?? '';
  const selItem = catalog.data?.find(i => i.id === itemId);
  const selMaker = makerName(selItem?.manufacturerId ?? '');

  const addSup = useMutation({
    mutationFn: (name: string) => quickAddSupplier({ data: { token: q.token, name } }),
    onSuccess: r => {
      toast.success(r.existing ? 'این تأمین‌کننده از قبل بود و انتخاب شد.' : 'تأمین‌کننده اضافه شد.');
      setSupplierId(r.id);
      setQSup(false);
      setQSupName('');
      return qc.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: e => toast.error(e.message),
  });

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
    if (isNew) {
      if (nw.name.trim().length < 2) errs.name = 'نام دارو را وارد کنید';
      if (!nw.manufacturerId) errs.maker = 'شرکت سازنده را انتخاب کنید';
    }
    const iso = jalaliToIso(...date);
    if (!iso) errs.date = 'این تاریخ در تقویم وجود ندارد';
    else if (iso < todayIso()) errs.date = 'تاریخ انقضا گذشته است';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const sup = (sups.data ?? []).find(s => s.id === supId);
    save.mutate({
      ...q,
      itemId: isNew ? undefined : itemId,
      newItem: isNew
        ? {
            name: nw.name.trim(), category: nw.category, unit: nw.unit, storage: nw.storage, minStock: intOf(nw.minStock), withdrawalDays: intOf(nw.withdrawalDays),
            manufacturerId: nw.manufacturerId, supplierId: nw.supplierId || undefined,
            form: nw.form || undefined, strength: nw.strength || undefined,
          }
        : undefined,
      batchNumber: batch.trim(),
      expiryDate: iso!,
      supplier: sup?.name,
      supplierId: supId || undefined,
      count: num(count),
    });
  };

  const err = (k: string) => errors[k] && <p className="text-sm text-destructive">{errors[k]}</p>;
  const label = (t: string, id?: string) => <label htmlFor={id} className="mt-2 block text-sm font-semibold text-muted-foreground">{t}</label>;

  return (
    <div>
      <div className="no-print space-y-3 rounded-3xl border border-border/70 bg-card p-4 shadow-sm sm:p-6">
        <div className="flex items-start gap-2">
          <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground">۱</span>
          <div>
            <h2 className="font-bold leading-7">مشخصات دارو و بچ</h2>
            <p className="text-caption text-muted-foreground">پیش‌نویس این فرم در همین مرورگر نگه داشته می‌شود.</p>
          </div>
        </div>
        {label('دارو', 'r-item')}
        <select
          id="r-item"
          className={`${field} w-full border-input bg-card px-3`}
          value={itemId}
          onChange={e => {
            const v = e.target.value;
            setItemId(v);
            if (v === 'new') {
              if (!nwRaw?.name && !nwRaw?.manufacturerId) setNwRaw(normNewItemDraft(nwRaw, supId));
              setNewOpen(true);
            }
          }}
        >
          <option value="">انتخاب کنید…</option>
          {catalog.data?.filter(i => i.active).map(i => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
          <option value="new">+ تعریف داروی جدید</option>
        </select>
        {err('item')}
        {itemId === 'new' ? (
          <div className="rounded-2xl bg-secondary/60 p-3">
            <Button type="button" variant="outline" onClick={() => setNewOpen(true)} className="h-[52px] w-full justify-between rounded-2xl">
              <span className="min-w-0 flex-1 truncate text-right text-sm">
                {nw.name ? `${nw.name}${makerName(nw.manufacturerId) ? ` · ${makerName(nw.manufacturerId)}` : ''}` : 'قلم جدید: نام و شرکت سازنده…'}
              </span>
              <span className="shrink-0 text-xs font-semibold text-primary">{nw.name ? 'ویرایش' : 'تعریف'}</span>
            </Button>
            <p className="mt-2 text-xs text-muted-foreground">شرکت سازنده (برند) ویژگی خود دارو است و برای قلم جدید الزامی است.</p>
            {err('name')}
            {err('maker')}
          </div>
        ) : itemId ? (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Factory className="h-4 w-4 shrink-0" aria-hidden /> شرکت سازنده: {selMaker || 'تعیین نشده (از کاتالوگ داروها تنظیم کنید)'}
          </p>
        ) : null}
        <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
          <div>
            {label('شماره بچ', 'r-batch')}
            <Input id="r-batch" dir="ltr" className={`${field} text-left font-mono uppercase`} value={batch} onChange={e => setBatch(e.target.value)} placeholder="OX-2291" />
            {err('batchNumber')}
          </div>
          <div>
            {label('تعداد بسته', 'r-count')}
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" className="h-[52px] w-[52px] shrink-0 rounded-2xl p-0 text-lg" aria-label="کاهش تعداد" onClick={() => setCount(String(Math.max(1, num(count) - 1)))}>−</Button>
              <Input id="r-count" className={`${field} min-w-0 flex-1 text-center text-lg font-bold`} inputMode="numeric" value={count} onChange={e => setCount(e.target.value)} />
              <Button type="button" variant="outline" className="h-[52px] w-[52px] shrink-0 rounded-2xl p-0 text-lg" aria-label="افزایش تعداد" onClick={() => setCount(String(Math.min(500, num(count) + 1)))}>+</Button>
            </div>
            {err('count')}
          </div>
        </div>
        {label('تاریخ انقضا (شمسی)')}
        <JalaliPicker value={date} onChange={setDate} years={Array.from({ length: 9 }, (_, k) => today[0] + k)} />
        {err('date')}
        {label('تأمین‌کننده (فروشنده، اختیاری)', 'r-supplier')}
        <div className="flex gap-2">
          <select id="r-supplier" className={`${field} min-w-0 flex-1 border-input bg-card px-3`} value={supId} onChange={e => setSupplierId(e.target.value)}>
            <option value="">بدون تأمین‌کننده</option>
            {sups.data?.filter(s => s.active || s.id === supId).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <Button type="button" variant="outline" className="h-[52px] shrink-0 rounded-2xl px-3" onClick={() => setQSup(v => !v)}>
            <Plus className="h-4 w-4" /> تأمین‌کننده
          </Button>
        </div>
        {qSup && (
          <div className="mt-2 flex gap-2 rounded-2xl bg-secondary/60 p-2">
            <Input aria-label="نام تأمین‌کننده جدید" className={`${field} min-w-0 flex-1 bg-card`} placeholder="نام تأمین‌کننده جدید" value={qSupName} onChange={e => setQSupName(e.target.value)} />
            <Button type="button" className="h-[52px] shrink-0 rounded-2xl" disabled={qSupName.trim().length < 2 || addSup.isPending} onClick={() => addSup.mutate(qSupName.trim())}>
              {addSup.isPending ? '…' : 'افزودن'}
            </Button>
          </div>
        )}
        <Button onClick={submit} disabled={save.isPending} className="h-[56px] w-full rounded-2xl text-base shadow-sm">
          <QrCode className="h-5 w-5" /> {save.isPending ? 'در حال ثبت…' : 'ثبت ورود و ساخت QR'}
        </Button>
      </div>
      <NewItemDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        initial={nw}
        defaultSupplierId={supId}
        idPrefix="sn"
        onSave={d => {
          setNwRaw(d);
          setItemId('new');
          setErrors(prev => ({ ...prev, name: '', maker: '' }));
          setNewOpen(false);
        }}
      />
      {result && <LabelSheet {...result} />}
    </div>
  );
}
