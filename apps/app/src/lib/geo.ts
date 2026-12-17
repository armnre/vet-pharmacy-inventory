/**
 * Geofence maths and rules — pure functions, no I/O (unit-tested in tests/unit/geo.test.ts).
 * Server-side validation only: the browser never decides whether an operation is allowed.
 */

export const EARTH_R = 6371008.8; // IUGG mean radius, metres

export type LatLng = { lat: number; lng: number };

/** Great-circle distance in metres (haversine). */
export function haversineM(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export type Fence = {
  id: string;
  scopeType: string; // 'site' | 'role'
  scopeId: string; // location id for site, role name for role
  lat: number;
  lng: number;
  radiusM: number;
  active?: boolean;
};

export type FenceSource = 'role' | 'site' | 'none';

/**
 * Which fences apply to one operation:
 * a fence for the user's role wins; otherwise the site (operation location) fences;
 * with none of them the operation is unrestricted.
 */
export function effectiveFences(role: string | string[], locationId: string, all: Fence[]): { fences: Fence[]; source: FenceSource } {
  const active = all.filter(f => f.active !== false && Number.isFinite(f.lat) && Number.isFinite(f.lng) && f.radiusM > 0);
  const roleFences = active.filter(f => f.scopeType === 'role' && (Array.isArray(role) ? role : [role]).includes(f.scopeId));
  if (roleFences.length) return { fences: roleFences, source: 'role' };
  const siteFences = active.filter(f => f.scopeType === 'site' && f.scopeId === locationId);
  if (siteFences.length) return { fences: siteFences, source: 'site' };
  return { fences: [], source: 'none' };
}

/** Position against a set of fences: inside when within ANY of them (boundary counts as inside). */
export function measure(pos: LatLng, fences: Fence[]): { inside: boolean; distanceM: number | null; fence: Fence | null } {
  if (!fences.length) return { inside: true, distanceM: null, fence: null };
  let best: { d: number; f: Fence } | null = null;
  let inside = false;
  for (const f of fences) {
    const d = haversineM(pos, { lat: f.lat, lng: f.lng });
    if (!best || d < best.d) best = { d, f };
    if (d <= f.radiusM) inside = true;
  }
  return { inside, distanceM: best ? best.d : null, fence: best ? best.f : null };
}

/** A position coming from the browser (or a future offline queue). */
export type GeoInput = {
  lat?: number | null;
  lng?: number | null;
  accuracy?: number | null;
  /** When the position was taken — must be the moment of the operation, not an old fix. */
  at?: string | null;
  exceptionReason?: string | null;
};

/** What gets stored next to the operation record. */
export type GeoResult = {
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  distanceFromCenter: number | null;
  insideFlag: boolean | null;
  exceptionReason: string | null;
};

export const latOk = (lat: unknown): lat is number => typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90;
export const lngOk = (lng: unknown): lng is number => typeof lng === 'number' && Number.isFinite(lng) && lng >= -180 && lng <= 180;

/** A fix older than this is not accepted as "the moment of the operation" (offline queue arrives later). */
export const GEO_STALE_MS = 10 * 60_000;

/** Parses an input position; returns null when it is missing, out of range or stale. */
export function validPosition(input: GeoInput | undefined | null, now = Date.now()): LatLng & { accuracy: number | null } | null {
  if (!input || !latOk(input.lat) || !lngOk(input.lng)) return null;
  if (input.at) {
    const t = Date.parse(input.at);
    if (!Number.isFinite(t) || Math.abs(now - t) > GEO_STALE_MS) return null;
  }
  const acc = typeof input.accuracy === 'number' && Number.isFinite(input.accuracy) && input.accuracy >= 0 ? input.accuracy : null;
  return { lat: input.lat, lng: input.lng, accuracy: acc };
}
