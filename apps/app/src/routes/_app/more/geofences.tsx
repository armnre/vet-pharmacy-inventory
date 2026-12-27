import { ErrorState } from '../../../components/ds';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Crosshair, MapPinned, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Switch } from '@project/components/ui/switch';
import { deleteGeofence, listGeofences, saveGeofence } from '../../../lib/geofence.functions';
import { listLocationsAdmin } from '../../../lib/admin.functions';
import { getMapMeta } from '../../../lib/map.functions';
import { createMap } from '../../../lib/mapLeaflet';
import { ROLE_NAMES, type Role } from '../../../lib/constants';
import { listRoles } from '../../../lib/admin.functions';
import { useSession } from '../../../lib/session';
import { fa } from '../../../lib/jalali';
import { BackHeader } from '../../../components/BackHeader';
import { RoleGate, ListSkeleton } from '../../../components/RoleGate';
import { Card, Empty, Section, Tag } from '../../../components/ui-bits';

export const Route = createFileRoute('/_app/more/geofences')({
  component: () => (
    <RoleGate roles={['admin']}>
      <GeofencesPage />
    </RoleGate>
  ),
});

type Form = { id?: string; name: string; scopeType: 'site' | 'role'; scopeId: string; lat: number; lng: number; radiusM: number; active: boolean };
const ROLES: Role[] = ['admin', 'keeper', 'branch', 'viewer'];
const TEHRAN: [number, number] = [35.69, 51.39];
const sel = 'h-[52px] w-full rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 border-input bg-card px-3 text-base';

