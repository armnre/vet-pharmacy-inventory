/**
 * Section H — attendance rules shared by the browser and the server. Pure functions, no I/O
 * (unit-tested in tests/unit/attendance.test.ts). The server is authoritative for every decision:
 * the browser only reports a position; range, accuracy, duplicates and flags are computed here on the server.
 */
import { fa, jalaliToIso } from './jalali';
import { effectiveFences, haversineM, latOk, lngOk, measure, type Fence, type FenceSource } from './geo';

export const ATT_PREFIX = 'AT-';
/** Rotating QR: a new HMAC token every 30 s; the server accepts the current slot and one on each side. */
export const ATT_ROTATE_SEC = 30;
/** A scan whose client timestamp is older than this is treated as synced later (offline queue). */
export const ATT_LATE_SYNC_MS = 90_000;
/** Between two consecutive events of one person, faster than this means teleporting (flag). */
export const ATT_MAX_SPEED_KMH = 160;
/** «اشتباه شد؟ برگردان» window for the user's own last event. */
export const ATT_UNDO_MS = 120_000;
export const TEHRAN_TZ = 'Asia/Tehran';

export const ATT_STATUS_NAMES: Record<string, string> = {
  ok: 'ثبت شد',
  outside: 'خارج از محدوده',
  low_accuracy: 'دقت پایین موقعیت',
  no_gps: 'بدون موقعیت مکانی',
  duplicate: 'تکراری',
  flagged: 'نیازمند بررسی',
  manual: 'دستی',
  late_sync: 'همگام‌سازی آفلاین',
};

export const ATT_FLAG_NAMES: Record<string, string> = {
  outside: 'خارج از محدوده',
  low_accuracy: 'دقت پایین موقعیت',
  no_gps: 'بدون موقعیت مکانی',
  late_sync: 'همگام‌سازی آفلاین',
  new_device: 'دستگاه جدید',
  shared_device: 'دستگاه مشترک',
  impossible_travel: 'پرش مکانی ناممکن',
  suspicious_accuracy: 'دقت مشکوک',
  repeated_accuracy: 'دقت تکراری',
  manual: 'اصلاح دستی',
  undo: 'برگردانده‌شده',
  auto_close: 'بستن خودکار',
  rejected: 'ردشده',
};

/** QR purpose: a general QR works for both punches, or a QR can be enter-only / exit-only. */
export const ATT_DIRECTION_NAMES: Record<string, string> = {
  both: 'ورود و خروج',
  in: 'فقط ورود',
  out: 'فقط خروج',
};

export const ATT_PROOF_NAMES: Record<string, string> = {
  photo: 'عکس',
  video: 'فیلم',
};

export const ATT_SESSION_STATUS: Record<string, string> = {
  open: 'باز (حاضر)',
  closed: 'بسته',
  auto_closed: 'بستهٔ خودکار',
  manual: 'اصلاح دستی',
};

