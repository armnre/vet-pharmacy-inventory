import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Archive, Lock, Plus, ShieldCheck } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Switch } from '@project/components/ui/switch';
import { Textarea } from '@project/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { deleteRole, listLocationsAdmin, listRoles, saveRole } from '../../../lib/admin.functions';
import { useSession } from '../../../lib/session';
import { ROLE_NAMES, type Role } from '../../../lib/constants';
import { allowedForBase, PERM_TITLE, PERMISSION_GROUPS, permissionsForBase, type PermKey } from '../../../lib/permissions';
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

type Form = { id?: string; name: string; baseRole: Role; geoRequired: boolean; attendanceTracked: boolean; permissions: PermKey[]; locationIds: string[]; description: string; active: boolean };
const EMPTY: Form = { name: '', baseRole: 'branch', geoRequired: true, attendanceTracked: true, permissions: permissionsForBase('branch'), locationIds: [], description: '', active: true };
const BASE_HINT: Record<Role, string> = {
  admin: 'همه‌چیز در همه محل‌ها',
  keeper: 'ورود، ارسال و دریافت، مصرف در محل‌های خودش',
  branch: 'مصرف، دریافت جعبه و درخواست در محل‌های خودش',
  viewer: 'فقط مشاهده و گزارش',
};
const ALL_KEYS = PERMISSION_GROUPS.flatMap(g => g.items.map(i => i.key));

type Row = Awaited<ReturnType<typeof listRoles>>[number];

