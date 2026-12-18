import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Plus, Search } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Switch } from '@project/components/ui/switch';
import { Textarea } from '@project/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { listSuppliers, saveSupplier } from '../../../lib/procurement.functions';
import { useSession } from '../../../lib/session';
import { BackHeader } from '../../../components/BackHeader';
import { ListSkeleton, RoleGate } from '../../../components/RoleGate';
import { ErrorState } from '../../../components/ds';
import { Card, Empty, Tag } from '../../../components/ui-bits';

export const Route = createFileRoute('/_app/more/suppliers')({
  component: () => (
    <RoleGate roles={['admin', 'keeper', 'viewer']}>
      <Suppliers />
    </RoleGate>
  ),
});

type Form = { id?: string; name: string; phone: string; contact: string; notes: string; active: boolean };

function Suppliers() {
  const { q, can } = useSession();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['suppliers'], queryFn: () => listSuppliers({ data: { token: q.token } }) });
  const [form, setForm] = useState<Form | null>(null);
  const [search, setSearch] = useState('');
  const save = useMutation({
    mutationFn: (f: Form) => saveSupplier({ data: { token: q.token, ...f, name: f.name.trim() } }),
    onSuccess: () => {
      toast.success('ذخیره شد');
      setForm(null);
      return qc.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: e => toast.error(e.message),
  });
  const edit = can('admin', 'keeper');
  const rows = (list.data ?? []).filter(s => s.name.includes(search) || s.phone.includes(search));
  return (
    <div>
      <BackHeader title="تامین‌کنندگان" subtitle="شرکت‌های پخش و فروشندگان دارو" action={edit && <Button className="h-11 rounded-xl" onClick={() => setForm({ name: '', phone: '', contact: '', notes: '', active: true })}><Plus className="h-4 w-4" /> جدید</Button>} />
      <div className="relative mb-3">
        <Search className="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="جستجو" className="h-[52px] rounded-2xl pr-10" />
      </div>
      {list.isError ? <ErrorState onRetry={() => list.refetch()} /> : !list.data ? <ListSkeleton /> : rows.length ? (
        <div className="grid gap-2 lg:grid-cols-2">
          {rows.map(s => (
            <Card key={s.id} onClick={edit ? () => setForm(s) : undefined} className={s.active ? '' : 'opacity-60'}>
              <div className="flex items-center gap-2"><b className="min-w-0 flex-1 truncate">{s.name}</b>{!s.active && <Tag tone="muted">غیرفعال</Tag>}</div>
              <div className="mt-1 text-xs text-muted-foreground">{[s.contact, s.phone].filter(Boolean).join(' · ') || '—'}</div>
            </Card>
          ))}
        </div>
      ) : <Empty>تامین‌کننده‌ای ثبت نشده</Empty>}
      <Dialog open={Boolean(form)} onOpenChange={v => !v && setForm(null)}>
        <DialogContent dir="rtl" className="w-[94%] max-w-md rounded-3xl">
          <DialogHeader className="text-right sm:text-right"><DialogTitle>{form?.id ? 'ویرایش تامین‌کننده' : 'تامین‌کنندهٔ جدید'}</DialogTitle></DialogHeader>
          {form && (
            <div className="space-y-2">
              <Input className="h-[52px] rounded-2xl" placeholder="نام" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
              <Input className="h-[52px] rounded-2xl" placeholder="فرد رابط" value={form.contact} onChange={e => setForm({ ...form, contact: e.target.value })} />
              <Input className="h-[52px] rounded-2xl" dir="ltr" inputMode="tel" placeholder="تلفن" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />
              <Textarea className="rounded-2xl" placeholder="یادداشت" value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />
              <label className="flex min-h-12 items-center justify-between rounded-2xl border px-3">فعال <Switch checked={form.active} onCheckedChange={v => setForm({ ...form, active: v })} /></label>
              {form.name.trim().length > 0 && form.name.trim().length < 2 && <p className="text-xs text-destructive">نام حداقل ۲ حرف</p>}
              <Button className="h-[52px] w-full rounded-2xl" disabled={form.name.trim().length < 2 || save.isPending} onClick={() => save.mutate(form)}>ذخیره</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
