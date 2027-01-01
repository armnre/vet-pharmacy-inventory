import { createFileRoute, Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { LocateFixed, MapPin, Plus } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Switch } from '@project/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { ErrorState } from '../../../components/ds';
import { listLocationsAdmin, saveLocation } from '../../../lib/admin.functions';
import { useSession } from '../../../lib/session';
import { KIND_NAMES } from '../../../lib/constants';
import { fa } from '../../../lib/jalali';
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

type Kind = 'warehouse' | 'storage' | 'branch' | 'farm' | 'hall' | 'room';
type Form = { id?: string; name: string; kind: Kind; parentId: string; isCentral: boolean; active: boolean; lat: string; lng: string; radiusM: string };

const EMPTY: Form = { name: '', kind: 'branch', parentId: '', isCentral: false, active: true, lat: '', lng: '', radiusM: '' };

const numOrNull = (s: string): number | null => {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t.replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/٫/g, '.'));
  return Number.isFinite(n) ? n : NaN;
};

/** Location kind label; falls back to the stored value for any unknown kind. */
const kindLabel = (k: string) => KIND_NAMES[k] ?? k;

function Locations() {
  const { q } = useSession();
  const qc = useQueryClient();
  const locs = useQuery({ queryKey: ['locations'], queryFn: () => listLocationsAdmin({ data: { token: q.token } }) });
  const [form, setForm] = useState<Form | null>(null);
  const [locating, setLocating] = useState(false);
  const save = useMutation({
    mutationFn: (f: Form) => {
      const lat = numOrNull(f.lat);
      const lng = numOrNull(f.lng);
      const radius = numOrNull(f.radiusM);
      if (Number.isNaN(lat) || Number.isNaN(lng) || Number.isNaN(radius)) throw new Error('مقادیر موقعیت مکانی باید عدد باشند');
      if ((lat === null) !== (lng === null)) throw new Error('عرض و طول جغرافیایی باید با هم وارد شوند');
      return saveLocation({ data: { token: q.token, id: f.id, name: f.name, kind: f.kind, parentId: f.parentId, isCentral: f.isCentral, active: f.active, lat, lng, radiusM: radius } });
    },
    onSuccess: () => {
      toast.success('ذخیره شد');
      setForm(null);
      return qc.invalidateQueries();
    },
    onError: e => toast.error(e.message),
  });
  const all = locs.data ?? [];
  const roots = all.filter(l => !l.parentId);
  const sorted = roots.flatMap(r => [r, ...all.filter(l => l.parentId === r.id)]);
  const childrenOf = (id: string) => all.filter(l => l.parentId === id);

  const pickCurrent = () => {
    if (!form) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      toast.error('مرورگر شما دسترسی موقعیت مکانی ندارد');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      p => {
        setLocating(false);
        setForm(f => (f ? { ...f, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6), radiusM: f.radiusM.trim() || '150' } : f));
        toast.success('موقعیت فعلی ثبت شد');
      },
      () => {
        setLocating(false);
        toast.error('موقعیت مکانی در دسترس نیست؛ اجازهٔ موقعیت را به مرورگر بدهید');
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 },
    );
  };

  return (
    <div>
      <BackHeader
        title="شعب و محل‌ها"
        subtitle="فارم و سالن‌ها، انبارها، محل‌های نگهداری و شعب همراه با موقعیت جغرافیایی"
        action={
          <Button className="h-11 rounded-xl" onClick={() => setForm(EMPTY)}>
            <Plus className="h-4 w-4" /> محل جدید
          </Button>
        }
      />
      <LocationsGuide />
      {locs.isError ? (
        <ErrorState onRetry={() => locs.refetch()} />
      ) : !locs.data ? (
        <ListSkeleton />
      ) : sorted.length === 0 ? (
        <Card className="text-center text-sm text-muted-foreground">هنوز محلی ثبت نشده است؛ با دکمهٔ «محل جدید» شروع کنید.</Card>
      ) : (
        <div className="space-y-2">
          {sorted.map(l => {
            const kids = l.parentId ? [] : childrenOf(l.id);
            const hasGeo = typeof l.lat === 'number' && typeof l.lng === 'number';
            return (
              <Card key={l.id} className={`${l.parentId ? 'mr-5 sm:mr-8' : ''} ${l.active ? '' : 'opacity-60'}`}>
                <button
                  type="button"
                  aria-label={`ویرایش ${l.name}`}
                  onClick={() =>
                    setForm({
                      id: l.id,
                      name: l.name,
                      kind: l.kind as Kind,
                      parentId: l.parentId,
                      isCentral: l.isCentral,
                      active: l.active,
                      lat: hasGeo ? String(l.lat) : '',
                      lng: hasGeo ? String(l.lng) : '',
                      radiusM: typeof l.radiusM === 'number' ? String(l.radiusM) : '',
                    })
                  }
                  className="flex w-full min-h-[52px] flex-wrap items-center gap-2 rounded-xl text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <b className="min-w-0 flex-1 truncate">{l.name}</b>
                  <Tag tone="info">{kindLabel(l.kind)}</Tag>
                  {l.isCentral && <Tag tone="ok">مرکزی</Tag>}
                  {!l.active && <Tag tone="muted">غیرفعال</Tag>}
                </button>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
                  {kids.length > 0 && (
                    <span>
                      {kids.filter(k => k.kind === 'hall').length > 0 && `${fa(kids.filter(k => k.kind === 'hall').length)} سالن`}
                      {kids.filter(k => k.kind === 'hall').length > 0 && kids.filter(k => k.kind !== 'hall').length > 0 && ' · '}
                      {kids.filter(k => k.kind !== 'hall').length > 0 && `${fa(kids.filter(k => k.kind !== 'hall').length)} محل`}
                    </span>
                  )}
                  {hasGeo ? (
                    <span className="inline-flex items-center gap-1">
                      <MapPin aria-hidden className="h-3.5 w-3.5" />
                      <span dir="ltr" className="font-mono text-[11px]">
                        {Number(l.lat).toFixed(5)}, {Number(l.lng).toFixed(5)}
                      </span>
                      {typeof l.radiusM === 'number' && <span>· شعاع {fa(Math.round(l.radiusM))} متر</span>}
                    </span>
                  ) : (
                    <span>بدون موقعیت جغرافیایی</span>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <Dialog open={Boolean(form)} onOpenChange={v => !v && setForm(null)}>
        <DialogContent dir="rtl" className="max-h-[92dvh] w-[94%] max-w-md overflow-y-auto rounded-3xl">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>{form?.id ? 'ویرایش محل' : 'محل جدید'}</DialogTitle>
          </DialogHeader>
          {form && (
            <div className="space-y-2.5">
              <Input aria-label="نام محل" className="h-[52px] rounded-2xl" placeholder="نام (مثلاً سالن ۲ فارم الف)" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
              <select aria-label="نوع محل" className="h-[52px] w-full rounded-2xl border border-input bg-card px-3" value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as Kind })}>
                {Object.entries(KIND_NAMES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
              </select>
              <select aria-label="والد (گروه محل)" className="h-[52px] w-full rounded-2xl border border-input bg-card px-3" value={form.parentId} onChange={e => setForm({ ...form, parentId: e.target.value })}>
                <option value="">بدون والد (محل مستقل)</option>
                {roots.filter(r => r.id !== form.id).map(r => <option key={r.id} value={r.id}>زیرمجموعه {r.name}</option>)}
              </select>
              <p className="rounded-xl bg-muted/60 px-3 py-2 text-xs leading-6 text-muted-foreground">
                برای سالن یا اتاق داخل یک فارم/انبار، والد را همان فارم/انبار بگذارید. والد فقط از بین محل‌های بدون والد انتخاب می‌شود و والد با زیرمجموعه‌هایش یک «گروه» می‌سازد؛ فقط یک سطح والد مجاز است. انتقال داخلی فقط داخل یک گروه ممکن است و بین دو گروه کالا فقط با «ارسال جعبه ← دریافت جعبه» جابه‌جا می‌شود.{' '}
                <Link to="/more/guide" className="font-semibold text-primary underline">راهنمای کامل</Link>
              </p>
              <div className="rounded-2xl border p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">موقعیت جغرافیایی (اختیاری)</span>
                  <Button type="button" variant="outline" size="sm" className="h-11 rounded-xl" disabled={locating} onClick={pickCurrent}>
                    <LocateFixed className="h-4 w-4" /> {locating ? 'در حال یافتن…' : 'موقعیت فعلی من'}
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Input aria-label="عرض جغرافیایی" dir="ltr" inputMode="decimal" className="h-[52px] rounded-2xl text-left font-mono" placeholder="Lat 35.70000" value={form.lat} onChange={e => setForm({ ...form, lat: e.target.value })} />
                  <Input aria-label="طول جغرافیایی" dir="ltr" inputMode="decimal" className="h-[52px] rounded-2xl text-left font-mono" placeholder="Lng 51.40000" value={form.lng} onChange={e => setForm({ ...form, lng: e.target.value })} />
                </div>
                <Input aria-label="شعاع محدوده به متر" inputMode="numeric" className="mt-2 h-[52px] rounded-2xl" placeholder="شعاع محدوده به متر (پیش‌فرض ۱۵۰)" value={form.radiusM} onChange={e => setForm({ ...form, radiusM: e.target.value })} />
                <p className="mt-2 text-xs leading-6 text-muted-foreground">با ثبت موقعیت، محدودهٔ همین محل برای کنترل حضور و عملیات (ژئوفنس) هم به‌روز می‌شود؛ خالی‌گذاشتن هر دو یعنی محل فعلاً موقعیت ندارد.</p>
              </div>
              <label className="flex min-h-12 items-center justify-between gap-2 rounded-2xl border px-3">
                <span>انبار مرکزی (رسیدگی به درخواست‌ها)</span>
                <Switch checked={form.isCentral} onCheckedChange={v => setForm({ ...form, isCentral: v })} />
              </label>
              <label className="flex min-h-12 items-center justify-between gap-2 rounded-2xl border px-3">
                <span>فعال</span>
                <Switch checked={form.active} onCheckedChange={v => setForm({ ...form, active: v })} />
              </label>
              <Button className="h-[52px] w-full rounded-2xl" disabled={form.name.trim().length < 2 || save.isPending} onClick={() => save.mutate(form)}>
                {save.isPending ? 'در حال ذخیره…' : 'ذخیره'}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