function GeofencesPage() {
  const { q } = useSession();
  const qc = useQueryClient();
  const customRoles = useQuery({ queryKey: ['roles'], queryFn: () => listRoles({ data: { token: q.token } }) });
  const fences = useQuery({ queryKey: ['geofences'], queryFn: () => listGeofences({ data: { token: q.token } }) });
  const locs = useQuery({ queryKey: ['locations', 'admin'], queryFn: () => listLocationsAdmin({ data: { token: q.token } }) });
  const meta = useQuery({ queryKey: ['map-meta'], queryFn: () => getMapMeta({ data: { token: q.token } }) });

  const [form, setForm] = useState<Form | null>(null);

  const save = useMutation({
    mutationFn: (f: Form) => saveGeofence({ data: { token: q.token, fence: f } }),
    onSuccess: () => {
      toast.success('محدوده ذخیره شد');
      setForm(null);
      return qc.invalidateQueries({ queryKey: ['geofences'] });
    },
    onError: e => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (id: string) => deleteGeofence({ data: { token: q.token, id } }),
    onSuccess: () => {
      toast.success('محدوده حذف شد');
      if (form?.id) setForm(null);
      return qc.invalidateQueries({ queryKey: ['geofences'] });
    },
    onError: e => toast.error(e.message),
  });

  const startNew = () => {
    setForm({ name: '', scopeType: 'site', scopeId: locs.data?.[0]?.id ?? '', lat: TEHRAN[0], lng: TEHRAN[1], radiusM: 200, active: true });
  };

  const useMyPosition = () => {
    if (!navigator.geolocation) return toast.error('مرورگر از موقعیت مکانی پشتیبانی نمی‌کند');
    navigator.geolocation.getCurrentPosition(
      p => setForm(f => (f ? { ...f, lat: p.coords.latitude, lng: p.coords.longitude } : f)),
      () => toast.error('اجازهٔ موقعیت مکانی رد شد'),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const valid = Boolean(form && form.name.trim() && form.scopeId && Number.isFinite(form.lat) && Number.isFinite(form.lng) && form.radiusM >= 10);

  return (
    <div>
      <BackHeader
        title="محدوده‌ها"
        subtitle="نقطه و شعاع روی نقشه؛ برای سایت و نقش"
        action={
          <Button className="h-11 rounded-xl" onClick={startNew}>
            <Plus className="h-4 w-4" /> محدودهٔ جدید
          </Button>
        }
      />

      <FenceMap
        tileUrl={meta.data?.tileUrl ?? ''}
        form={form}
        onPick={(lat, lng) => setForm(f => (f ? { ...f, lat, lng } : f))}
      />

      {form && (
        <Section title={form.id ? 'ویرایش محدوده' : 'محدودهٔ جدید'}>
          <div className="space-y-2 rounded-2xl border border-border/70 bg-card shadow-sm p-4">
            <label className="block text-xs font-semibold text-muted-foreground">
              نام
              <Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="مثلاً انبار مرکزی" className="mt-1 h-12 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs font-semibold text-muted-foreground">
                نوع محدوده
                <select
                  aria-label="نوع محدوده"
                  className={sel}
                  value={form.scopeType}
                  onChange={e => setForm({ ...form, scopeType: e.target.value as Form['scopeType'], scopeId: e.target.value === 'site' ? locs.data?.[0]?.id ?? '' : 'keeper' })}
                >
                  <option value="site">سایت (محل عملیات)</option>
                  <option value="role">نقش کاربر</option>
                </select>
              </label>
              <label className="block text-xs font-semibold text-muted-foreground">
                {form.scopeType === 'site' ? 'محل' : 'نقش'}
                {form.scopeType === 'site' ? (
                  <select aria-label="محل" className={sel} value={form.scopeId} onChange={e => setForm({ ...form, scopeId: e.target.value })}>
                    {(locs.data ?? []).map(l => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select aria-label="نقش" className={sel} value={form.scopeId} onChange={e => setForm({ ...form, scopeId: e.target.value })}>
                    {ROLES.map(r => (
                      <option key={r} value={r}>
                        {ROLE_NAMES[r]}
                      </option>
                    ))}
                    {(customRoles.data ?? []).filter(r => !r.system).map(r => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                )}
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs font-semibold text-muted-foreground">
                عرض جغرافیایی (lat)
                <Input inputMode="decimal" value={String(form.lat)} onChange={e => setForm({ ...form, lat: Number(e.target.value) })} className="mt-1 h-12 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30" dir="ltr" />
              </label>
              <label className="block text-xs font-semibold text-muted-foreground">
                طول جغرافیایی (lng)
                <Input inputMode="decimal" value={String(form.lng)} onChange={e => setForm({ ...form, lng: Number(e.target.value) })} className="mt-1 h-12 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30" dir="ltr" />
              </label>
            </div>
            <label className="block text-xs font-semibold text-muted-foreground">
              شعاع (متر)
              <Input inputMode="numeric" value={String(form.radiusM)} onChange={e => setForm({ ...form, radiusM: Number(e.target.value) })} className="mt-1 h-12 rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30" />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="outline" onClick={useMyPosition} className="h-11 rounded-xl">
                <Crosshair className="h-4 w-4" /> استفاده از موقعیت من
              </Button>
              <label className="flex items-center gap-2 text-sm font-semibold">
                فعال <Switch checked={form.active} onCheckedChange={v => setForm({ ...form, active: v })} aria-label="فعال" />
              </label>
            </div>
            <div className="flex gap-2">
              <Button className="h-[52px] flex-1 rounded-2xl" disabled={!valid || save.isPending} onClick={() => save.mutate(form)}>
                ذخیرهٔ محدوده
              </Button>
              {form.id && (
                <Button variant="outline" className="h-[52px] rounded-2xl px-4" disabled={del.isPending} onClick={() => del.mutate(form.id!)} aria-label="حذف محدوده">
                  <Trash2 className="h-5 w-5 text-destructive" />
                </Button>
              )}
            </div>
          </div>
        </Section>
      )}

      <Section title={`محدوده‌ها (${fa(fences.data?.length ?? 0)})`}>
        {fences.isError ? (
          <ErrorState onRetry={() => fences.refetch()} />
        ) : !fences.data ? (
          <ListSkeleton />
        ) : fences.data.length ? (
          <div className="space-y-2">
            {fences.data.map(f => (
              <Card key={f.id}>
                <div className="flex items-center gap-2">
                  <MapPinned className="h-5 w-5 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <b className="block truncate text-sm">{f.name || 'بدون نام'}</b>
                    <span className="text-xs text-muted-foreground">
                      {f.scopeType === 'role' ? 'نقش' : 'سایت'}: {f.scopeLabel} · شعاع {fa(Math.round(f.radiusM))} متر
                    </span>
                  </div>
                  {!f.active && <Tag tone="muted">غیرفعال</Tag>}
                  <button aria-label="ویرایش" onClick={() => setForm({ id: f.id, name: f.name, scopeType: f.scopeType, scopeId: f.scopeId, lat: f.lat, lng: f.lng, radiusM: f.radiusM, active: f.active })} className="grid h-10 w-10 place-items-center rounded-xl border">
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button aria-label="حذف" onClick={() => del.mutate(f.id)} className="grid h-10 w-10 place-items-center rounded-xl border text-destructive">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <Empty>هنوز محدوده‌ای تعریف نشده است. با «محدودهٔ جدید» روی نقشه نقطه و شعاع بگذارید.</Empty>
        )}
      </Section>
      <div className="h-6" />
    </div>
  );
}

/** Leaflet map with a movable point + radius circle (click the map to place it). */
function FenceMap({ tileUrl, form, onPick }: { tileUrl: string; form: Form | null; onPick: (lat: number, lng: number) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<{ L: typeof import('leaflet'); map: import('leaflet').Map; dot: import('leaflet').CircleMarker; ring: import('leaflet').Circle } | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  useEffect(() => {
    if (!el.current) return;
    let dead = false;
    let map: import('leaflet').Map | undefined;
    createMap(el.current, { center: form ? [form.lat, form.lng] : TEHRAN, zoom: form ? 13 : 5, tileUrl }).then(res => {
      if (dead) {
        res.map.remove();
        return;
      }
      const { L, map: m } = res;
      map = m;
      const dot = L.circleMarker([form?.lat ?? TEHRAN[0], form?.lng ?? TEHRAN[1]], { radius: 7, color: '#fff', weight: 2, fillColor: '#e11d48', fillOpacity: 1 }).addTo(m);
      const ring = L.circle([form?.lat ?? TEHRAN[0], form?.lng ?? TEHRAN[1]], { radius: form?.radiusM ?? 200, color: '#e11d48', weight: 2, fillColor: '#e11d48', fillOpacity: 0.12 }).addTo(m);
      api.current = { L, map: m, dot, ring };
      m.on('click', (e: { latlng: { lat: number; lng: number } }) => pickRef.current(e.latlng.lat, e.latlng.lng));
    });
    return () => {
      dead = true;
      api.current = null;
      map?.remove();
    };
    // tileUrl is stable per deployment
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tileUrl]);

  useEffect(() => {
    const a = api.current;
    if (!a || !form) return;
    a.dot.setLatLng([form.lat, form.lng]);
    a.ring.setLatLng([form.lat, form.lng]);
    a.ring.setRadius(form.radiusM);
  }, [form?.lat, form?.lng, form?.radiusM, form]);

  return (
    <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
      <div ref={el} className="h-[300px] w-full bg-[#e8eef3] dark:bg-[#1b2430]" aria-label="نقشهٔ محدوده‌ها" />
      <p className="px-3 py-2 text-xs text-muted-foreground">روی نقشه کلیک کنید تا نقطهٔ مرکز و دایرهٔ شعاع جابه‌جا شود؛ مختصات و شعاع را می‌توانید دقیق ویرایش کنید.</p>
    </div>
  );
}
