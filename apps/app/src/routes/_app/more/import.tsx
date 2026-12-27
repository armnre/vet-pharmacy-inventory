import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Download, FileSpreadsheet, PackagePlus, Upload } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { importBulkReceipt, importCatalog } from '../../../lib/import.functions';
import { useSession } from '../../../lib/session';
import { exportXlsx, readSheet } from '../../../lib/excel';
import { toIsoDate } from '../../../lib/dates';
import { fa, normDigits } from '../../../lib/jalali';
import { BackHeader } from '../../../components/BackHeader';
import { RoleGate } from '../../../components/RoleGate';
import { Segmented } from '../../../components/Segmented';

export const Route = createFileRoute('/_app/more/import')({
  component: () => (
    <RoleGate roles={['admin', 'keeper']}>
      <ImportPage />
    </RoleGate>
  ),
});

type Mode = 'catalog' | 'bulk';

type CatalogRow = { name: string; manufacturer: string; supplier: string; category: string; unit: string; minStock: number; withdrawalDays: number; storage: string; controlled: boolean; coldChain: boolean };
type BulkRow = { itemName: string; manufacturer: string; supplier: string; category: string; unit: string; batchNumber: string; expiryDate: string; count: number };
type AnyRow = CatalogRow | BulkRow;

const normHead = (h: string) =>
  h.replace(/[\u200c\u200e\u200f]/g, '').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim().toLowerCase();

const HEADS: Record<Mode, Record<string, string[]>> = {
  catalog: {
    name: ['نام دارو', 'نام کالا', 'نام', 'دارو', 'name', 'item'],
    manufacturer: ['شرکت سازنده', 'شرکت', 'سازنده', 'برند', 'manufacturer', 'maker'],
    supplier: ['تامین کننده', 'تامینکننده', 'فروشنده', 'supplier', 'vendor'],
    category: ['دسته', 'دسته بندی', 'دستهبندی', 'گروه', 'category'],
    unit: ['واحد', 'شکل', 'واحد/شکل', 'unit', 'form'],
    minStock: ['حداقل موجودی', 'حداقل', 'minstock', 'min stock'],
    withdrawalDays: ['منع مصرف', 'دوره منع مصرف', 'منع مصرف (روز)', 'withdrawal', 'withdrawal days'],
    storage: ['شرایط نگهداری', 'نگهداری', 'storage'],
    controlled: ['تحت کنترل', 'کنترل شده', 'controlled'],
    coldChain: ['زنجیره سرد', 'نیازمند زنجیره سرد', 'coldchain', 'cold chain', 'cold'],
  },
  bulk: {
    itemName: ['نام دارو', 'نام کالا', 'نام', 'دارو', 'name', 'item'],
    manufacturer: ['شرکت سازنده', 'شرکت', 'سازنده', 'برند', 'manufacturer', 'maker'],
    supplier: ['تامین کننده', 'تامینکننده', 'فروشنده', 'supplier', 'vendor'],
    category: ['دسته', 'دسته بندی', 'دستهبندی', 'گروه', 'category'],
    unit: ['واحد', 'شکل', 'واحد/شکل', 'unit', 'form'],
    batchNumber: ['شماره بچ', 'بچ', 'batch', 'batch number', 'batchno'],
    expiryDate: ['تاریخ انقضا', 'انقضا', 'expiry', 'expiry date'],
    count: ['تعداد', 'تعداد بسته', 'تعداد کل', 'count', 'qty', 'quantity'],
  },
};

const TEMPLATES: Record<Mode, { file: string; columns: string[]; sample: string[][] }> = {
  catalog: {
    file: 'قالب-کاتالوگ-داروها',
    columns: ['نام دارو', 'شرکت سازنده', 'تامین‌کننده', 'دسته', 'واحد', 'حداقل موجودی', 'منع مصرف (روز)', 'شرایط نگهداری', 'تحت کنترل', 'زنجیره سرد'],
    sample: [['داروی نمونه', 'شرکت سازنده نمونه', 'تامین‌کننده نمونه', 'دسته نمونه', 'ویال', '5', '14', 'یخچال ۲ تا ۸', 'خیر', 'بله']],
  },
  bulk: {
    file: 'قالب-ورود-دسته‌ای-بچ‌ها',
    columns: ['نام دارو', 'شرکت سازنده', 'تامین‌کننده', 'دسته', 'واحد', 'شماره بچ', 'تاریخ انقضا', 'تعداد'],
    sample: [['داروی نمونه', 'شرکت سازنده نمونه', 'تامین‌کننده نمونه', 'دسته نمونه', 'ویال', 'OX-2291', '1406/06/31', '3']],
  },
};

