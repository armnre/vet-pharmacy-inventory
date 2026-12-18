import { ErrorState } from '../../../components/ds';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Plus, Search } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Switch } from '@project/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { saveItem } from '../../../lib/admin.functions';
import { getCatalog } from '../../../lib/ops.functions';
import { listManufacturers, listSuppliers } from '../../../lib/procurement.functions';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { useSession } from '../../../lib/session';
import { fa, normDigits } from '../../../lib/jalali';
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

type Form = { id?: string; name: string; category: string; unit: string; minStock: string; storage: string; withdrawalDays: string; unitPrice: string; reorderPoint: string; reorderQty: string; maxStock: string; controlled: boolean; coldChain: boolean; supplierId: string; manufacturerId: string; active: boolean };
const EMPTY: Form = { name: '', category: '', unit: '', minStock: '0', storage: '', withdrawalDays: '0', unitPrice: '0', reorderPoint: '0', reorderQty: '0', maxStock: '0', controlled: false, coldChain: false, supplierId: '', manufacturerId: '', active: true };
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
    mutationFn: (f: Form) => saveItem({ data: { token: q.token, id: f.id, name: f.name.trim(), category: f.category, unit: f.unit, storage: f.storage, minStock: n(f.minStock), withdrawalDays: n(f.withdrawalDays), unitPrice: n(f.unitPrice), reorderPoint: n(f.reorderPoint), reorderQty: n(f.reorderQty), maxStock: n(f.maxStock), controlled: f.controlled, coldChain: f.coldChain, supplierId: f.supplierId || undefined, manufacturerId: f.manufacturerId || undefined, active: f.active } }),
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
      <BackHeader title="کاتالوگ داروها" subtitle="تعریف دارو، حداقل موجودی و دوره منع مصرف" action={<Button className="h-11 rounded-xl" onClick={() => setForm(EMPTY)}><Plus className="h-4 w-4" /> داروی جدید</Button>} />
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
            <Card key={i.id} onClick={() => setForm({ id: i.id, name: i.name, category: i.category, unit: i.unit, storage: i.storage, minStock: String(i.minStock), withdrawalDays: String(i.withdrawalDays), unitPrice: String(i.unitPrice ?? 0), reorderPoint: String(i.reorderPoint), reorderQty: String(i.reorderQty), maxStock: String(i.maxStock), controlled: i.controlled, coldChain: i.coldChain, supplierId: i.supplierId, manufacturerId: i.manufacturerId, active: i.active })} className={i.active ? '' : 'opacity-60'}>
              <div className="flex flex-wrap items-center gap-2">
                <b className="min-w-0 flex-1">{i.name}</b>
                {i.withdrawalDays > 0 && <Tag tone="warn">منع مصرف {fa(i.withdrawalDays)} روز</Tag>}
                {i.controlled && <Tag tone="bad">تحت کنترل</Tag>}
                {i.coldChain && <Tag tone="info">زنجیرهٔ سرد</Tag>}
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
              <label className="flex min-h-12 items-center justify-between rounded-2xl border px-3">تحت کنترل (فقط مدیر) <Switch checked={form.controlled} disabled={!can('admin')} onCheckedChange={v => setForm({ ...form, controlled: v })} /></label>
              <label className="flex min-h-12 items-center justify-between rounded-2xl border px-3">نیازمند زنجیرهٔ سرد <Switch checked={form.coldChain} onCheckedChange={v => setForm({ ...form, coldChain: v })} /></label>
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
