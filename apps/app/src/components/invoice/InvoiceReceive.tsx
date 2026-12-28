import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useDraft } from '../../lib/useDraft';
import { toast } from 'sonner';
import { Loader2, Plus, QrCode } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Textarea } from '@project/components/ui/textarea';
import { getCatalog } from '../../lib/ops.functions';
import { listManufacturers, listPurchaseOrders, listSuppliers, quickAddSupplier } from '../../lib/procurement.functions';
import { getInvoiceConfig, receiveInvoice, scanInvoice } from '../../lib/invoices.functions';
import { useSession } from '../../lib/session';
import { dateToJalali, fa, isoToJalali, jalaliToIso, jalaliToday, normDigits, todayIso } from '../../lib/jalali';
import { toIsoDate } from '../../lib/dates';
import { JalaliPicker } from '../JalaliPicker';
import { LabelSheet } from '../LabelSheet';
import { InvoiceFiles } from './InvoiceFiles';
import type { PickedFile } from './files';
import { LineRow, emptyLine, type Line } from './LineRow';
import { NewItemDialog, emptyNewItemDraft, intOf, normNewItemDraft, type NewItemDraft } from './NewItemDialog';

const field = 'h-[52px] rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30';
const num = (s: string) => Number(normDigits(s).replace(/[^0-9.]/g, '') || 0);
const money = (n: number) => fa(Math.round(n).toLocaleString('en-US'));
const label = (t: string, id?: string) => <label htmlFor={id} className="mt-2 block text-sm font-semibold text-muted-foreground">{t}</label>;
type Head = { supplierId: string; invoiceNo: string; date: [number, number, number]; poId: string; discount: string; tax: string; note: string };

