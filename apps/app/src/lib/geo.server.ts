/**
 * Server-side geofence enforcement for operations (Phase A).
 * The browser only reports a position; every decision — range, accuracy, exception — is made here.
 */
import { zite } from 'zitejs/db';
import { ZiteError } from 'zitejs/start';
import { effectiveFences, measure, validPosition, type Fence, type GeoInput, type GeoResult } from './geo';
import type { AppSettings } from './constants';
import { fa } from './jalali';

const round = (n: number) => Math.round(n);

/** Reads every active geofence (small table; admins define a handful). */
export async function loadFences(): Promise<Fence[]> {
  const { records } = await zite.geofences.findAll({ filters: { active: true }, limit: 500 });
  return records.map(f => ({
    id: f.id,
    scopeType: f.scopeType ?? '',
    scopeId: f.scopeId ?? '',
    lat: f.lat ?? 0,
    lng: f.lng ?? 0,
    radiusM: f.radiusM ?? 0,
    active: f.active !== false,
  }));
}

/** Stores an accepted position next to the operation. */
function store(pos: { lat: number; lng: number; accuracy: number | null }, distanceM: number | null, inside: boolean, exceptionReason: string | null): GeoResult {
  return {
    lat: pos.lat,
    lng: pos.lng,
    accuracy: pos.accuracy,
    distanceFromCenter: distanceM === null ? null : round(distanceM),
    insideFlag: inside,
    exceptionReason,
  };
}

const exceptionOnly = (reason: string): GeoResult => ({
  lat: null,
  lng: null,
  accuracy: null,
  distanceFromCenter: null,
  insideFlag: null,
  exceptionReason: reason,
});

/**
 * Validates (and captures) the location of one operation.
 *
 * Returns `null` when nothing applies (both switches off, or the operation type is not in `geoOps`).
 * Throws a ZiteError with a clear Persian message when enforcement rejects the operation.
 * An exception is only accepted when `geoAllowException` is on and a reason is given; it is
 * stored on the record (insideFlag = false) and lands in the audit log through `logEvent`.
 */
export async function enforceOperationGeo(opts: {
  settings: AppSettings;
  role: string;
  /** Custom role id: its own fences come first, and `geoRequired` false turns enforcement into record-only. */
  customRoleId?: string;
  geoRequired?: boolean;
  op: string;
  locationId: string;
  input?: GeoInput | null;
  now?: number;
}): Promise<GeoResult | null> {
  const { settings, role, op, locationId } = opts;
  const now = opts.now ?? Date.now();
  if (!(settings.geoOps as string[]).includes(op)) return null;
  if (!settings.geoRecord && !settings.geoEnforce) return null;

  const pos = validPosition(opts.input, now);
  const exceptionReason = opts.input?.exceptionReason?.trim() || null;
  const exempt = (settings.geoEnforce && settings.geoAdminExempt && role === 'admin') || opts.geoRequired === false;
  const wantException = Boolean(settings.geoAllowException && exceptionReason);

  // fences are only needed when we actually have a position to test
  const allFences: Fence[] = pos ? await loadFences() : [];
  const withFences = () => {
    const { fences, source } = effectiveFences(opts.customRoleId ? [opts.customRoleId, role] : role, locationId, allFences);
    const m = pos ? measure(pos, fences) : { inside: false, distanceM: null as number | null, fence: null as Fence | null };
    return { source, m };
  };

  // --- enforcement path -----------------------------------------------------
  if (settings.geoEnforce && !exempt) {
    if (!pos) {
      if (wantException) return exceptionOnly(exceptionReason!);
      throw new ZiteError(
        'FORBIDDEN',
        'موقعیت مکانی در دسترس نیست و ثبت این عملیات داخل محدوده الزامی است؛ اجازهٔ موقعیت را به مرورگر بدهید و دوباره تلاش کنید.',
      );
    }
    if (pos.accuracy === null || pos.accuracy > settings.geoAccuracyM) {
      if (wantException) return { ...store(pos, null, false, exceptionReason), insideFlag: false };
      const got = pos.accuracy === null ? 'نامشخص' : `${fa(round(pos.accuracy))} متر`;
      throw new ZiteError(
        'FORBIDDEN',
        `دقت موقعیت ${got} است و حداکثر ${fa(round(settings.geoAccuracyM))} متر مجاز است؛ در فضای باز دوباره تلاش کنید.`,
      );
    }
    const { source, m } = withFences();
    if (source === 'none' || m.inside) return store(pos, m.distanceM, source === 'none' ? true : m.inside, null);
    if (wantException) return { ...store(pos, m.distanceM, false, exceptionReason) };
    throw new ZiteError(
      'FORBIDDEN',
      `خارج از محدوده مجاز هستید: ${fa(round(m.distanceM ?? 0))} متر با مرکز محدوده فاصله دارید (شعاع ${fa(round(m.fence?.radiusM ?? 0))} متر). ثبت عملیات رد شد؛ مشاهده آزاد می‌ماند.`,
    );
  }

  // --- record-only (switch off, or exempt admin): store what we have, never reject ------
  if (!pos) return wantException ? exceptionOnly(exceptionReason!) : null;
  const { m } = withFences();
  return store(pos, m.distanceM, m.distanceM === null ? true : m.inside, null);
}
