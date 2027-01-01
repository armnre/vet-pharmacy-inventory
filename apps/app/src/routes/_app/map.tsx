import { ErrorState } from '../../components/ds';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Flame, Layers, Map as MapIcon } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Switch } from '@project/components/ui/switch';
import { getMapData, getMapMeta } from '../../lib/map.functions';
import { getCatalog } from '../../lib/ops.functions';
import { createMap, makeHeatLayer, type HeatPoint } from '../../lib/mapLeaflet';
import { OP_COLORS, OP_NAMES } from '../../lib/constants';
import { dateToJalali, fa, jalaliToIso, jalaliToday, dateTimeFa } from '../../lib/jalali';
import { exportXlsxMulti } from '../../lib/excel';
import { useSession } from '../../lib/session';
import { JalaliPicker } from '../../components/JalaliPicker';
import { Card, Empty, Section, Tag } from '../../components/ui-bits';
import { PageHeader } from '../../components/BackHeader';
import { ListSkeleton, RoleGate } from '../../components/RoleGate';
import type { Map as LeafletMap, LayerGroup, Circle, Layer } from 'leaflet';

export const Route = createFileRoute('/_app/map')({
  component: () => (
    <RoleGate roles={['admin', 'viewer']}>
      <OpsMapPage />
    </RoleGate>
  ),
});

const START_TYPES = ['use', 'send', 'receive', 'in', 'move', 'dispose', 'recall', 'count', 'box', 'request', 'missing', 'admin', 'attendance'];
const dayStart = (t: [number, number, number]) => {
  const iso = jalaliToIso(t[0], t[1], t[2]);
  return iso ? new Date(`${iso}T00:00:00+03:30`).toISOString() : undefined;
};
const dayEnd = (t: [number, number, number]) => {
  const iso = jalaliToIso(t[0], t[1], t[2]);
  return iso ? new Date(`${iso}T23:59:59.999+03:30`).toISOString() : undefined;
};

