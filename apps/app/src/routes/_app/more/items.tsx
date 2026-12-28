import { ErrorState } from '../../../components/ds';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Download, FileDown, FileSpreadsheet, Plus, Search, Upload } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Switch } from '@project/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { saveItem } from '../../../lib/admin.functions';
import { getCatalog } from '../../../lib/ops.functions';
import { importCatalog } from '../../../lib/import.functions';
import { listManufacturers, listSuppliers } from '../../../lib/procurement.functions';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { useSession } from '../../../lib/session';
import { fa, normDigits } from '../../../lib/jalali';
import { exportXlsx, readSheet } from '../../../lib/excel';
import { CATALOG_COLUMNS, CATALOG_EXPORT_COLUMNS, CATALOG_SAMPLE, CATALOG_TEMPLATE_FILE, catalogExportRows, catalogIssues, parseCatalogSheet, type CatalogRow } from '../../../lib/catalog-excel';
import { BackHeader } from '../../../components/BackHeader';
import { RoleGate, ListSkeleton } from '../../../components/RoleGate';
import { Card, Empty, Tag } from '../../../components/ui-bits';

export const Route = createFileRoute('/_app/more/items')({
  component: () => (
    <RoleGate roles={['admin', 'keeper']}>
      <Items />
    </RoleGate>
  ),
});

type Form = { id?: string; name: string; category: string; unit: string; minStock: string; storage: string; withdrawalDays: string; unitPrice: string; reorderPoint: string; reorderQty: string; maxStock: string; supplierId: string; manufacturerId: string; active: boolean };
const EMPTY: Form = { name: '', category: '', unit: '', minStock: '0', storage: '', withdrawalDays: '0', unitPrice: '0', reorderPoint: '0', reorderQty: '0', maxStock: '0', supplierId: '', manufacturerId: '', active: true };
const n = (s: string) => Number(normDigits(s) || 0);

