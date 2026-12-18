import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Switch } from '@project/components/ui/switch';
import { Textarea } from '@project/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { deleteRole, listRoles, saveRole } from '../../../lib/admin.functions';
import { useSession } from '../../../lib/session';
import { ROLE_NAMES, type Role } from '../../../lib/constants';
import { fa } from '../../../lib/jalali';
import { BackHeader } from '../../../components/BackHeader';
import { ListSkeleton, RoleGate } from '../../../components/RoleGate';
import { ErrorState } from '../../../components/ds';
import { Card, Empty, Tag } from '../../../components/ui-bits';
import { useConfirm } from '../../../components/useConfirm';

export const Route = createFileRoute('/_app/more/roles')({
  component: () => (
    <RoleGate roles={['admin']}>
      <Roles />
    </RoleGate>
  ),
});

type Form = { id?: string; name: string; baseRole: Role; geoRequired: boolean; canRequest: boolean; canConsume: boolean; description: string; active: boolean };
const EMPTY: Form = { name: '', baseRole: 'branch', geoRequired: true, canRequest: true, canConsume: true, description: '', active: true };
const BASE_HINT: Record<Role, string> = {
  admin: 'همه‌چیز در همه محل‌ها',
  keeper: 'ورود، ارسال و دریافت، مصرف در محل‌های خودش',
  branch: 'مصرف، دریافت جعبه و درخواست در محل‌های خودش',
  viewer: 'فقط مشاهده و گزارش',
};

function Roles() {
  const { q } = useSession();
  const qc = useQueryClient();
  const [dialog, ask] = useConfirm();
  const list = useQuery({ queryKey: ['roles'], queryFn: () => listRoles({ data: { token: q.token } }) });
  const [form, setForm] = useState<Form | null>(null);
  const done = (msg: string) => () => {
    toast.success(msg);
    setForm(null);
    return qc.invalidateQueries();
  };
  const save = useMutation({ mutationFn: (f: Form) => saveRole({ data: { token: q.token, ...f, name: f.name.trim() } }), onSuccess: done('ذخیره شد'), onError: e => toast.error(e.message) });
  const remove = useMutation({ mutationFn: (id: string) => deleteRole({ data: { token: q.token, id } }), onSuccess: done('نقش حذف شد'), onError: e => toast.error(e.message) });
  const sw = (k: 'geoRequired' | 'canRequest' | 'canConsume' | 'active', label: string, hint: string) =>
    form && (
      <label className="flex items-start justify-between gap-3 rounded-2xl border p-3">
        <span><span className="text-sm font-semibold">{label}</span><span className="block text-xs leading-6 text-muted-foreground">{hint}</span></span>
        <Switch checked={form[k]} onCheckedChange={v => setForm({ ...form, [k]: v })} />
      </label>
    );
  return (
    <div>
      <BackHeader title="نقش‌ها" subtitle="نقش‌های سفارشی مثل دامپزشک، کارگر، مدیر مزرعه" action={<Button className="h-11 rounded-xl" onClick={() => setForm(EMPTY)}><Plus className="h-4 w-4" /> نقش جدید</Button>} />
      {list.isError ? <ErrorState onRetry={() => list.refetch()} /> : !list.data ? <ListSkeleton /> : list.data.length ? (
        <div className="grid gap-2 lg:grid-cols-2">
          {list.data.map(r => (
            <Card key={r.id} className={r.active ? '' : 'opacity-60'}>
              <div className="flex flex-wrap items-center gap-2">
                <button className="min-w-0 flex-1 truncate text-right font-bold" onClick={() => setForm(r)}>{r.name}</button>
                {r.geoRequired && <Tag tone="warn">ملزم به محدوده</Tag>}
                {!r.active && <Tag tone="muted">غیرفعال</Tag>}
                <button
                  aria-label="حذف نقش"
                  className="grid h-10 w-10 place-items-center rounded-xl text-destructive disabled:opacity-40"
                  disabled={remove.isPending}
                  onClick={() => ask({ title: `حذف نقش «${r.name}»`, body: r.users ? `${fa(r.users)} کاربر این نقش را دارند؛ اول نقش آن‌ها را عوض کنید یا نقش را غیرفعال کنید.` : 'این نقش حذف می‌شود.', confirm: 'حذف', danger: true, onConfirm: () => remove.mutate(r.id) })}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-1 text-xs leading-6 text-muted-foreground">
                دسترسی پایه: {ROLE_NAMES[r.baseRole]} · {fa(r.users)} کاربر · {[r.canConsume && 'ثبت مصرف', r.canRequest && 'درخواست دارو از انبار'].filter(Boolean).join('، ') || 'بدون مصرف/درخواست'}
                {r.description && <div>{r.description}</div>}
              </div>
            </Card>
          ))}
        </div>
      ) : <Empty>هنوز نقش سفارشی نساخته‌اید. مثلاً «دامپزشک» با دسترسی شعبه و تیک محدوده.</Empty>}
      <Dialog open={Boolean(form)} onOpenChange={v => !v && setForm(null)}>
        <DialogContent dir="rtl" className="max-h-[90dvh] w-[94%] max-w-md overflow-y-auto rounded-3xl">
          <DialogHeader className="text-right sm:text-right"><DialogTitle>{form?.id ? 'ویرایش نقش' : 'نقش جدید'}</DialogTitle></DialogHeader>
          {form && (
            <div className="space-y-2">
              <Input className="h-[52px] rounded-2xl" placeholder="نام نقش (مثلاً دامپزشک)" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
              <label className="block text-xs font-semibold text-muted-foreground">سطح دسترسی پایه</label>
              <select aria-label="سطح دسترسی پایه" className="h-[52px] w-full rounded-2xl border border-input bg-card px-3" value={form.baseRole} onChange={e => setForm({ ...form, baseRole: e.target.value as Role })}>
                {(Object.keys(ROLE_NAMES) as Role[]).map(k => <option key={k} value={k}>{ROLE_NAMES[k]} — {BASE_HINT[k]}</option>)}
              </select>
              {sw('geoRequired', 'ملزم به محدوده', 'مصرف فقط داخل محدودهٔ محل (یا محدودهٔ این نقش) ثبت می‌شود. دامپزشک در هر مزرعه‌ای که به او داده شده مجاز است.')}
              {sw('canConsume', 'اجازهٔ ثبت مصرف', 'دکمهٔ «ثبت مصرف» برای این نقش فعال باشد.')}
              {sw('canRequest', 'اجازهٔ درخواست دارو', 'می‌تواند از انبار والد یا انبار مرکزی دارو درخواست کند.')}
              <Textarea className="rounded-2xl" placeholder="توضیح (اختیاری)" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
              {sw('active', 'فعال', 'نقش غیرفعال به کاربر جدید داده نمی‌شود و کاربرانش دسترسی پایه می‌گیرند.')}
              <Button className="h-[52px] w-full rounded-2xl" disabled={form.name.trim().length < 2 || save.isPending} onClick={() => save.mutate(form)}>ذخیره</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {dialog}
    </div>
  );
}
