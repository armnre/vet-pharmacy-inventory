/**
 * Leaflet helpers — the library is loaded from npm (no CDN), tiles come from TILE_URL.
 * If the tile address is empty or unreachable the map still works on its plain background.
 */
import type { Map as LeafletMap } from 'leaflet';

export type CreateMapOpts = { center: [number, number]; zoom: number; tileUrl?: string };

export async function createMap(el: HTMLElement, opts: CreateMapOpts): Promise<{ L: typeof import('leaflet'); map: LeafletMap }> {
  const L = await import('leaflet');
  await import('leaflet/dist/leaflet.css');
  const map = L.map(el, { zoomControl: true, attributionControl: true, scrollWheelZoom: true }).setView(opts.center, opts.zoom);
  if (opts.tileUrl) {
    L.tileLayer(opts.tileUrl, { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  }
  return { L, map };
}

/** A position with an intensity — what the heat layer consumes. */
export type HeatPoint = [number, number, number];

export async function makeHeatLayer(points: HeatPoint[]): Promise<import('leaflet').Layer> {
  // leaflet.heat ships its own types aimed at Leaflet 2 beta; treat it as a plain Layer here.
  const mod = (await import('leaflet.heat')) as unknown as {
    HeatLayer: new (latlngs: HeatPoint[], options?: Record<string, unknown>) => import('leaflet').Layer;
  };
  return new mod.HeatLayer(points, { radius: 26, blur: 22, maxZoom: 14, minOpacity: 0.35, max: Math.max(1, ...points.map(p => p[2])) });
}

/** Fits the view to whatever we have, without throwing on an empty list. */
export function fitAll(map: LeafletMap, L: typeof import('leaflet'), pts: { lat: number; lng: number }[]) {
  if (!pts.length) return;
  const b = L.latLngBounds(pts.map(p => [p.lat, p.lng] as [number, number]));
  map.fitBounds(b, { padding: [30, 30], maxZoom: 15 });
}