function Roles() {
  const { q } = useSession();
  const qc = useQueryClient();
  const [dialog, ask] = useConfirm();
  const list = useQuery({ queryKey: ['roles'], queryFn: () => listRoles({ data: { token: q.token } }) });
  const locs = useQuery({ queryKey: ['locations-admin'], queryFn: () => listLocationsAdmin({ data: { token: q.token } }) });
  const [form, setForm] = useState<Form | null>(null);
  const done = (msg: string) => () => {
    toast.success(msg);
    setForm(null);
    return qc.invalidateQueries();
  };
  const save = useMutation({
    mutationFn: (f: Form) => saveRole({ data: { token: q.token, ...f, name: f.name.trim() } }),
    onSuccess: done('نقش ذخیره شد'),
    onError: e => toast.error(e.message),
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteRole({ data: { token: q.token, id } }), onSuccess: done('نقش غیرفعال شد'), onError: e => toast.error(e.message) });

  const open = (r: Row) =>
    setForm({
      id: r.id,
      name: r.name,
      baseRole: r.baseRole as Role,
      geoRequired: r.geoRequired,
      attendanceTracked: r.attendanceTracked,
      permissions: ALL_KEYS.filter(k => r.permissions.includes(k)),
      locationIds: r.locationIds,
      description: r.description,
      active: r.active,
    });
  const setBase = (base: Role) => form && setForm({ ...form, baseRole: base, permissions: allowedForBase(base), attendanceTracked: base === 'keeper' || base === 'branch' });
  const togglePerm = (k: PermKey, on: boolean) => form && setForm({ ...form, permissions: on ? [...form.permissions, k] : form.permissions.filter(x => x !== k) });
  const toggleLoc = (id: string, on: boolean) => form && setForm({ ...form, locationIds: on ? [...form.locationIds, id] : form.locationIds.filter(x => x !== id) });

  const sw = (k: 'geoRequired' | 'attendanceTracked' | 'active', label: string, hint: string) =>
    form && (
      <label className="flex items-start justify-between gap-3 rounded-2xl border p-3">
        <span><span className="text-sm font-semibold">{label}</span><span className="block text-xs leading-6 text-muted-foreground">{hint}</span></span>
        <Switch checked={form[k]} onCheckedChange={v => setForm({ ...form, [k]: v })} />
      </label>
    );

  const system = list.data?.filter(r => r.system) ?? [];
  const custom = list.data?.filter(r => !r.system) ?? [];
  const allowedNow = form ? allowedForBase(form.baseRole) : [];
  const activeLocs = (locs.data ?? []).filter(l => l.active);

  const card = (r: Row) => (
    <Card key={r.id} className={r.active ? '' : 'bg-muted/40'}>
      <div className="flex flex-wrap items-center gap-2">
        {r.system ? (
          <span className="flex min-w-0 flex-1 items-center gap-1.5 font-bold"><Lock aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />{r.name}</span>
        ) : (
          <button className="min-h-11 min-w-0 flex-1 truncate text-right font-bold" onClick={() => open(r)}>{r.name}</button>
        )}
        {r.system && <Tag tone="info">سیستمی</Tag>}
        {r.geoRequired && <Tag tone="warn">ملزم به محدوده</Tag>}
        {r.attendanceTracked && <Tag tone="info">مشمول حضور</Tag>}
        {!r.system && !r.active && <Tag tone="muted">غیرفعال</Tag>}
        {!r.system && r.deletable && (
          <button
            aria-label={`غیرفعال‌سازی نقش ${r.name}`}
            className="grid h-11 w-11 place-items-center rounded-xl text-destructive disabled:opacity-40"
            disabled={remove.isPending}
            onClick={() =>
              ask({
                title: `غیرفعال‌سازی نقش «${r.name}»`,
                body: r.users
                  ? `${fa(r.users)} کاربر این نقش را دارند؛ اول نقش آن‌ها را عوض کنید. رکورد نقش حذف نمی‌شود و برای سوابق می‌ماند.`
                  : 'این نقش غیرفعال (حذف نرم) می‌شود؛ رکورد آن حذف فیزیکی نمی‌شود و برای سوابق و گزارش‌ها می‌ماند.',
                confirm: 'غیرفعال‌سازی',
                danger: true,
                onConfirm: () => remove.mutate(r.id),
              })
            }
          >
            <Archive aria-hidden className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="mt-1 text-xs leading-6 text-muted-foreground">
        دسترسی پایه: {ROLE_NAMES[r.baseRole]} · {fa(r.users)} کاربر · {fa(r.permissions.length)} مجوز
        {r.locationIds.length > 0 && <> · محدود به {fa(r.locationIds.length)} محل</>}
        {r.description && <div>{r.description}</div>}
      </div>
      {r.system ? (
        <details className="mt-2 text-xs">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-primary">نمایش مجوزهای این نقش</summary>
          <div className="flex flex-wrap gap-1.5 pb-1 pt-1">
            {r.permissions.map(k => <Tag key={k} tone="muted">{PERM_TITLE[k as PermKey] ?? k}</Tag>)}
          </div>
        </details>
      ) : (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(Object.keys(PERM_TITLE) as PermKey[]).filter(k => r.permissions.includes(k)).slice(0, 6).map(k => <Tag key={k} tone="muted">{PERM_TITLE[k]}</Tag>)}
          {r.permissions.length > 6 && <Tag tone="muted">+{fa(r.permissions.length - 6)}</Tag>}
          {r.permissions.length === 0 && <Tag tone="muted">بدون مجوز</Tag>}
        </div>
      )}
    </Card>
  );

  return (
    <div>
      <BackHeader title="نقش‌ها" subtitle="نقش‌های سفارشی مثل دامپزشک، کارگر، مدیر مزرعه" action={<Button className="h-11 rounded-xl" onClick={() => setForm(EMPTY)}><Plus className="h-4 w-4" /> نقش جدید</Button>} />
      {list.isError ? (
        <ErrorState onRetry={() => list.refetch()} />
      ) : !list.data ? (
        <ListSkeleton />
      ) : (
        <div className="space-y-5">
          <section aria-labelledby="custom-roles-h">
            <h2 id="custom-roles-h" className="mb-2 text-sm font-bold">نقش‌های سفارشی</h2>
            {custom.length ? <div className="grid gap-2 lg:grid-cols-2">{custom.map(card)}</div> : <Empty>هنوز نقش سفارشی نساخته‌اید. مثلاً «دامپزشک» با دسترسی شعبه و تیک محدوده.</Empty>}
          </section>
          {system.length > 0 && (
            <section aria-labelledby="system-roles-h">
              <h2 id="system-roles-h" className="mb-2 flex items-center gap-1.5 text-sm font-bold"><ShieldCheck aria-hidden className="h-4 w-4" /> نقش‌های سیستمی</h2>
              <p className="mb-2 text-xs leading-6 text-muted-foreground">این چهار نقش ثابت‌اند، قابل ویرایش یا حذف نیستند و همیشه همهٔ مجوزهای الگوی خودشان را دارند.</p>
              <div className="grid gap-2 lg:grid-cols-2">{system.map(card)}</div>
            </section>
          )}
        </div>
      )}
      <Dialog open={Boolean(form)} onOpenChange={v => !v && setForm(null)}>
        <DialogContent dir="rtl" className="max-h-[90dvh] w-[94%] max-w-xl overflow-y-auto rounded-3xl">
          <DialogHeader className="text-right sm:text-right"><DialogTitle>{form?.id ? `ویرایش نقش «${form.name}»` : 'نقش جدید'}</DialogTitle></DialogHeader>
          {form && (
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">نام نقش</span>
                <Input className="h-[52px] rounded-2xl" placeholder="مثلاً دامپزشک" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">الگوی پایه (سقف مجوزها)</span>
                <select aria-label="سطح دسترسی پایه" className="h-[52px] w-full rounded-2xl border border-input bg-card px-3" value={form.baseRole} onChange={e => setBase(e.target.value as Role)}>
                  {(Object.keys(ROLE_NAMES) as Role[]).map(k => <option key={k} value={k}>{ROLE_NAMES[k]} — {BASE_HINT[k]}</option>)}
                </select>
              </label>
              {sw('geoRequired', 'ملزم به محدوده', 'مصرف فقط داخل محدودهٔ محل (یا محدودهٔ این نقش) ثبت می‌شود. دامپزشک در هر مزرعه‌ای که به او داده شده مجاز است.')}
              {sw('attendanceTracked', 'مشمول ثبت حضور و غیاب', 'کاربران این نقش صفحهٔ «حضور» و دکمهٔ ثبت حضور را می‌بینند (وقتی سامانهٔ حضور در تنظیمات فعال باشد).')}

              <fieldset className="rounded-2xl border p-3">
                <legend className="px-1 text-sm font-semibold">مجوزها</legend>
                <p className="text-xs leading-6 text-muted-foreground">هر نقش فقط مجوزهای الگوی پایهٔ خودش را می‌تواند داشته باشد؛ بقیه غیرفعال‌اند. مجوزی که تیک نخورد، هم از منو پنهان است و هم سرور آن را رد می‌کند.</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" className="h-11 rounded-xl" onClick={() => setForm({ ...form, permissions: allowedForBase(form.baseRole) })}>همهٔ مجازها</Button>
                  <Button type="button" variant="outline" size="sm" className="h-11 rounded-xl" onClick={() => setForm({ ...form, permissions: [] })}>هیچ‌کدام</Button>
                  <span className="text-xs text-muted-foreground">{fa(form.permissions.length)} از {fa(allowedNow.length)} مجاز</span>
                </div>
                <div className="mt-2 space-y-3">
                  {PERMISSION_GROUPS.map(g => (
                    <div key={g.key}>
                      <div className="mb-1 text-xs font-bold text-muted-foreground">{g.title}</div>
                      <div className="grid gap-1 sm:grid-cols-2">
                        {g.items.map(it => {
                          const can = allowedNow.includes(it.key);
                          return (
                            <label key={it.key} className={`flex min-h-11 items-start gap-2 rounded-xl border px-2.5 py-2 text-sm ${can ? '' : 'opacity-50'}`}>
                              <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" disabled={!can} checked={form.permissions.includes(it.key)} onChange={e => togglePerm(it.key, e.target.checked)} />
                              <span className="min-w-0">
                                <span className="block leading-6">{it.title}</span>
                                <span className="block text-[11px] leading-5 text-muted-foreground">{can ? it.hint ?? '' : 'در این الگوی پایه مجاز نیست'}</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </fieldset>

              <fieldset className="rounded-2xl border p-3">
                <legend className="px-1 text-sm font-semibold">محدودهٔ محل‌ها (اختیاری)</legend>
                <p className="text-xs leading-6 text-muted-foreground">خالی یعنی همهٔ محل‌های مجاز کاربر. با انتخاب محل، این نقش فقط به همان محل‌ها دسترسی دارد.</p>
                {locs.isError ? (
                  <div className="mt-2 text-xs text-destructive">فهرست محل‌ها بارگذاری نشد. <button type="button" className="underline" onClick={() => locs.refetch()}>تلاش دوباره</button></div>
                ) : !locs.data ? (
                  <div className="mt-2 text-xs text-muted-foreground">در حال بارگذاری محل‌ها…</div>
                ) : (
                  <div className="mt-2 grid gap-1 sm:grid-cols-2">
                    {activeLocs.map(l => (
                      <label key={l.id} className="flex min-h-11 items-center gap-2 rounded-xl border px-2.5 py-2 text-sm">
                        <input type="checkbox" className="h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" checked={form.locationIds.includes(l.id)} onChange={e => toggleLoc(l.id, e.target.checked)} />
                        <span className="min-w-0 truncate">{l.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">توضیح (اختیاری)</span>
                <Textarea className="rounded-2xl" placeholder="توضیح نقش" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
              </label>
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
