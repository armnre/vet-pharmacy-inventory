import { ErrorState } from '../../../components/ds';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { KeyRound, Plus } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Switch } from '@project/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { listRoles, listStaff, resetStaffPassword, saveStaff, setStaffActive } from '../../../lib/admin.functions';
import { useSession } from '../../../lib/session';
import { ROLE_NAMES, type Role } from '../../../lib/constants';
import { BackHeader } from '../../../components/BackHeader';
import { RoleGate, ListSkeleton } from '../../../components/RoleGate';
import { Card, Tag } from '../../../components/ui-bits';

export const Route = createFileRoute('/_app/more/users')({
  component: () => (
    <RoleGate roles={['admin']}>
      <Users />
    </RoleGate>
  ),
});

type Form = { id?: string; name: string; phone: string; role: Role; customRoleId: string; locationIds: string[] };
const empty: Form = { name: '', phone: '', role: 'branch', customRoleId: '', locationIds: [] };

function Users() {
  const { q, me } = useSession();
  const qc = useQueryClient();
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => listStaff({ data: { token: q.token } }) });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => listRoles({ data: { token: q.token } }) });
  const roleName = (s: { role: string; customRoleId: string }) => roles.data?.find(r => r.id === s.customRoleId)?.name ?? ROLE_NAMES[s.role as Role];
  const [form, setForm] = useState<Form | null>(null);
  const [err, setErr] = useState('');
  const name = (id: string) => me.locations.find(l => l.id === id)?.name ?? '';
  const save = useMutation({
    mutationFn: (f: Form) => saveStaff({ data: { token: q.token, id: f.id, staff: { name: f.name, phone: f.phone, role: f.role, customRoleId: f.customRoleId || undefined, locationIds: f.locationIds } } }),
    onSuccess: () => {
      toast.success('ذخیره شد');
      setForm(null);
      return qc.invalidateQueries({ queryKey: ['staff'] });
    },
    onError: e => setErr(e.message),
  });
  const [temp, setTemp] = useState<{ name: string; username: string; password: string } | null>(null);
  const reset = useMutation({
    mutationFn: async (v: { id: string; name: string }) => ({ name: v.name, ...(await resetStaffPassword({ data: { token: q.token, id: v.id } })) }),
    onSuccess: setTemp,
    onError: e => toast.error(e.message),
  });
  const toggle = useMutation({
    mutationFn: (v: { id: string; active: boolean }) => setStaffActive({ data: { token: q.token, ...v } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['staff'] }),
    onError: e => toast.error(e.message),
  });
  const submit = () => {
    if (!form) return;
    if (form.name.trim().length < 2) return setErr('نام را وارد کنید');
    if (form.phone.replace(/\D/g, '').length < 10 && !/[۰-۹]{10}/.test(form.phone)) return setErr('شماره موبایل معتبر وارد کنید');
    if ((form.role === 'keeper' || form.role === 'branch') && !form.locationIds.length) return setErr('حداقل یک محل انتخاب کنید');
    setErr('');
    save.mutate(form);
  };

  return (
    <div>
      <BackHeader title="کاربران" subtitle="حساب‌ها، نقش‌ها و محل‌های مجاز" action={<Button className="h-11 rounded-xl" onClick={() => { setErr(''); setForm(empty); }}><Plus className="h-4 w-4" /> کاربر جدید</Button>} />
      {staff.isError ? (
        <ErrorState onRetry={() => staff.refetch()} />
      ) : !staff.data ? (
        <ListSkeleton />
      ) : (
        <div className="space-y-2">
          {staff.data.map(s => (
            <Card key={s.id} className={s.active ? '' : 'opacity-60'}>
              <div className="flex flex-wrap items-center gap-2">
                <button className="min-w-0 flex-1 text-right font-bold" onClick={() => { setErr(''); setForm({ id: s.id, name: s.name, phone: s.phone, role: s.role as Role, customRoleId: s.customRoleId, locationIds: s.locationIds }); }}>
                  {s.name}
                </button>
                <Tag tone="info">{roleName(s)}</Tag>
                {s.id !== me.id && <Button variant="outline" className="h-10 rounded-xl px-3 text-xs" disabled={reset.isPending} onClick={() => reset.mutate({ id: s.id, name: s.name })}><KeyRound className="h-4 w-4" /> رمز موقت</Button>}
                {s.id !== me.id && <Switch checked={s.active} onCheckedChange={v => toggle.mutate({ id: s.id, active: v })} aria-label="فعال" />}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                <span dir="ltr" className="font-mono">{s.phone}</span> · {s.locationIds.length ? s.locationIds.map(name).join('، ') : 'همه محل‌ها'}
              </div>
            </Card>
          ))}
        </div>
      )}
      <Dialog open={Boolean(temp)} onOpenChange={v => !v && setTemp(null)}>
        <DialogContent dir="rtl" className="w-[94%] max-w-sm rounded-3xl">
          <DialogHeader className="text-right sm:text-right"><DialogTitle>رمز موقت {temp?.name}</DialogTitle></DialogHeader>
          {temp && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">این اطلاعات را به کاربر بدهید. بار اول که وارد شود باید رمز را عوض کند. این رمز دوباره نشان داده نمی‌شود.</p>
              <div className="space-y-1 rounded-2xl bg-secondary p-3 font-mono text-base" dir="ltr">
                <div>username: <b>{temp.username}</b></div>
                <div>password: <b>{temp.password}</b></div>
              </div>
              <Button className="h-12 w-full rounded-xl" onClick={() => navigator.clipboard?.writeText(`نام کاربری: ${temp.username}\nرمز موقت: ${temp.password}`).then(() => toast.success('کپی شد'))}>کپی</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(form)} onOpenChange={v => !v && setForm(null)}>
        <DialogContent dir="rtl" className="max-h-[90dvh] w-[94%] max-w-md overflow-y-auto rounded-3xl">
          <DialogHeader className="text-right sm:text-right"><DialogTitle>{form?.id ? 'ویرایش کاربر' : 'کاربر جدید'}</DialogTitle></DialogHeader>
          {form && (
            <div className="space-y-2">
              <Input className="h-[52px] rounded-2xl" placeholder="نام و نام خانوادگی" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
              <Input className="h-[52px] rounded-2xl" dir="ltr" inputMode="tel" placeholder="09xxxxxxxxx" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />
              <select
                aria-label="نقش"
                className="h-[52px] w-full rounded-2xl border border-input bg-card px-3"
                value={form.customRoleId ? `c:${form.customRoleId}` : form.role}
                disabled={form.id === me.id}
                onChange={e => {
                  const v = e.target.value;
                  if (v.startsWith('c:')) {
                    const r = roles.data?.find(x => x.id === v.slice(2));
                    setForm({ ...form, customRoleId: v.slice(2), role: (r?.baseRole ?? 'branch') as Role });
                  } else setForm({ ...form, customRoleId: '', role: v as Role });
                }}
              >
                <optgroup label="نقش‌های پایه">{Object.entries(ROLE_NAMES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</optgroup>
                {Boolean(roles.data?.some(r => !r.system)) && <optgroup label="نقش‌های سفارشی">{roles.data!.filter(r => !r.system && (r.active || r.id === form.customRoleId)).map(r => <option key={r.id} value={`c:${r.id}`}>{r.name} (دسترسی {ROLE_NAMES[r.baseRole]})</option>)}</optgroup>}
              </select>
              {(form.role === 'keeper' || form.role === 'branch') && (
                <div className="grid gap-2">
                  <div className="text-sm font-semibold text-muted-foreground">محل‌های دسترسی</div>
                  {me.locations.map(l => (
                    <label key={l.id} className="flex min-h-12 items-center gap-3 rounded-2xl border px-3">
                      <input type="checkbox" className="h-5 w-5 accent-[hsl(var(--primary))]" checked={form.locationIds.includes(l.id)} onChange={e => setForm({ ...form, locationIds: e.target.checked ? [...form.locationIds, l.id] : form.locationIds.filter(x => x !== l.id) })} />
                      {l.name}
                    </label>
                  ))}
                </div>
              )}
              {err && <p className="text-sm text-destructive">{err}</p>}
              <Button className="h-[52px] w-full rounded-2xl" disabled={save.isPending} onClick={submit}>ذخیره</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