/** Flags that mean the event was accepted but needs a human look in «موارد مشکوک». */
export const REVIEW_FLAGS = ['new_device', 'shared_device', 'impossible_travel', 'suspicious_accuracy', 'repeated_accuracy', 'outside', 'low_accuracy', 'no_gps', 'auto_close'];

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** A random, unguessable public point code: `AT-` + 16 characters (no 0/O/1/I/L lookalikes). */
export function randomAttendanceCode(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = ATT_PREFIX;
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

export type ParsedAttendancePayload = { code: string; token?: string };

/**
 * Accepts what the poster QR contains: `AT-<code>`, `AT-<code>.<token>` (rotating, typed),
 * `/a/<code>`, `/a/<code>?t=<token>` or the full `https://host/a/<code>?t=<token>` link.
 */
export function parseAttendancePayload(raw: string | null | undefined): ParsedAttendancePayload | null {
  let s = String(raw ?? '').trim();
  if (!s) return null;
  let token: string | undefined;
  try {
    s = decodeURIComponent(s);
  } catch {
    /* keep the raw text */
  }
  const linkMatch = s.match(/(?:^|\/\/[^/]+|\/)\/a\/([A-Za-z0-9-]+)(?:\?([^#]*))?/);
  let code = '';
  if (linkMatch && !s.startsWith(ATT_PREFIX)) {
    code = linkMatch[1];
    const qs = new URLSearchParams(linkMatch[2] ?? '');
    token = qs.get('t') ?? qs.get('token') ?? undefined;
  } else if (/^at-/i.test(s)) {
    const [c, t] = s.split(/[.:]/);
    code = c;
    token = t;
  } else {
    return null;
  }
  code = code.toUpperCase();
  if (!/^AT-[A-Z0-9]{4,32}$/.test(code)) return null;
  if (token && !/^[A-Za-z0-9]{4,32}$/.test(token)) token = undefined;
  return token ? { code, token } : { code };
}

export function isAttendancePayload(raw: string | null | undefined): boolean {
  return parseAttendancePayload(raw) !== null;
}

/** Printable link payload: `<PUBLIC_BASE_URL>/a/<code>` (plus `?t=` for a rotating point). */
export function attendanceLink(baseUrl: string, code: string, token?: string): string {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  return `${base}/a/${encodeURIComponent(code)}${token ? `?t=${encodeURIComponent(token)}` : ''}`;
}

/** Raw payload for the in-app scanner (fixed: `AT-…`, rotating: `AT-….token`). */
export function attendanceRawPayload(code: string, token?: string): string {
  return token ? `${code}.${token}` : code;
}

// ----------------------------------------------------------------------------------------------- rotating QR

export const rotatingSlot = (nowMs: number, stepSec = ATT_ROTATE_SEC) => Math.floor(nowMs / 1000 / stepSec);

/** The slot of `now` plus one on each side (clock skew / scan delay tolerance). */
export function rotatingSlots(nowMs: number, stepSec = ATT_ROTATE_SEC): [number, number, number] {
  const s = rotatingSlot(nowMs, stepSec);
  return [s - 1, s, s + 1];
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** 8 hex chars derived from the point secret and the time slot. */
export async function rotatingToken(secret: string, slot: number): Promise<string> {
  return (await hmacHex(secret, `att:${slot}`)).slice(0, 8);
}

/** Verifies a rotating token against the current slot and ±1. */
export async function verifyRotatingToken(secret: string, token: string | undefined, nowMs: number): Promise<boolean> {
  if (!token) return false;
  for (const slot of rotatingSlots(nowMs)) {
    if ((await rotatingToken(secret, slot)) === token) return true;
  }
  return false;
}

// ----------------------------------------------------------------------------------------------- position rules

export type AttPositionInput = { lat?: number | null; lng?: number | null; accuracy?: number | null };

export type AttPositionResult = {
  hasFix: boolean;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  distance: number | null;
  inside: boolean | null;
  source: FenceSource;
  radiusM: number | null;
  /** Primary record status: ok | outside | low_accuracy | no_gps. */
  status: 'ok' | 'outside' | 'low_accuracy' | 'no_gps';
  /** Every anomaly (a record-mode event keeps its flags). */
  flags: string[];
  /** True when enforcement rejects the scan (nothing is recorded on the session). */
  reject: boolean;
  /** Persian user-facing reason when rejected. */
  message?: string;
};

/**
 * Validates one attendance position against the site/role fences.
 * `exempt` (custom role with geoRequired=false) turns enforcement into record-only, like the operations geofence.
 */
export function evaluateAttendancePosition(opts: {
  enforce: boolean;
  maxAccuracyM: number;
  pos?: AttPositionInput | null;
  fences: Fence[];
  /** Role scope for role fences: `[customRoleId, role]` or the base role. */
  scope: string | string[];
  locationId: string;
  exempt?: boolean;
}): AttPositionResult {
  const { enforce, maxAccuracyM, pos, fences, scope, locationId, exempt } = opts;
  const rawAcc = typeof pos?.accuracy === 'number' && Number.isFinite(pos.accuracy) && pos.accuracy >= 0 ? pos.accuracy : null;
  const hasFix = latOk(pos?.lat) && lngOk(pos?.lng);
  if (!hasFix) {
    const reject = enforce && !exempt;
    return {
      hasFix: false,
      lat: null,
      lng: null,
      accuracy: rawAcc,
      distance: null,
      inside: null,
      source: 'none',
      radiusM: null,
      status: 'no_gps',
      flags: ['no_gps'],
      reject,
      message: reject ? 'موقعیت مکانی در دسترس نیست؛ اجازهٔ موقعیت را به مرورگر بدهید و دوباره تلاش کنید.' : undefined,
    };
  }
  const lat = pos!.lat as number;
  const lng = pos!.lng as number;
  const { fences: eff, source } = effectiveFences(scope, locationId, fences);
  const m = measure({ lat, lng }, eff);
  const inside = source === 'none' ? true : m.inside;
  const distance = m.distanceM === null ? null : Math.round(m.distanceM);
  const radiusM = m.fence ? m.fence.radiusM : null;
  const flags: string[] = [];
  if (!inside) flags.push('outside');
  const lowAccuracy = rawAcc === null || rawAcc > maxAccuracyM;
  if (lowAccuracy) flags.push('low_accuracy');
  if (rawAcc === 0) flags.push('suspicious_accuracy');
  const status: AttPositionResult['status'] = !inside ? 'outside' : lowAccuracy ? 'low_accuracy' : 'ok';
  const reject = enforce && !exempt && (status === 'outside' || status === 'low_accuracy');
  let message: string | undefined;
  if (reject && status === 'outside') {
    message = `خارج از محدودهٔ مجاز هستید: ${fa(distance ?? 0)} متر از مرکز محدوده فاصله دارید (شعاع ${fa(Math.round(radiusM ?? 0))} متر). ثبت حضور رد شد.`;
  } else if (reject) {
    message = `دقت موقعیت ${rawAcc === null ? 'نامشخص' : `${fa(Math.round(rawAcc))} متر`} است و باید حداکثر ${fa(Math.round(maxAccuracyM))} متر باشد؛ در فضای باز دوباره تلاش کنید.`;
  }
  return { hasFix: true, lat, lng, accuracy: rawAcc, distance, inside, source, radiusM, status, flags, reject, message };
}

// ----------------------------------------------------------------------------------------------- timing / anti-fraud

/** Whether a client timestamp is late (offline queue) or older than the accepted late-sync window. */
export function classifyClientTime(clientAtMs: number | null, nowMs: number, lateSyncHours: number): { late: boolean; tooOld: boolean } {
  if (clientAtMs === null || !Number.isFinite(clientAtMs)) return { late: false, tooOld: false };
  const diff = nowMs - clientAtMs;
  if (diff <= 0) return { late: false, tooOld: false };
  return { late: diff > ATT_LATE_SYNC_MS, tooOld: diff > lateSyncHours * 3600_000 };
}

/** A second scan within `minIntervalSec` of the previous event is a duplicate (no state change). */
export function isDuplicateScan(lastAtMs: number | null, nowMs: number, minIntervalSec: number): boolean {
  if (lastAtMs === null || !Number.isFinite(lastAtMs)) return false;
  const diff = nowMs - lastAtMs;
  return diff >= 0 && diff < minIntervalSec * 1000;
}

/** Impossible travel between two consecutive fixes of the same person. */
export function isImpossibleJump(prev: { lat: number; lng: number; atMs: number } | null, cur: { lat: number; lng: number; atMs: number }): boolean {
  if (!prev) return false;
  const dtH = (cur.atMs - prev.atMs) / 3600_000;
  if (dtH <= 0) return false;
  const speedKmh = haversineM(prev, cur) / dtH / 1000;
  return speedKmh > ATT_MAX_SPEED_KMH;
}

/** A device row that is missing or not approved is "new" (flagged only when device binding is on). */
export function isNewDevice(device: { approved?: boolean } | null | undefined): boolean {
  return !device || device.approved !== true;
}

/** browser device id (random UUID kept in localStorage) → opaque hash stored in the DB. */
export async function deviceHashOf(deviceId: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`att-device:${deviceId}`));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Final status of an accepted event, from its anomaly flags and late-sync flag. */
export function acceptedStatus(flags: string[], late: boolean): 'ok' | 'flagged' | 'late_sync' | 'outside' | 'low_accuracy' | 'no_gps' {
  if (flags.includes('outside')) return 'outside';
  if (flags.includes('no_gps')) return 'no_gps';
  if (flags.includes('low_accuracy')) return 'low_accuracy';
  if (late && flags.filter(f => f !== 'late_sync').length === 0) return 'late_sync';
  if (flags.length) return 'flagged';
  return 'ok';
}

/** Flags that put an accepted event in the suspicious review list. */
export function needsReview(flags: string[]): boolean {
  return flags.some(f => REVIEW_FLAGS.includes(f));
}

// ----------------------------------------------------------------------------------------------- Jalali calendar & shifts

export const JALALI_DAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];

/** ISO date (YYYY-MM-DD) in Tehran for an instant. */
export function tehranIso(tsMs: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TEHRAN_TZ }).format(new Date(tsMs));
}

/** Minutes since midnight in Tehran for an instant. */
export function tehranMinutes(tsMs: number): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TEHRAN_TZ, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(tsMs));
  const h = Number(parts.find(p => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find(p => p.type === 'minute')?.value ?? 0);
  return h * 60 + m;
}

/** Jalali weekday index (0 = Saturday … 6 = Friday) of an ISO date. */
export function jalaliWeekday(isoDate: string): number {
  const dow = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`).getUTCDay(); // 0 = Sunday … 6 = Saturday
  return (dow + 1) % 7;
}

/** All ISO dates of the Tehran month that contains `tsMs` (month = Gregorian month? no: Jalali month). */
export function jalaliMonthRange(jy: number, jm: number): { from: string; to: string; days: string[] } {
  const days: string[] = [];
  for (let d = 1; d <= 31; d++) {
    const iso = jalaliToIso(jy, jm, d);
    if (!iso) break;
    days.push(iso);
  }
  return { from: days[0], to: days[days.length - 1], days };
}

/** ISO dates between from and to inclusive. */
export function isoDateRange(from: string, to: string): string[] {
  const out: string[] = [];
  let t = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(t) || !Number.isFinite(end) || t > end) return out;
  for (let guard = 0; t <= end && guard < 400; guard++, t += 864e5) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

export function parseShiftDays(raw: string | null | undefined): number[] {
  try {
    const arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? [...new Set(arr.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort() : [];
  } catch {
    return [];
  }
}

export type ShiftLite = { id: string; name: string; startMin: number; endMin: number; graceLateMin: number; graceEarlyMin: number; days: number[] };
export type SessionLite = { checkInAt: string; checkOutAt?: string | null; status?: string };

export type DayMetrics = {
  date: string;
  weekday: number;
  /** present | late | absent | open | holiday | off */
  state: 'present' | 'late' | 'absent' | 'open' | 'holiday' | 'off';
  lateMin: number;
  earlyMin: number;
  workedMin: number;
  noCheckout: boolean;
  sessions: number;
};

/**
 * One shift day for one person: compares the first check-in with the shift start (+grace)
 * and the last check-out with the shift end (−grace) in Tehran local time.
 */
export function dayMetrics(opts: { date: string; shift: ShiftLite; sessions: SessionLite[]; holiday?: boolean; nowMs?: number }): DayMetrics {
  const { date, shift, sessions, holiday } = opts;
  const weekday = jalaliWeekday(date);
  const base: DayMetrics = { date, weekday, state: 'off', lateMin: 0, earlyMin: 0, workedMin: 0, noCheckout: false, sessions: 0 };
  if (holiday) return { ...base, state: 'holiday' };
  if (!shift.days.includes(weekday)) return base;
  const todays = sessions.filter(s => s.checkInAt && tehranIso(Date.parse(s.checkInAt)) === date);
  if (!todays.length) return { ...base, state: 'absent' };
  const first = todays.reduce((a, b) => (Date.parse(a.checkInAt) <= Date.parse(b.checkInAt) ? a : b));
  const inMin = tehranMinutes(Date.parse(first.checkInAt));
  const lateMin = Math.max(0, inMin - (shift.startMin + shift.graceLateMin));
  const endAdj = shift.endMin <= shift.startMin ? shift.endMin + 1440 : shift.endMin;
  let workedMin = 0;
  let noCheckout = false;
  let lastOut: number | null = null;
  for (const s of todays) {
    if (!s.checkOutAt) {
      noCheckout = true;
      continue;
    }
    const out = Date.parse(s.checkOutAt);
    const inT = Date.parse(s.checkInAt);
    workedMin += Math.max(0, Math.round((out - inT) / 60000));
    let outMin = tehranMinutes(out);
    if (outMin < shift.startMin) outMin += 1440;
    lastOut = Math.max(lastOut ?? 0, outMin);
  }
  let earlyMin = 0;
  if (lastOut !== null && lastOut < endAdj - shift.graceEarlyMin) earlyMin = endAdj - shift.graceEarlyMin - lastOut;
  if (noCheckout && lastOut === null) {
    // still open on that day
  }
  const openToday = todays.some(s => !s.checkOutAt);
  const state: DayMetrics['state'] = openToday && !todays.some(s => s.checkOutAt) ? 'open' : lateMin > 0 ? 'late' : 'present';
  return { date, weekday, state, lateMin, earlyMin, workedMin, noCheckout, sessions: todays.length };
}

export type MonthSummary = {
  days: DayMetrics[];
  daysPresent: number;
  daysAbsent: number;
  daysOff: number;
  daysHoliday: number;
  totalMin: number;
  lateDays: number;
  lateMin: number;
  earlyDays: number;
  earlyMin: number;
  noCheckoutDays: number;
};

/** Daily sheet + totals of one person for a date range (a Jalali month or any custom range). */
export function summarizeRange(opts: {
  dates: string[];
  shift: ShiftLite | null;
  sessions: SessionLite[];
  holidays: Set<string>;
  today?: string;
}): MonthSummary {
  const { dates, shift, sessions, holidays } = opts;
  const today = opts.today ?? dates[dates.length - 1];
  const days: DayMetrics[] = dates.map(date =>
    shift
      ? dayMetrics({ date, shift, sessions, holiday: holidays.has(date) })
      : { date, weekday: jalaliWeekday(date), state: holidays.has(date) ? 'holiday' : 'off', lateMin: 0, earlyMin: 0, workedMin: 0, noCheckout: false, sessions: sessions.filter(s => s.checkInAt && tehranIso(Date.parse(s.checkInAt)) === date).length },
  );
  const counted = days.filter(d => d.date <= today);
  const present = counted.filter(d => d.state === 'present' || d.state === 'late' || d.state === 'open');
  return {
    days,
    daysPresent: present.length,
    daysAbsent: counted.filter(d => d.state === 'absent').length,
    daysOff: counted.filter(d => d.state === 'off').length,
    daysHoliday: counted.filter(d => d.state === 'holiday').length,
    totalMin: present.reduce((a, d) => a + d.workedMin, 0),
    lateDays: present.filter(d => d.lateMin > 0).length,
    lateMin: present.reduce((a, d) => a + d.lateMin, 0),
    earlyDays: present.filter(d => d.earlyMin > 0).length,
    earlyMin: present.reduce((a, d) => a + d.earlyMin, 0),
    noCheckoutDays: present.filter(d => d.noCheckout).length,
  };
}

/** Same summary for a person without an assigned shift: only presence, worked time and holidays are computed. */
export function summarizeNoShift(opts: { dates: string[]; sessions: SessionLite[]; holidays: Set<string>; today?: string }): MonthSummary {
  const { dates, sessions, holidays } = opts;
  const today = opts.today ?? dates[dates.length - 1];
  const days: DayMetrics[] = dates.map(date => {
    const todays = sessions.filter(s => s.checkInAt && tehranIso(Date.parse(s.checkInAt)) === date);
    const workedMin = todays.reduce((a, s) => a + (s.checkOutAt ? Math.max(0, Math.round((Date.parse(s.checkOutAt) - Date.parse(s.checkInAt)) / 60000)) : 0), 0);
    const noCheckout = todays.some(s => !s.checkOutAt);
    const state: DayMetrics['state'] = holidays.has(date) ? 'holiday' : todays.length ? (noCheckout ? 'open' : 'present') : 'off';
    return { date, weekday: jalaliWeekday(date), state, lateMin: 0, earlyMin: 0, workedMin, noCheckout, sessions: todays.length };
  });
  const counted = days.filter(d => d.date <= today);
  const present = counted.filter(d => d.state === 'present' || d.state === 'open');
  return {
    days,
    daysPresent: present.length,
    daysAbsent: 0,
    daysOff: counted.filter(d => d.state === 'off').length,
    daysHoliday: counted.filter(d => d.state === 'holiday').length,
    totalMin: present.reduce((a, d) => a + d.workedMin, 0),
    lateDays: 0,
    lateMin: 0,
    earlyDays: 0,
    earlyMin: 0,
    noCheckoutDays: present.filter(d => d.noCheckout).length,
  };
}

/** "۷ ساعت و ۱۵ دقیقه" for a duration in minutes. */
export function durationFa(min: number | null | undefined): string {
  const m = Math.max(0, Math.round(Number(min ?? 0)));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${fa(r)} دقیقه`;
  if (!r) return `${fa(h)} ساعت`;
  return `${fa(h)} ساعت و ${fa(r)} دقیقه`;
}

/** Minutes since midnight → "۰۸:۳۰" (Tehran local). */
export function minuteLabel(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return fa(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
}