export function InvoiceReceive() {
  const { q } = useSession();
  const qc = useQueryClient();
  const cfg = useQuery({ queryKey: ['invoices', 'config'], queryFn: () => getInvoiceConfig({ data: { token: q.token } }) });
  const catalog = useQuery({ queryKey: ['items', 'catalog'], queryFn: () => getCatalog({ data: { token: q.token } }) });
  const sups = useQuery({ queryKey: ['suppliers'], queryFn: () => listSuppliers({ data: { token: q.token } }) });
  const makersQ = useQuery({ queryKey: ['manufacturers'], queryFn: () => listManufacturers({ data: { token: q.token } }) });
  const pos = useQuery({ queryKey: ['purchaseOrders', 'ordered'], queryFn: () => listPurchaseOrders({ data: { token: q.token, status: 'ordered' } }) });
  const today = jalaliToday();
  const blank = (): Head => ({ supplierId: '', invoiceNo: '', date: today, poId: '', discount: '', tax: '', note: '' });
  const [h, setH, clearH] = useDraft<Head>(`invoice-head:${q.loc}`, blank());
  const [lines, setLines, clearLines] = useDraft<Line[]>(`invoice-lines:${q.loc}`, [emptyLine()]);
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [ocrUsed, setOcrUsed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Awaited<ReturnType<typeof receiveInvoice>> | null>(null);
  const [newFor, setNewFor] = useState<string | null>(null);
  const [qSup, setQSup] = useState(false);
  const [qSupName, setQSupName] = useState('');
  const items = (catalog.data ?? []).filter(i => i.active).map(i => ({ id: i.id, name: i.name, manufacturerId: i.manufacturerId }));
  const makers = (makersQ.data ?? []).map(m => ({ id: m.id, name: m.name }));

  const addSup = useMutation({
    mutationFn: (name: string) => quickAddSupplier({ data: { token: q.token, name } }),
    onSuccess: r => {
      toast.success(r.existing ? 'این تأمین‌کننده از قبل بود و انتخاب شد.' : 'تأمین‌کننده اضافه شد.');
      setH(p => ({ ...p, supplierId: r.id, poId: '' }));
      setQSup(false);
      setQSupName('');
      return qc.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: e => toast.error(e.message),
  });

  const scan = useMutation({
    mutationFn: (f: PickedFile) => scanInvoice({ data: { token: q.token, image: f.data } }),
    onSuccess: r => {
      setOcrUsed(true);
      setH(p => ({ ...p, invoiceNo: r.invoiceNo || p.invoiceNo, supplierId: r.supplierId || p.supplierId, date: r.invoiceDate ? dateToJalali(new Date(`${r.invoiceDate}T12:00:00Z`)) : p.date, discount: r.discount ? String(r.discount) : p.discount, tax: r.tax ? String(r.tax) : p.tax }));
      if (r.lines.length) setLines(r.lines.map(l => ({ ...emptyLine(), itemId: l.itemId, invoiceName: l.name, batchNumber: l.batchNumber, expiry: l.expiryDate ? isoToJalali(l.expiryDate) : '', count: String(l.qty || 1), unitPrice: l.unitPrice ? String(l.unitPrice) : '' })));
      const unmatched = r.lines.filter(l => !l.itemId).length;
      toast.success(`${fa(r.lines.length)} قلم خوانده شد${unmatched ? `؛ ${fa(unmatched)} قلم را از کاتالوگ انتخاب کنید` : ''}`);
    },
    onError: e => toast.error(e.message),
  });

  const save = useMutation({
    mutationFn: (v: Parameters<typeof receiveInvoice>[0]['data']) => receiveInvoice({ data: v }),
    onSuccess: r => {
      setDone(r);
      clearH();
      clearLines();
      setFiles([]);
      setOcrUsed(false);
      toast.success(`رسید #${fa(r.receiptNo)} ثبت شد.`);
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });

  const subtotal = lines.reduce((t, l) => t + num(l.count) * num(l.unitPrice), 0);
  const total = Math.max(0, subtotal - num(h.discount) + num(h.tax));

  const onLineChange = (l: Line, nl: Line) => {
    let next = nl;
    if (next.itemId === 'new' && !next.newItem) next = { ...next, newItem: normNewItemDraft(null, h.supplierId) };
    if (next.itemId === 'new' && l.itemId !== 'new') setNewFor(l.key);
    setLines(lines.map(x => (x.key === l.key ? next : x)));
  };
  const editing = newFor ? lines.find(x => x.key === newFor) : undefined;
  const saveNewItem = (d: NewItemDraft) => {
    setLines(lines.map(x => (x.key === newFor ? { ...x, itemId: 'new', newItem: d } : x)));
    setNewFor(null);
  };

  const submit = () => {
    const errs: Record<string, string> = {};
    if (!h.supplierId) errs.supplier = 'تامین‌کننده را انتخاب کنید';
    if (!h.invoiceNo.trim()) errs.invoiceNo = 'شماره فاکتور را وارد کنید';
    const invoiceDate = jalaliToIso(...h.date);
    if (!invoiceDate) errs.date = 'این تاریخ در تقویم وجود ندارد';
    const out = lines.map(l => {
      const expiryDate = toIsoDate(l.expiry);
      const count = num(l.count);
      let e = '';
      if (!l.itemId) e = 'دارو را انتخاب کنید';
      else if (l.itemId === 'new' && (!l.newItem || l.newItem.name.trim().length < 2)) e = 'قلم جدید را تعریف کنید';
      else if (l.itemId === 'new' && !l.newItem?.manufacturerId) e = 'شرکت سازنده را انتخاب کنید';
      else if (!l.batchNumber.trim()) e = 'شماره بچ را وارد کنید';
      else if (!expiryDate) e = 'تاریخ انقضا را مثل ۱۴۰۵/۰۶/۳۱ وارد کنید';
      else if (expiryDate < todayIso()) e = 'تاریخ انقضا گذشته است';
      else if (!Number.isInteger(count) || count < 1 || count > 500) e = 'تعداد بین ۱ تا ۵۰۰';
      if (e) errs[l.key] = e;
      const ni = l.itemId === 'new' && l.newItem ? l.newItem : null;
      return {
        itemId: l.itemId && l.itemId !== 'new' ? l.itemId : undefined,
        newItem: ni
          ? {
              name: ni.name.trim(), category: ni.category, unit: ni.unit, storage: ni.storage, minStock: intOf(ni.minStock), withdrawalDays: intOf(ni.withdrawalDays),
              manufacturerId: ni.manufacturerId, supplierId: ni.supplierId || undefined,
              form: ni.form || undefined, strength: ni.strength || undefined,
            }
          : undefined,
        invoiceName: l.invoiceName,
        batchNumber: l.batchNumber.trim(),
        expiryDate,
        count,
        unitPrice: num(l.unitPrice),
      };
    });
    setErrors(errs);
    if (Object.keys(errs).length) return toast.error('موارد مشخص‌شده را اصلاح کنید');
    save.mutate({ token: q.token, loc: q.loc, supplierId: h.supplierId, invoiceNo: h.invoiceNo.trim(), invoiceDate: invoiceDate!, purchaseOrderId: h.poId || undefined, discount: num(h.discount), tax: num(h.tax), note: h.note, ocrUsed, files: files.map(f => ({ name: f.name, data: f.data })), lines: out });
  };

  const err = (k: string) => errors[k] && <p className="text-sm text-destructive">{errors[k]}</p>;
  const supPos = (pos.data ?? []).filter(p => p.supplierId === h.supplierId);

  return (
    <div>
      <div className="no-print space-y-3">
        <section className="space-y-2 rounded-3xl border border-border/70 bg-card p-4 shadow-sm">
          <div className="flex items-start gap-2">
            <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground">۱</span>
            <div>
              <h2 className="font-bold leading-7">فاکتور و تأمین‌کننده</h2>
              <p className="text-xs text-muted-foreground">تصویر فاکتور را اسکن کنید یا اطلاعات فاکتور را دستی وارد کنید.</p>
            </div>
          </div>
          {label('تصویر / فایل فاکتور')}
          <InvoiceFiles files={files} onChange={setFiles} onScan={f => scan.mutate(f)} scanning={scan.isPending} ocr={Boolean(cfg.data?.ocr)} />
          {scan.isPending && <p className="flex items-center gap-2 text-sm text-primary"><Loader2 className="h-4 w-4 animate-spin" /> در حال خواندن اقلام فاکتور…</p>}
          <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
            <div>
              {label('تأمین‌کننده (فروشنده)', 'i-supplier')}
              <div className="flex gap-2">
                <select id="i-supplier" className={`${field} min-w-0 flex-1 border-input bg-card px-3`} value={h.supplierId} onChange={e => setH({ ...h, supplierId: e.target.value, poId: '' })}>
                  <option value="">انتخاب کنید…</option>
                  {sups.data?.filter(s => s.active || s.id === h.supplierId).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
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
              {err('supplier')}
            </div>
            <div>
              {label('شماره فاکتور', 'i-no')}
              <Input id="i-no" dir="ltr" className={`${field} text-left font-mono`} value={h.invoiceNo} onChange={e => setH({ ...h, invoiceNo: e.target.value })} />
              {err('invoiceNo')}
            </div>
          </div>
          {label('تاریخ فاکتور (شمسی)')}
          <JalaliPicker value={h.date} onChange={d => setH({ ...h, date: d })} years={[today[0] - 1, today[0]]} />
          {err('date')}
          {supPos.length > 0 && (
            <>
              {label('سفارش خرید مرتبط (اختیاری)', 'i-po')}
              <select id="i-po" className={`${field} w-full border-input bg-card px-3`} value={h.poId} onChange={e => setH({ ...h, poId: e.target.value })}>
                <option value="">بدون سفارش</option>
                {supPos.map(p => <option key={p.id} value={p.id}>#{fa(p.poNo)} · {fa(p.lines.length)} قلم</option>)}
              </select>
            </>
          )}
        </section>
        <section className="space-y-2 rounded-3xl border border-border/70 bg-card p-4 shadow-sm">
          <div className="flex items-center gap-2">
            <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground">۲</span>
            <h2 className="min-w-0 flex-1 font-bold leading-7">اقلام فاکتور ({fa(lines.length)})</h2>
            <Button type="button" variant="outline" className="h-[52px] shrink-0 rounded-2xl" disabled={lines.length >= 100} onClick={() => setLines([...lines, emptyLine()])}><Plus className="h-4 w-4" /> افزودن قلم</Button>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">شرکت سازنده از خود دارو خوانده می‌شود؛ برای قلم جدید از «قلم کالای جدید» استفاده کنید. تأمین‌کننده فروشندهٔ همین فاکتور است و روی بچ‌ها ثبت می‌شود.</p>
          <div className="space-y-2">
            {lines.map((l, i) => (
              <LineRow
                key={l.key}
                line={l}
                index={i}
                items={items}
                makers={makers}
                error={errors[l.key]}
                onChange={nl => onLineChange(l, nl)}
                onRemove={() => setLines(lines.length > 1 ? lines.filter(x => x.key !== l.key) : [emptyLine()])}
                onOpenNewItem={() => {
                  if (!l.newItem) setLines(lines.map(x => (x.key === l.key ? { ...x, newItem: normNewItemDraft(null, h.supplierId) } : x)));
                  setNewFor(l.key);
                }}
              />
            ))}
          </div>
        </section>
        <section className="space-y-2 rounded-3xl border border-border/70 bg-card p-4 shadow-sm">
          <div className="flex items-start gap-2">
            <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground">۳</span>
            <div>
              <h2 className="font-bold leading-7">مبالغ و توضیحات</h2>
              <p className="text-xs text-muted-foreground">تخفیف، مالیات و توضیحات اختیاری است.</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>{label('تخفیف (تومان)', 'i-discount')}<Input id="i-discount" inputMode="numeric" className={field} value={h.discount} onChange={e => setH({ ...h, discount: e.target.value })} /></div>
            <div>{label('مالیات و عوارض (تومان)', 'i-tax')}<Input id="i-tax" inputMode="numeric" className={field} value={h.tax} onChange={e => setH({ ...h, tax: e.target.value })} /></div>
          </div>
          {label('توضیحات', 'i-note')}
          <Textarea id="i-note" className="rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30" value={h.note} onChange={e => setH({ ...h, note: e.target.value })} />
          <div className="rounded-2xl bg-secondary/60 p-3 text-sm">
            <div className="flex justify-between"><span>جمع اقلام</span><b>{money(subtotal)} تومان</b></div>
            <div className="mt-1 flex justify-between text-base"><span>مبلغ نهایی</span><b className="text-primary">{money(total)} تومان</b></div>
            <div className="mt-1 text-xs text-muted-foreground">{fa(lines.length)} قلم · {fa(lines.reduce((t, l) => t + num(l.count), 0))} بسته</div>
          </div>
        </section>
        <Button onClick={submit} disabled={save.isPending || scan.isPending} className="h-[56px] w-full rounded-2xl text-base shadow-sm">
          <QrCode className="h-5 w-5" /> {save.isPending ? 'در حال ثبت…' : 'ثبت فاکتور، ورود اقلام و ساخت QR'}
        </Button>
      </div>
      <NewItemDialog
        open={Boolean(editing)}
        onOpenChange={v => !v && setNewFor(null)}
        initial={editing?.newItem ?? emptyNewItemDraft(h.supplierId)}
        defaultSupplierId={h.supplierId}
        onSave={saveNewItem}
      />
      {done && (
        <div className="mt-4 space-y-4">
          <p className="no-print rounded-2xl bg-secondary/60 p-3 text-sm">رسید انبار #{fa(done.receiptNo)} · {fa(done.results.length)} قلم ثبت شد. برچسب‌ها:</p>
          {done.results.map(r => <LabelSheet key={r.batchCode} {...r} />)}
        </div>
      )}
    </div>
  );
}