function Items() {
  const { q, can } = useSession();
  const qc = useQueryClient();
  const items = useQuery({ queryKey: ['items', 'catalog'], queryFn: () => getCatalog({ data: { token: q.token } }) });
  const suppliers = useQuery({ queryKey: ['suppliers'], queryFn: () => listSuppliers({ data: { token: q.token } }) });
  const makers = useQuery({ queryKey: ['manufacturers'], queryFn: () => listManufacturers({ data: { token: q.token } }) });
  const makerName = (id: string) => makers.data?.find(m => m.id === id)?.name;
  const [form, setForm] = useState<Form | null>(null);
  const [search, setSearch] = useState('');
  const save = useMutation({
    mutationFn: (f: Form) => saveItem({ data: { token: q.token, id: f.id, name: f.name.trim(), category: f.category, unit: f.unit, storage: f.storage, minStock: n(f.minStock), withdrawalDays: n(f.withdrawalDays), unitPrice: n(f.unitPrice), reorderPoint: n(f.reorderPoint), reorderQty: n(f.reorderQty), maxStock: n(f.maxStock), supplierId: f.supplierId || undefined, manufacturerId: f.manufacturerId || undefined, active: f.active } }),
    onSuccess: () => {
      toast.success('ذخیره شد');
      setForm(null);
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });
  const list = (items.data ?? []).filter(i => i.name.includes(search) || i.category.includes(search));
  const invalid = form && (form.name.trim().length < 2 || Number.isNaN(n(form.minStock)) || Number.isNaN(n(form.withdrawalDays)));
  const field = (k: keyof Form, ph: string, numeric?: boolean, disabled?: boolean) => (
    <div>
      <label className="text-xs font-semibold text-muted-foreground">{ph}</label>
      <Input className="h-[52px] rounded-2xl" inputMode={numeric ? 'numeric' : undefined} disabled={disabled} value={String(form![k] ?? '')} onChange={e => setForm({ ...form!, [k]: e.target.value })} />
    </div>
  );

  return (
    <div>
      <BackHeader title="کاتالوگ داروها" subtitle="تعریف دارو، حداقل موجودی و دوره منع مصرف" action={<Button className="h-[52px] rounded-2xl" onClick={() => setForm(EMPTY)}><Plus className="h-4 w-4" /> داروی جدید</Button>} />
      <CatalogExcel items={items.data ?? []} makers={makers.data ?? []} suppliers={suppliers.data ?? []} />
      <div className="relative mb-3">
        <Search className="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="جستجو" className="h-[52px] rounded-2xl pr-10" />
      </div>
      {items.isError ? (
        <ErrorState onRetry={() => items.refetch()} />
      ) : !items.data ? (
        <ListSkeleton />
      ) : list.length ? (
        <div className="space-y-2">
          {list.map(i => (
            <Card key={i.id} onClick={() => setForm({ id: i.id, name: i.name, category: i.category, unit: i.unit, storage: i.storage, minStock: String(i.minStock), withdrawalDays: String(i.withdrawalDays), unitPrice: String(i.unitPrice ?? 0), reorderPoint: String(i.reorderPoint), reorderQty: String(i.reorderQty), maxStock: String(i.maxStock), supplierId: i.supplierId, manufacturerId: i.manufacturerId, active: i.active })} className={i.active ? '' : 'opacity-60'}>
              <div className="flex flex-wrap items-center gap-2">
                <b className="min-w-0 flex-1">{i.name}</b>
                {i.withdrawalDays > 0 && <Tag tone="warn">منع مصرف {fa(i.withdrawalDays)} روز</Tag>}
                {!i.active && <Tag tone="muted">غیرفعال</Tag>}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {[makerName(i.manufacturerId), i.category, i.unit, i.storage].filter(Boolean).join(' · ')} · حداقل {fa(i.minStock)}
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Empty>دارویی پیدا نشد</Empty>
      )}
      <Dialog open={Boolean(form)} onOpenChange={v => !v && setForm(null)}>
        <DialogContent dir="rtl" className="max-h-[90dvh] w-[94%] max-w-md overflow-y-auto rounded-3xl">
          <DialogHeader className="text-right sm:text-right"><DialogTitle>{form?.id ? 'ویرایش دارو' : 'داروی جدید'}</DialogTitle></DialogHeader>
          {form && (
            <div className="space-y-2">
              {field('name', 'نام دارو')}
              <div className="grid grid-cols-2 gap-2">
                {field('category', 'دسته')}
                {field('unit', 'واحد')}
                {field('minStock', 'حداقل موجودی (بسته)', true)}
                {field('withdrawalDays', 'دوره منع مصرف (روز)', true, !can('admin'))}
                {field('unitPrice', 'قیمت واحد (تومان)', true)}
                {field('reorderPoint', 'نقطهٔ سفارش', true)}
                {field('reorderQty', 'مقدار سفارش', true)}
                {field('maxStock', 'حداکثر موجودی', true)}
              </div>
              <Select value={form.manufacturerId || undefined} onValueChange={v => setForm({ ...form, manufacturerId: v })}>
                <SelectTrigger className="h-[52px] rounded-2xl"><SelectValue placeholder="شرکت سازنده / برند" /></SelectTrigger>
                <SelectContent dir="rtl">{(makers.data ?? []).filter(m => m.active || m.id === form.manufacturerId).map(m => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={form.supplierId || undefined} onValueChange={v => setForm({ ...form, supplierId: v })}>
                <SelectTrigger className="h-[52px] rounded-2xl"><SelectValue placeholder="تامین‌کننده/فروشندهٔ پیش‌فرض" /></SelectTrigger>
                <SelectContent dir="rtl">{(suppliers.data ?? []).map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select>
              {field('storage', 'شرایط نگهداری')}
              <label className="flex min-h-12 items-center justify-between rounded-2xl border px-3">فعال (دارو حذف نمی‌شود، فقط غیرفعال) <Switch checked={form.active} onCheckedChange={v => setForm({ ...form, active: v })} /></label>
              <Button className="h-[52px] w-full rounded-2xl" disabled={Boolean(invalid) || save.isPending} onClick={() => save.mutate(form)}>ذخیره</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CatalogExcel({ items, makers, suppliers }: { items: { name: string; category: string; unit: string; minStock: number; withdrawalDays: number; storage: string; manufacturerId: string; supplierId: string; active: boolean }[]; makers: { id: string; name: string }[]; suppliers: { id: string; name: string }[] }) {
  const { q } = useSession();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<CatalogRow[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const [parseError, setParseError] = useState('');
  const [result, setResult] = useState<Awaited<ReturnType<typeof importCatalog>> | null>(null);
  const reset = () => {
    setFileName('');
    setRows([]);
    setMissing([]);
    setParseError('');
    setResult(null);
    if (fileRef.current) fileRef.current.value = '';
  };
  const close = (v: boolean) => {
    setOpen(v);
    if (!v) reset();
  };
  const load = async (file: File) => {
    setResult(null);
    setParseError('');
    setMissing([]);
    setRows([]);
    setFileName(file.name);
    if (file.size > 8 * 1024 * 1024) {
      setParseError('حجم فایل بیشتر از ۸ مگابایت است؛ فایل را به چند بخش کوچک‌تر تقسیم کنید.');
      return;
    }
    try {
      const raw = await readSheet(file);
      if (!raw.length) {
        setParseError('فایل خالی است یا ردیفی ندارد.');
        return;
      }
      const parsed = parseCatalogSheet(raw as Record<string, unknown>[]);
      if (parsed.missing.length) {
        setMissing(parsed.missing);
        return;
      }
      setRows(parsed.rows);
      toast.success(`${fa(parsed.rows.length)} ردیف از فایل خوانده شد.`);
    } catch {
      setParseError('فایل خوانده نشد. مطمئن شوید فایل اکسل (xlsx) یا CSV معتبر است.');
    }
  };
  const run = useMutation({
    mutationFn: () => importCatalog({ data: { token: q.token, rows } }),
    onSuccess: r => {
      setResult(r);
      toast.success('ورود کاتالوگ انجام شد؛ نتیجه را پایین ببینید.');
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });
  const issues = catalogIssues(rows);
  const ready = rows.length > 0 && !missing.length && issues.length < rows.length;
  const exportCatalog = () => {
    if (!items.length) return;
    void exportXlsx('کاتالوگ-داروها', CATALOG_EXPORT_COLUMNS, catalogExportRows(items, id => makers.find(m => m.id === id)?.name ?? '', id => suppliers.find(s => s.id === id)?.name ?? ''));
  };
  const downloadTemplate = () => void exportXlsx(CATALOG_TEMPLATE_FILE, CATALOG_COLUMNS, CATALOG_SAMPLE);
  return (
    <>
      <section aria-label="اکسل کاتالوگ" className="mb-3 rounded-3xl border border-border/70 bg-card p-3 shadow-sm">
        <div className="flex items-center gap-2">
          <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><FileSpreadsheet className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold">ورود و خروج اکسل کاتالوگ</div>
            <div className="text-xs text-muted-foreground">خروجی همهٔ داروها، دانلود قالب نمونه و ورود گروهی از فایل اکسل/CSV</div>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Button type="button" variant="outline" className="h-[52px] rounded-2xl" disabled={!items.length} onClick={exportCatalog}>
            <Download className="h-5 w-5" /> خروجی اکسل ({fa(items.length)})
          </Button>
          <Button type="button" variant="outline" className="h-[52px] rounded-2xl" onClick={downloadTemplate}>
            <FileDown className="h-5 w-5" /> قالب نمونه
          </Button>
          <Button type="button" className="h-[52px] rounded-2xl" onClick={() => setOpen(true)}>
            <Upload className="h-5 w-5" /> ورود از اکسل
          </Button>
        </div>
      </section>
      <Dialog open={open} onOpenChange={close}>
        <DialogContent dir="rtl" className="max-h-[90dvh] w-[94%] max-w-lg overflow-y-auto rounded-3xl">
          <DialogHeader className="text-right sm:text-right"><DialogTitle>ورود کاتالوگ از اکسل</DialogTitle></DialogHeader>
          <p className="text-sm leading-6 text-muted-foreground">
            ستون «نام دارو» الزامی است؛ «شرکت سازنده» و «تامین‌کننده» اگر در سامانه نباشند ساخته می‌شوند. داروی موجود با نام یکسان به‌روزرسانی می‌شود و داروی جدید ساخته می‌شود.
          </p>
          <div className="flex flex-wrap gap-2">
            <input ref={fileRef} id="cat-xlsx-file" type="file" accept=".xlsx,.xls,.csv" aria-label="فایل اکسل کاتالوگ" className="sr-only" onChange={e => { const f = e.target.files?.[0]; if (f) void load(f); }} />
            <Button type="button" variant="outline" className="h-[52px] flex-1 rounded-2xl" onClick={() => fileRef.current?.click()}>
              <Upload className="h-5 w-5" /> انتخاب فایل اکسل یا CSV
            </Button>
            <Button type="button" variant="outline" className="h-[52px] rounded-2xl" onClick={downloadTemplate}>
              <FileDown className="h-5 w-5" /> قالب نمونه
            </Button>
          </div>
          {fileName && <p className="text-xs text-muted-foreground">فایل انتخاب‌شده: <span dir="ltr">{fileName}</span></p>}
          {parseError && <p className="text-sm text-destructive">{parseError}</p>}
          {missing.length > 0 && <p className="text-sm text-destructive">ستون‌های لازم در فایل نبود: {missing.join('، ')}. برای دیدن عنوان‌های استاندارد، «قالب نمونه» را دانلود کنید.</p>}
          {rows.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-bold">پیش‌نمایش ({fa(rows.length)} ردیف)</h3>
              <div className="overflow-x-auto rounded-2xl border border-border/70">
                <table className="w-full min-w-[520px] text-xs">
                  <thead className="bg-muted/70">
                    <tr>{['نام دارو', 'شرکت سازنده', 'تامین‌کننده', 'دسته', 'واحد', 'حداقل موجودی', 'منع مصرف'].map(c => <th key={c} className="whitespace-nowrap px-3 py-2 text-right font-semibold">{c}</th>)}</tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 6).map((r, i) => (
                      <tr key={i} className="border-t">
                        {[r.name || '—', r.manufacturer || '—', r.supplier || '—', r.category || '—', r.unit || '—', fa(r.minStock), fa(r.withdrawalDays)].map((v, j) => <td key={j} className="whitespace-nowrap px-3 py-2">{v}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rows.length > 6 && <p className="text-xs text-muted-foreground">۶ ردیف اول نمایش داده شد؛ همهٔ {fa(rows.length)} ردیف پردازش می‌شوند.</p>}
              {issues.length > 0 && (
                <div className="rounded-2xl border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive">
                  <p className="mb-1 font-semibold">ردیف‌های دارای مشکل ({fa(issues.length)}):</p>
                  <ul className="list-disc space-y-0.5 pr-5">{issues.slice(0, 20).map((e, i) => <li key={i}>{e}</li>)}</ul>
                </div>
              )}
              {run.isError && <p className="text-sm text-destructive">{run.error.message}</p>}
              <Button type="button" className="h-[52px] w-full rounded-2xl text-base" disabled={!ready || run.isPending} onClick={() => run.mutate()}>
                <Upload className="h-5 w-5" /> {run.isPending ? 'در حال پردازش…' : `ثبت ${fa(rows.length)} ردیف در کاتالوگ`}
              </Button>
            </div>
          )}
          {result && (
            <div className="rounded-2xl border border-border/70 bg-muted/30 p-3 text-sm">
              <p className="mb-2 font-bold">نتیجهٔ ورود از اکسل</p>
              <ul className="grid grid-cols-2 gap-1 sm:grid-cols-3">
                <li>ردیف‌های فایل: <b>{fa(result.total)}</b></li>
                <li>داروهای جدید: <b>{fa(result.created)}</b></li>
                <li>به‌روزرسانی‌شده: <b>{fa(result.updated)}</b></li>
                <li>ردیف‌های خطا: <b>{fa(result.skipped)}</b></li>
                <li>شرکت سازندهٔ جدید: <b>{fa(result.makersCreated)}</b></li>
                <li>تامین‌کنندهٔ جدید: <b>{fa(result.suppliersCreated)}</b></li>
              </ul>
              {result.errors.length > 0 && (
                <div className="mt-2 rounded-2xl border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive">
                  <p className="mb-1 font-semibold">ردیف‌های ثبت‌نشده ({fa(result.errors.length)}):</p>
                  <ul className="list-disc space-y-0.5 pr-5">{result.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                </div>
              )}
              <Button type="button" variant="outline" className="mt-3 h-[52px] w-full rounded-2xl" onClick={() => close(false)}>بستن</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