function OpsMapPage() {
  const { q, me } = useSession();
  const meta = useQuery({ queryKey: ['map-meta'], queryFn: () => getMapMeta({ data: { token: q.token } }) });
  const catalog = useQuery({ queryKey: ['items', 'catalog'], queryFn: () => getCatalog({ data: { token: q.token } }) });

  const [range, setRange] = useState<{ from: [number, number, number]; to: [number, number, number] }>(() => ({
    from: dateToJalali(Date.now() - 30 * 864e5),
    to: dateToJalali(new Date()),
  }));
  const [types, setTypes] = useState<string[]>([]);
  const [locationId, setLocationId] = useState('');
  const [itemId, setItemId] = useState('');
  const [heat, setHeat] = useState(false);

  const from = dayStart(range.from);
  const to = dayEnd(range.to);
  const data = useQuery({
    queryKey: ['map', from, to, types.join(','), locationId, itemId],
    queryFn: () => getMapData({ data: { token: q.token, from, to, types: types.length ? types : undefined, locationId: locationId || undefined, itemId: itemId || undefined } }),
  });

  const quick = (days: number) => setRange({ from: dateToJalali(Date.now() - days * 864e5), to: dateToJalali(new Date()) });
  const toggleType = (t: string) => setTypes(v => (v.includes(t) ? v.filter(x => x !== t) : [...v, t]));

  const years = useMemo(() => {
    const y = jalaliToday()[0];
    return Array.from({ length: 11 }, (_, i) => y - 7 + i);
  }, []);

  const locLabel = (id?: string) => me.allowed.find(l => l.id === id)?.name ?? '—';
  const points = useMemo(() => data.data?.points ?? [], [data.data]);
  const outside = useMemo(() => data.data?.outside ?? [], [data.data]);

  const exportIt = () => {
    const pointRows = points.map(p => [OP_NAMES[p.type] ?? p.type, p.n, p.lat.toFixed(4), p.lng.toFixed(4), locLabel(p.locationId)]);
    const outRows = outside.map(o => [
      dateTimeFa(o.createdAt),
      OP_NAMES[o.type] ?? o.type,
      o.summary,
      locLabel(o.locationId),
      o.staffName,
      o.distanceFromCenter ?? '',
      o.accuracy ?? '',
      o.exceptionReason ?? '',
      o.insideFlag === false ? 'خارج از محدوده' : 'استثنا',
    ]);
    void exportXlsxMulti(`نقشه-عملیات-${new Date().toISOString().slice(0, 10)}`, [
      { name: 'مکان‌های تجمیع‌شده', columns: ['نوع عملیات', 'تعداد', 'عرض', 'طول', 'محل'], rows: pointRows },
      { name: 'خارج از محدوده', columns: ['زمان', 'نوع', 'شرح', 'محل', 'کاربر', 'فاصله (متر)', 'دقت (متر)', 'علت استثنا', 'وضعیت'], rows: outRows },
    ]);
  };

  const legend = useMemo(() => {
    const m = new Map<string, number>();
    points.forEach(p => m.set(p.type, (m.get(p.type) ?? 0) + p.n));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [points]);

  return (
    <div>
      <PageHeader icon={MapIcon} title="نقشهٔ عملیات" subtitle="مکان لحظهٔ ثبت عملیات · تجمیع‌شده روی سرور" />

      {/* ---------------- filters ---------------- */}
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">بازهٔ زمانی (شمسی)</span>
          <div className="flex gap-1.5">
            {[['امروز', 0], ['۷ روز', 7], ['۳۰ روز', 30]].map(([label, d]) => (
              <button key={String(label)} onClick={() => quick(Number(d))} className="rounded-full border px-3 py-1 text-xs font-semibold text-muted-foreground transition active:scale-95">
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <span className="mb-1 block text-xs font-semibold text-muted-foreground">از تاریخ</span>
            <JalaliPicker value={range.from} onChange={v => setRange(r => ({ ...r, from: v }))} years={years} />
          </div>
          <div>
            <span className="mb-1 block text-xs font-semibold text-muted-foreground">تا تاریخ</span>
            <JalaliPicker value={range.to} onChange={v => setRange(r => ({ ...r, to: v }))} years={years} />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {START_TYPES.map(t => (
            <button
              key={t}
              aria-pressed={types.includes(t)}
              onClick={() => toggleType(t)}
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${types.includes(t) ? 'border-primary bg-secondary text-primary' : 'bg-muted text-muted-foreground'}`}
            >
              <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: OP_COLORS[t] ?? '#64748b' }} />
              {OP_NAMES[t] ?? t}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs font-semibold text-muted-foreground">
            محل
            <select
              aria-label="محل"
              value={locationId}
              onChange={e => setLocationId(e.target.value)}
              className="h-[52px] w-full rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 border-input bg-card px-3 text-base"
            >
              <option value="">همه</option>
              {me.allowed.map(l => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-semibold text-muted-foreground">
            دارو
            <select
              aria-label="دارو"
              value={itemId}
              onChange={e => setItemId(e.target.value)}
              className="h-[52px] w-full rounded-2xl border border-input shadow-sm focus-visible:ring-2 focus-visible:ring-primary/30 border-input bg-card px-3 text-base"
            >
              <option value="">همه</option>
              {(catalog.data ?? []).map(i => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <Flame className="h-4 w-4 text-orange-500" /> لایهٔ هیت‌مپ
            <Switch checked={heat} onCheckedChange={setHeat} aria-label="لایهٔ هیت‌مپ" />
          </label>
          <Button variant="outline" onClick={exportIt} disabled={!points.length && !outside.length} className="h-11 rounded-xl">
            <Download className="h-4 w-4" /> خروجی اکسل
          </Button>
        </div>
      </Card>

      {/* ---------------- map ---------------- */}
      <div className="mt-3 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
        <OpsMap tileUrl={meta.data?.tileUrl ?? ''} points={points} fences={data.data?.fences ?? []} heat={heat} locLabel={locLabel} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1 font-semibold text-foreground">
            <Layers className="h-3.5 w-3.5" /> {fa(data.data?.total ?? 0)} عملیات
          </span>
          {legend.map(([t, n]) => (
            <span key={t} className="flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: OP_COLORS[t] ?? '#64748b' }} />
              {OP_NAMES[t] ?? t} {fa(n)}
            </span>
          ))}
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-2.5 rounded-full border-2 border-dashed border-primary" />
            محدوده‌ها
          </span>
        </div>
      </div>

      {/* ---------------- out-of-geofence list ---------------- */}
      <Section title={`رویدادهای خارج از محدوده (${fa(outside.length)})`}>
        {data.isError ? (
          <ErrorState onRetry={() => data.refetch()} />
        ) : !data.data ? (
          <ListSkeleton />
        ) : outside.length ? (
          <div className="space-y-2">
            {outside.map(o => (
              <Card key={o.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: OP_COLORS[o.type] ?? '#64748b' }} />
                  <b className="min-w-0 flex-1 text-sm">{o.summary}</b>
                  <Tag tone={o.exceptionReason ? 'warn' : 'bad'}>{o.exceptionReason ? 'استثنا' : 'خارج از محدوده'}</Tag>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {dateTimeFa(o.createdAt)} · {OP_NAMES[o.type] ?? o.type} · {locLabel(o.locationId)} · {o.staffName}
                  {o.distanceFromCenter !== null && ` · ${fa(o.distanceFromCenter)} متر از مرکز`}
                  {o.accuracy !== null && ` · دقت ${fa(o.accuracy)} متر`}
                </div>
                {o.exceptionReason && <div className="mt-1 text-xs text-warning">علت: {o.exceptionReason}</div>}
              </Card>
            ))}
          </div>
        ) : (
          <Empty>در این بازه رویدادی خارج از محدوده ثبت نشده است.</Empty>
        )}
      </Section>
      <div className="h-6" />
    </div>
  );
}

type Pt = { lat: number; lng: number; type: string; locationId: string; n: number };
type Fence = { lat: number; lng: number; radiusM: number; scopeType: string; label: string };

/** The Leaflet canvas: one coloured circle per aggregated cell (size by count), optional heat layer, fence rings. */
function OpsMap({ tileUrl, points, fences, heat, locLabel }: { tileUrl: string; points: Pt[]; fences: Fence[]; heat: boolean; locLabel: (id?: string) => string }) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<{ L: typeof import('leaflet'); map: LeafletMap; group: LayerGroup; rings: Circle[]; heatLayer: Layer | null } | null>(null);
  const [ready, setReady] = useState(false);
  const dataRef = useRef({ points, fences, heat, locLabel });
  dataRef.current = { points, fences, heat, locLabel };

  useEffect(() => {
    if (!el.current) return;
    let dead = false;
    let map: LeafletMap | undefined;
    createMap(el.current, { center: [35.69, 51.39], zoom: 5, tileUrl }).then(res => {
      if (dead) {
        res.map.remove();
        return;
      }
      map = res.map;
      api.current = { L: res.L, map: res.map, group: res.L.layerGroup().addTo(res.map), rings: [], heatLayer: null };
      setTimeout(() => res.map.invalidateSize(), 150);
      setReady(true);
    });
    return () => {
      dead = true;
      api.current = null;
      map?.remove();
    };
  }, [tileUrl]);

  useEffect(() => {
    const a = api.current;
    if (!ready || !a) return;
    const { L, map, group } = a;
    group.clearLayers();
    a.rings.forEach(r => r.remove());
    a.rings = [];
    if (a.heatLayer) {
      a.heatLayer.remove();
      a.heatLayer = null;
    }
    const { points: pts, fences: fs, heat: wantHeat, locLabel: label } = dataRef.current;

    for (const f of fs) {
      a.rings.push(
        L.circle([f.lat, f.lng], { radius: f.radiusM, color: '#7c3aed', weight: 2, dashArray: '6 6', fillColor: '#7c3aed', fillOpacity: 0.06 }).addTo(map),
      );
    }
    for (const p of pts) {
      const color = OP_COLORS[p.type] ?? '#64748b';
      const m = L.circleMarker([p.lat, p.lng], {
        radius: 5 + Math.sqrt(p.n) * 3,
        color: '#ffffff',
        weight: 1.5,
        fillColor: color,
        fillOpacity: 0.8,
      }).addTo(group);
      m.bindTooltip(`${OP_NAMES[p.type] ?? p.type} · ${p.n} بار · ${label(p.locationId)}`, { direction: 'top' });
    }
    if (wantHeat && pts.length) {
      const heatPts: HeatPoint[] = pts.map(p => [p.lat, p.lng, p.n]);
      makeHeatLayer(heatPts).then(layer => {
        if (api.current?.heatLayer === null && dataRef.current.heat) {
          layer.addTo(map);
          api.current.heatLayer = layer;
        }
      });
    }
    if (pts.length) {
      const b = L.latLngBounds(pts.map(p => [p.lat, p.lng] as [number, number]));
      map.fitBounds(b, { padding: [30, 30], maxZoom: 14 });
    }
  }, [ready, points, fences, heat]);

  return <div ref={el} className="h-[340px] w-full bg-[#e8eef3] dark:bg-[#1b2430]" aria-label="نقشهٔ عملیات" />;
}