const cell = (v: unknown) => (typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? 'بله' : '') : String(v ?? '').trim());
const intOf = (v: unknown) => Number(normDigits(cell(v)).replace(/[^0-9]/g, '') || 0);
const boolOf = (v: unknown) => ['بله', 'دارد', 'بلی', 'هست', '1', 'true', 'yes', 'y'].includes(normDigits(cell(v)).toLowerCase());

/** Finds the value of a logical column by its Persian/English header aliases (headers are normalized once). */
function picker(row: Record<string, unknown>, heads: Record<string, string[]>) {
  const norm = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    const nk = normHead(k);
    if (!norm.has(nk)) norm.set(nk, v);
  }
  const has = (field: string) => (heads[field] ?? []).some(a => norm.has(normHead(a)));
  const get = (field: string) => {
    for (const a of heads[field] ?? []) {
      const na = normHead(a);
      if (norm.has(na)) return norm.get(na);
    }
    return '';
  };
  return { has, get };
}

function ImportPage() {
  const { q, locInfo } = useSession();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>('catalog');
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<AnyRow[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const [parseError, setParseError] = useState('');
  const [result, setResult] = useState<Awaited<ReturnType<typeof importCatalog>> | Awaited<ReturnType<typeof importBulkReceipt>> | null>(null);

  const reset = () => {
    setFileName('');
    setRows([]);
    setMissing([]);
    setParseError('');
    setResult(null);
    if (fileRef.current) fileRef.current.value = '';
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
      const heads = HEADS[mode];
      const first = picker(raw[0] as Record<string, unknown>, heads);
      const need = mode === 'catalog' ? ['name'] : ['itemName', 'supplier', 'batchNumber', 'expiryDate', 'count'];
      const labels: Record<string, string> = { name: 'نام دارو', itemName: 'نام دارو', supplier: 'تامین‌کننده', batchNumber: 'شماره بچ', expiryDate: 'تاریخ انقضا', count: 'تعداد' };
      const miss = need.filter(f => !first.has(f)).map(f => labels[f]);
      if (miss.length) {
        setMissing(miss);
        return;
      }
      if (mode === 'catalog') {
        const out: CatalogRow[] = raw.map(r => {
          const p = picker(r as Record<string, unknown>, heads);
          return {
            name: cell(p.get('name')), manufacturer: cell(p.get('manufacturer')), supplier: cell(p.get('supplier')),
            category: cell(p.get('category')), unit: cell(p.get('unit')), minStock: intOf(p.get('minStock')), withdrawalDays: intOf(p.get('withdrawalDays')),
            storage: cell(p.get('storage')), controlled: boolOf(p.get('controlled')), coldChain: boolOf(p.get('coldChain')),
          };
        });
        setRows(out);
      } else {
        const out: BulkRow[] = raw.map(r => {
          const p = picker(r as Record<string, unknown>, heads);
          const rawExpiry = cell(p.get('expiryDate'));
          return {
            itemName: cell(p.get('itemName')), manufacturer: cell(p.get('manufacturer')), supplier: cell(p.get('supplier')),
            category: cell(p.get('category')), unit: cell(p.get('unit')), batchNumber: cell(p.get('batchNumber')),
            expiryDate: toIsoDate(rawExpiry) || rawExpiry, count: intOf(p.get('count')),
          };
        });
        setRows(out);
      }
      toast.success(`${fa(raw.length)} ردیف از فایل خوانده شد.`);
    } catch {
      setParseError('فایل خوانده نشد. مطمئن شوید فایل اکسل (xlsx) یا CSV معتبر است.');
    }
  };

  const run = useMutation({
    mutationFn: async () => (mode === 'catalog' ? importCatalog({ data: { token: q.token, rows: rows as CatalogRow[] } }) : importBulkReceipt({ data: { token: q.token, loc: q.loc, rows: rows as BulkRow[] } })),
    onSuccess: r => {
      setResult(r);
      toast.success('ورود از فایل انجام شد؛ نتیجه را پایین ببینید.');
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });

  const downloadSample = () => {
    const t = TEMPLATES[mode];
    void exportXlsx(t.file, t.columns, t.sample);
  };

  const catRows = rows as CatalogRow[];
  const bulkRows = rows as BulkRow[];
  const issues: string[] = [];
  rows.forEach((r, i) => {
    const line = i + 2;
    if (mode === 'catalog') {
      const c = r as CatalogRow;
      if (c.name.trim().length < 2) issues.push(`ردیف ${line}: نام دارو خالی یا کوتاه است`);
    } else {
      const b = r as BulkRow;
      if (b.itemName.trim().length < 2) issues.push(`ردیف ${line}: نام دارو را بنویسید`);
      else if (!b.supplier.trim()) issues.push(`ردیف ${line}: تامین‌کننده (فروشنده) را بنویسید`);
      else if (!b.batchNumber.trim()) issues.push(`ردیف ${line}: شماره بچ را بنویسید`);
      else if (!/^\d{4}-\d{2}-\d{2}$/.test(b.expiryDate)) issues.push(`ردیف ${line}: تاریخ انقضا نامعتبر است`);
      else if (!Number.isInteger(b.count) || b.count < 1 || b.count > 500) issues.push(`ردیف ${line}: تعداد بین ۱ تا ۵۰۰`);
    }
  });
  const ready = rows.length > 0 && !missing.length && issues.length < rows.length;

  return (
    <div>
      <BackHeader title="ورود از فایل" subtitle={`ورود گروهی کاتالوگ یا بچ‌ها از اکسل/CSV · محل فعلی: ${locInfo.name}`} />
      <Segmented<Mode>
        value={mode}
        onChange={m => {
          setMode(m);
          reset();
        }}
        options={[
          { value: 'catalog', label: 'کاتالوگ داروها', icon: FileSpreadsheet },
          { value: 'bulk', label: 'ورود دسته‌ای بچ‌ها', icon: PackagePlus },
        ]}
      />
      <div className="rounded-3xl border border-border/60 bg-card p-4 shadow-sm">
        <p className="text-sm leading-6 text-muted-foreground">
          {mode === 'catalog'
            ? 'ستون‌های «نام دارو»، «شرکت سازنده» و «تامین‌کننده» جداگانه خوانده می‌شوند؛ شرکت سازنده و تامین‌کننده اگر در سامانه نباشند ساخته می‌شوند و داروی موجود به‌روزرسانی می‌شود.'
            : 'هر ردیف یک بچ از یک دارو است و مثل ورود عادی بسته و QR می‌سازد. «شرکت سازنده» ویژگی دارو و برای داروی جدید الزامی است؛ «تامین‌کننده» فروشندهٔ همین بچ است.'}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            ref={fileRef}
            id="imp-file"
            type="file"
            accept=".xlsx,.xls,.csv"
            aria-label="فایل اکسل یا CSV"
            className="sr-only"
            onChange={e => {
              const f = e.target.files?.[0];
              if (f) void load(f);
            }}
          />
          <Button type="button" variant="outline" className="h-[52px] flex-1 rounded-2xl" onClick={() => fileRef.current?.click()}>
            <Upload className="h-5 w-5" /> انتخاب فایل اکسل یا CSV
          </Button>
          <Button type="button" variant="outline" className="h-[52px] rounded-2xl" onClick={downloadSample}>
            <Download className="h-5 w-5" /> قالب نمونه
          </Button>
        </div>
        {fileName && <p className="mt-2 text-xs text-muted-foreground">فایل انتخاب‌شده: <span dir="ltr">{fileName}</span></p>}
        {parseError && <p className="mt-2 text-sm text-destructive">{parseError}</p>}
        {missing.length > 0 && (
          <p className="mt-2 text-sm text-destructive">
            ستون‌های لازم در فایل نبود: {missing.join('، ')}. برای دیدن عنوان‌های استاندارد، «قالب نمونه» را دانلود کنید.
          </p>
        )}
      </div>

      {rows.length > 0 && (
        <div className="mt-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-bold">پیش‌نمایش ({fa(rows.length)} ردیف)</h3>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-border/70 bg-card shadow-sm">
            <table className="w-full min-w-[560px] text-xs">
              <thead className="bg-muted/70">
                <tr>
                  {(mode === 'catalog'
                    ? ['نام دارو', 'شرکت سازنده', 'تامین‌کننده', 'دسته', 'واحد', 'حداقل موجودی', 'منع مصرف']
                    : ['نام دارو', 'شرکت سازنده', 'تامین‌کننده', 'شماره بچ', 'تاریخ انقضا', 'تعداد']
                  ).map(c => (
                    <th key={c} className="whitespace-nowrap px-3 py-2 text-right font-semibold">{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(mode === 'catalog' ? catRows : bulkRows).slice(0, 8).map((r, i) => (
                  <tr key={i} className="border-t">
                    {mode === 'catalog'
                      ? (() => {
                          const c = r as CatalogRow;
                          return [c.name || '—', c.manufacturer || '—', c.supplier || '—', c.category || '—', c.unit || '—', fa(c.minStock), fa(c.withdrawalDays)];
                        })().map((v, j) => <td key={j} className="whitespace-nowrap px-3 py-2">{v}</td>)
                      : (() => {
                          const b = r as BulkRow;
                          return [b.itemName || '—', b.manufacturer || '—', b.supplier || '—', b.batchNumber || '—', b.expiryDate || '—', fa(b.count)];
                        })().map((v, j) => <td key={j} className="whitespace-nowrap px-3 py-2" dir={j === 3 || j === 4 ? 'ltr' : undefined}>{v}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 8 && <p className="text-xs text-muted-foreground">۸ ردیف اول نمایش داده شد؛ همهٔ {fa(rows.length)} ردیف پردازش می‌شوند.</p>}
          {issues.length > 0 && (
            <div className="rounded-2xl border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive">
              <p className="mb-1 font-semibold">ردیف‌های دارای مشکل ({fa(issues.length)}):</p>
              <ul className="list-disc space-y-0.5 pr-5">
                {issues.slice(0, 20).map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            </div>
          )}
          {run.isError && <p className="text-sm text-destructive">{run.error.message}</p>}
          <Button type="button" className="h-[52px] w-full rounded-2xl text-base" disabled={!ready || run.isPending} onClick={() => run.mutate()}>
            <Upload className="h-5 w-5" />
            {run.isPending ? 'در حال پردازش…' : mode === 'catalog' ? `ثبت ${fa(rows.length)} ردیف در کاتالوگ` : `ثبت ${fa(rows.length)} ردیف ورود به ${locInfo.name}`}
          </Button>
        </div>
      )}

      {result && (
        <div className="mt-4 rounded-2xl border border-border/70 bg-card p-4 text-sm shadow-sm">
          <p className="mb-2 font-bold">نتیجهٔ ورود از فایل</p>
          {'packages' in result ? (
            <ul className="grid grid-cols-2 gap-1 sm:grid-cols-3">
              <li>ردیف‌های فایل: <b>{fa(result.total)}</b></li>
              <li>ردیف‌های ثبت‌شده: <b>{fa(result.received)}</b></li>
              <li>بسته‌های ساخته‌شده: <b>{fa(result.packages)}</b></li>
              <li>داروهای جدید: <b>{fa(result.createdItems)}</b></li>
              <li>شرکت سازندهٔ جدید: <b>{fa(result.makersCreated)}</b></li>
              <li>تامین‌کنندهٔ جدید: <b>{fa(result.suppliersCreated)}</b></li>
            </ul>
          ) : (
            <ul className="grid grid-cols-2 gap-1 sm:grid-cols-3">
              <li>ردیف‌های فایل: <b>{fa(result.total)}</b></li>
              <li>داروهای جدید: <b>{fa(result.created)}</b></li>
              <li>به‌روزرسانی‌شده: <b>{fa(result.updated)}</b></li>
              <li>ردیف‌های خطا: <b>{fa(result.skipped)}</b></li>
              <li>شرکت سازندهٔ جدید: <b>{fa(result.makersCreated)}</b></li>
              <li>تامین‌کنندهٔ جدید: <b>{fa(result.suppliersCreated)}</b></li>
            </ul>
          )}
          {result.errors.length > 0 && (
            <div className="mt-3 rounded-2xl border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive">
              <p className="mb-1 font-semibold">ردیف‌های ثبت‌نشده ({fa(result.errors.length)}):</p>
              <ul className="list-disc space-y-0.5 pr-5">
                {result.errors.map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
