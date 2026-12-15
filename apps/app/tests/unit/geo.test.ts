/**
 * Geofence maths — pure functions, no database needed.
 * Covers: haversine distances, the exact radius boundary, role-over-site precedence,
 * admin-independent resolution and position validation (range / staleness / accuracy).
 */
import { describe, expect, it } from 'vitest';
import { EARTH_R, effectiveFences, haversineM, measure, validPosition, type Fence } from '../../src/lib/geo';

const TEHRAN = { lat: 35.6892, lng: 51.389 };
const ISFAHAN = { lat: 32.6546, lng: 51.668 };

describe('haversine', () => {
  it('is zero for the same point', () => {
    expect(haversineM(TEHRAN, TEHRAN)).toBe(0);
  });
  it('Tehran → Isfahan is about 330 km', () => {
    const d = haversineM(TEHRAN, ISFAHAN);
    expect(d).toBeGreaterThan(320_000);
    expect(d).toBeLessThan(340_000);
  });
  it('one degree of latitude is ≈ 111.2 km', () => {
    const d = haversineM({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
    expect(d).toBeGreaterThan(111_000);
    expect(d).toBeLessThan(111_400);
    expect(d).toBeCloseTo((EARTH_R * Math.PI) / 180, 3);
  });
});

describe('radius boundary', () => {
  const origin = { lat: 35, lng: 51 };
  const point = { lat: 35.001, lng: 51 }; // ~111 m north of the origin
  const d = haversineM(origin, point);
  const fence = (radiusM: number): Fence => ({ id: 'f1', scopeType: 'site', scopeId: 'L1', ...origin, radiusM });

  it('a point exactly on the circle counts as inside', () => {
    const m = measure(point, [fence(d)]);
    expect(m.inside).toBe(true);
    expect(m.distanceM).toBeCloseTo(d, 6);
  });
  it('a centimetre beyond the radius is outside', () => {
    expect(measure(point, [fence(d - 0.01)]).inside).toBe(false);
  });
  it('no fences → unrestricted', () => {
    expect(measure(point, [])).toEqual({ inside: true, distanceM: null, fence: null });
  });
  it('inside any one of several fences is enough', () => {
    const containing = fence(d + 1);
    const far: Fence = { id: 'f2', scopeType: 'role', scopeId: 'keeper', lat: 0, lng: 0, radiusM: 10 };
    expect(measure(point, [far]).inside).toBe(false);
    expect(measure(point, [far, containing]).inside).toBe(true);
    expect(measure(point, [containing, far]).inside).toBe(true);
  });
});

describe('effective fences: role beats site, none means allowed', () => {
  const site: Fence = { id: 's', scopeType: 'site', scopeId: 'L1', lat: 1, lng: 1, radiusM: 50 };
  const role: Fence = { id: 'r', scopeType: 'role', scopeId: 'keeper', lat: 2, lng: 2, radiusM: 80 };

  it('a fence for the role wins over the site fence', () => {
    const r = effectiveFences('keeper', 'L1', [site, role]);
    expect(r.source).toBe('role');
    expect(r.fences.map(f => f.id)).toEqual(['r']);
  });
  it('falls back to the site fence when the role has none', () => {
    const r = effectiveFences('branch', 'L1', [site, role]);
    expect(r.source).toBe('site');
    expect(r.fences.map(f => f.id)).toEqual(['s']);
  });
  it('neither → unrestricted (allowed)', () => {
    const r = effectiveFences('branch', 'L2', [site, role]);
    expect(r.source).toBe('none');
    expect(r.fences).toHaveLength(0);
    expect(measure(TEHRAN, r.fences).inside).toBe(true);
  });
  it('inactive fences are ignored', () => {
    expect(effectiveFences('keeper', 'L1', [{ ...site, active: false }]).source).toBe('none');
  });
  it('a zero-radius or non-numeric fence never applies', () => {
    expect(effectiveFences('keeper', 'L1', [{ ...site, radiusM: 0 }]).source).toBe('none');
  });
});

describe('position validation (accuracy, range, freshness)', () => {
  const now = Date.now();
  it('accepts a fresh in-range position and keeps its accuracy', () => {
    const p = validPosition({ lat: 35, lng: 51, accuracy: 12, at: new Date(now).toISOString() }, now);
    expect(p).toMatchObject({ lat: 35, lng: 51, accuracy: 12 });
  });
  it('rejects a fix older than 10 minutes (offline queue must not replay stale fixes)', () => {
    expect(validPosition({ lat: 35, lng: 51, at: new Date(now - 11 * 60_000).toISOString() }, now)).toBeNull();
    expect(validPosition({ lat: 35, lng: 51, at: new Date(now + 11 * 60_000).toISOString() }, now)).toBeNull();
  });
  it('rejects out-of-range coordinates', () => {
    expect(validPosition({ lat: 91, lng: 0 }, now)).toBeNull();
    expect(validPosition({ lat: 0, lng: 181 }, now)).toBeNull();
    expect(validPosition({ lat: Number.NaN, lng: 0 }, now)).toBeNull();
  });
  it('keeps accuracy null when the browser did not report one', () => {
    expect(validPosition({ lat: 35, lng: 51 }, now)?.accuracy).toBeNull();
  });
  it('rejects a missing position', () => {
    expect(validPosition(undefined, now)).toBeNull();
    expect(validPosition({}, now)).toBeNull();
  });
});
