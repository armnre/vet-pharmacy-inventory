import { ErrorState } from '../../../components/ds';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Switch } from '@project/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { listLocationsAdmin, saveLocation } from '../../../lib/admin.functions';
import { useSession } from '../../../lib/session';
import { KIND_NAMES } from '../../../lib/constants';
import { LocationsGuide } from '../../../components/LocationsGuide';
import { BackHeader } from '../../../components/BackHeader';
import { RoleGate, ListSkeleton } from '../../../components/RoleGate';
import { Card, Tag } from '../../../components/ui-bits';

export const Route = createFileRoute('/_app/more/locations')({
  component: () => (
    <RoleGate roles={['admin']}>
      <Locations />
    </RoleGate>
  ),
});

type Kind = 'warehouse' | 'storage' | 'branch' | 'farm';
type Form = { id?: string; name: string; kind: Kind; parentId: string; isCentral: boolean; active: boolean };

function Locations() {
  const { q } = useSession();
  const qc = useQueryClient();
  const locs = useQuery({ queryKey: ['locations'], queryFn: () => listLocationsAdmin({ data: { token: q.token } }) });
  const [form, setForm] = useState<Form | null>(null);
  const save = useMutation({
    mutationFn: (f: Form) => saveLocation({ data: { token: q.token, ...f } }),
    onSuccess: () => {
      toast.success('ذخیره شد');
      setForm(null);
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });
  const roots = (locs.data ?? []).filter(l => !l.parentId);
  const sorted = roots.flatMap(r => [r, ...(locs.data ?? []).filter(l => l.parentId === r.id)]);

  return (
    <div>
      <BackHeader title="شعب و محل‌ها" subtitle="انبارها، محل‌های نگهداری، شعب و مزارع" action={<Button className="h-11 rounded-xl" onClick={() => setForm({ name: '', kind: 'branch', parentId: '', isCentral: false, active: true })}><Plus className="h-4 w-4" /> محل جدید</Button>} />
      <LocationsGuide />
      {locs.isError ? (
        <ErrorState onRetry={() => locs.refetch()} />
      ) : !locs.data ? (
        <ListSkeleton />
      ) : (
        <div className="space-y-2">
          {sorted.map(l => (
            <Card key={l.id} onClick={() => setForm({ id: l.id, name: l.name, kind: l.kind as Kind, parentId: l.parentId, isCentral: l.isCentral, active: l.active })} className={`${l.parentId ? 'mr-6' : ''} ${l.active ? '' : 'opacity-60'}`}>
              <div className="flex flex-wrap items-center gap-2">
                <b className="min-w-0 flex-1">{l.name}</b>
                <Tag tone="info">{KIND_NAMES[l.kind]}</Tag>
                {l.isCentral && <Tag tone="ok">مرکزی</Tag>}
                {!l.active && <Tag tone="muted">غیرفعال</Tag>}
              </div>
            </Card>
          ))}
        </div>
      )}
      <Dialog open={Boolean(form)} onOpenChange={v => !v && setForm(null)}>
        <DialogContent dir="rtl" className="w-[94%] max-w-md rounded-3xl">
          <DialogHeader className="text-right sm:text-right"><DialogTitle>{form?.id ? 'ویرایش محل' : 'محل جدید'}</DialogTitle></DialogHeader>
          {form && (
            <div className="space-y-2">
              <Input aria-label="نام محل" className="h-[52px] rounded-2xl" placeholder="نام (مثلاً مزرعه ب)" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
              <select aria-label="نوع محل" className="h-[52px] w-full rounded-2xl border border-input bg-card px-3" value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as Kind })}>
                {Object.entries(KIND_NAMES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
              </select>
              <select aria-label="والد (گروه محل)" className="h-[52px] w-full rounded-2xl border border-input bg-card px-3" value={form.parentId} onChange={e => setForm({ ...form, parentId: e.target.value })}>
                <option value="">بدون والد (محل مستقل)</option>
                {roots.filter(r => r.id !== form.id).map(r => <option key={r.id} value={r.id}>زیرمجموعه {r.name}</option>)}
              </select>
              <p className="rounded-xl bg-muted/60 px-3 py-2 text-xs leading-6 text-muted-foreground">
                والد فقط از بین محل‌های بدون والد انتخاب می‌شود و والد با زیرمجموعه‌هایش یک «گروه» می‌سازد؛ فقط یک سطح والد مجاز است. انتقال داخلی فقط داخل یک گروه ممکن است و بین دو گروه کالا فقط با «ارسال جعبه ← دریافت جعبه» جابه‌جا می‌شود. بدون والد یعنی گروه تک‌عضوی که فقط ارسال و دریافت دارد.{' '}
                <Link to="/more/guide" className="font-semibold text-primary underline">راهنمای کامل</Link>
              </p>
              <label className="flex min-h-12 items-center justify-between rounded-2xl border px-3">انبار مرکزی (رسیدگی به درخواست‌ها) <Switch checked={form.isCentral} onCheckedChange={v => setForm({ ...form, isCentral: v })} /></label>
              <label className="flex min-h-12 items-center justify-between rounded-2xl border px-3">فعال <Switch checked={form.active} onCheckedChange={v => setForm({ ...form, active: v })} /></label>
              <Button className="h-[52px] w-full rounded-2xl" disabled={form.name.trim().length < 2 || save.isPending} onClick={() => save.mutate(form)}>ذخیره</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
