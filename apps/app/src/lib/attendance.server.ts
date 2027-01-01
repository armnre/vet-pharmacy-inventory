/**
 * Section H — attendance server logic (authoritative). Everything the client sends is re-checked here:
 * server time, haversine distance, geofence, accuracy, duplicate window, device binding, impossible travel,
 * concurrent toggle (one open session per staff via a partial unique index + updateIf).
 */
import { zite } from 'zitejs/db';
import { ZiteError } from 'zitejs/start';
import type { Staff } from './auth.server';
import { BASE_ATTENDANCE_TRACKED, allLocations, locName, parseIds, type Loc } from './auth.server';
import { getSettings } from './settings.server';
import { loadFences } from './geo.server';
import { logEvent } from './inventory.server';
import { pushNotifications } from './compliance.server';
import { deleteMediaFile, ensureMediaCapacity, storeMedia } from './media.server';
import { fa } from './jalali';
import { ROLE_NAMES, type Role } from './constants';
import {
  ATT_FLAG_NAMES,
  ATT_UNDO_MS,
  acceptedStatus,
  classifyClientTime,
  isoDateRange,
  deviceHashOf,
  durationFa,
  evaluateAttendancePosition,
  isDuplicateScan,
  isImpossibleJump,
  isNewDevice,
  parseAttendancePayload,
  parseShiftDays,
  minuteLabel,
  summarizeNoShift,
  summarizeRange,
  tehranIso,
  tehranMinutes,
  type DayMetrics,
  type MonthSummary,
  verifyRotatingToken,
} from './attendance';

export const isoOf = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  return String(v);
};

export const parseFlags = (raw: unknown): string[] => {
  if (Array.isArray(raw)) return raw.map(String);
  try {
    const v = JSON.parse(String(raw ?? '[]'));
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};

const uniq = (arr: string[]) => [...new Set(arr)];
const isUniqueViolation = (e: unknown): boolean => {
  const err = e as { code?: string; message?: string };
  return err?.code === '23505' || /duplicate key|unique constraint/i.test(err?.message ?? '');
};

export type PointRow = { id: string; locationId?: string; name?: string; code?: string; mode?: string; rotatingSecret?: string; active?: boolean; direction?: string; createdAt?: string; revokedAt?: string; rotatedAt?: string };

/** A photo or short video sent with a scan as attendance proof. */
export type ScanProof = { kind: 'photo' | 'video'; mimeType: string; size: number; durationSec: number | null; data: string };

const PHOTO_RE = /^data:image\/(jpeg|jpg|png|webp)(?:;[^,]*)?;base64,/;
const VIDEO_RE = /^data:video\/(webm|mp4|quicktime)(?:;[^,]*)?;base64,/;
export const MAX_PROOF_PHOTO_BYTES = 2 * 1024 * 1024;
export const MAX_PROOF_VIDEO_BYTES = 8 * 1024 * 1024;

/** Validates the format and size of a proof data URL and normalizes it; throws ZiteError (Persian). */
export function normalizeProof(p: { kind: 'photo' | 'video'; data: string; durationSec?: number }): ScanProof {
  const m = p.data.match(p.kind === 'photo' ? PHOTO_RE : VIDEO_RE);
  if (!m) {
    throw new ZiteError('BAD_REQUEST', p.kind === 'photo' ? 'فرمت عکس پشتیبانی نمی‌شود؛ فقط JPG، PNG یا WebP' : 'فرمت فیلم پشتیبانی نمی‌شود؛ فقط WebM یا MP4');
  }
  const b64 = p.data.slice(m[0].length);
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  const size = Math.floor((b64.length * 3) / 4) - pad;
  const limit = p.kind === 'photo' ? MAX_PROOF_PHOTO_BYTES : MAX_PROOF_VIDEO_BYTES;
  if (size > limit) {
    throw new ZiteError('BAD_REQUEST', p.kind === 'photo' ? 'حجم عکس زیاد است؛ دوباره عکس بگیرید' : 'حجم فیلم زیاد است؛ فیلم کوتاه‌تری بگیرید');
  }
  const subtype = m[1] === 'jpg' ? 'jpeg' : m[1];
  return {
    kind: p.kind,
    mimeType: `${p.kind === 'photo' ? 'image' : 'video'}/${subtype}`,
    size,
    durationSec: p.kind === 'video' && typeof p.durationSec === 'number' ? Math.round(p.durationSec) : null,
    data: p.data,
  };
}

export type ScanInput = {
  code: string;
  token?: string;
  lat?: number | null;
  lng?: number | null;
  accuracy?: number | null;
  clientAt?: string;
  clientEventId?: string;
  deviceId?: string;
  note?: string;
  proof?: ScanProof;
};

export type ScanResult = {
  ok: true;
  type: 'in' | 'out';
  status: string;
  statusLabel: string;
  duplicate: boolean;
  replayed: boolean;
  eventId: string;
  sessionId: string | null;
  at: string;
  point: { id: string; name: string; locationId: string; locationName: string };
  distance: number | null;
  inside: boolean | null;
  flags: string[];
  flagLabels: string[];
  message: string;
  /** True when the person is present after this scan. */
  open: boolean;
  checkInAt: string | null;
  durationMin: number | null;
  canUndo: boolean;
  proofKind: string | null;
};

export type EventRow = {
  id: string;
  sessionId?: string;
  staffId?: string;
  pointId?: string;
  locationId?: string;
  type?: string;
  at?: string;
  clientAt?: string;
  clientEventId?: string;
  lat?: number;
  lng?: number;
  accuracy?: number;
  distance?: number;
  inside?: boolean;
  status?: string;
  flags?: string;
  deviceHash?: string;
  note?: string;
  createdVia?: string;
  correctedBy?: string;
  correctionReason?: string;
  proofKind?: string;
};

export type SessionRow = { id: string; staffId?: string; locationId?: string; pointInId?: string; pointOutId?: string; checkInAt?: string; checkOutAt?: string; durationMin?: number; status?: string; flags?: string };

/** Resolves and validates a scanned code (payload or link) for the signed-in staff member. */
export async function resolvePointFor(staff: Staff, rawCode: string, token?: string, nowMs = Date.now()) {
  const st = await getSettings();
  if (!st.attendanceEnabled) throw new ZiteError('FORBIDDEN', 'سامانهٔ حضور و غیاب غیرفعال است؛ مدیر سیستم باید آن را در تنظیمات روشن کند');
  if (!staff.attendanceTracked) throw new ZiteError('FORBIDDEN', `نقش «${staff.roleTitle}» مشمول ثبت حضور نیست`);
  const parsed = parseAttendancePayload(rawCode);
  if (!parsed) throw new ZiteError('BAD_REQUEST', 'کد QR حضور معتبر نیست');
  const point = (await zite.attendancePoints.findOne({ filters: { code: parsed.code } })) as PointRow | undefined;
  if (!point || point.revokedAt || point.active === false) throw new ZiteError('NOT_FOUND', 'کد حضور معتبر نیست یا غیرفعال شده است');
  const tok = token ?? parsed.token;
  if (point.mode === 'rotating') {
    const ok = await verifyRotatingToken(point.rotatingSecret ?? '', tok, nowMs);
    if (!ok) throw new ZiteError('FORBIDDEN', 'کد چرخان منقضی شده است؛ QR روی صفحه را دوباره اسکن کنید');
  }
  const locs = await allLocations();
  return { st, point, locs, code: parsed.code };
}

async function createEvent(rec: Record<string, unknown>) {
  return (await zite.attendanceEvents.create({ record: rec as never })) as unknown as EventRow;
}

/** Stores the photo/video next to the event (the event row only keeps proofKind). */
async function attachProof(staffId: string, eventId: string, proof: ScanProof | undefined) {
  if (!proof) return;
  const stored = await storeMedia(proof.kind === 'video' ? 'attendance_video' : 'attendance_photo', proof.data, proof.mimeType);
  await zite.attendanceProofs.create({
    record: {
      eventId,
      staffId,
      kind: proof.kind,
      mimeType: proof.mimeType,
      size: proof.size,
      durationSec: proof.durationSec,
      data: stored.data,
      storage: stored.storage,
      path: stored.path,
      sha256: stored.sha256,
    },
  });
}

function pointOut(point: PointRow, locs: Loc[]) {
  return { id: point.id, name: point.name ?? '', locationId: point.locationId ?? '', locationName: locName(locs, point.locationId) };
}

function eventFlags(ev: EventRow) {
  return parseFlags(ev.flags);
}

/** Persian result shown full-screen after a scan. */
function buildResult(opts: {
  type: 'in' | 'out';
  status: string;
  duplicate: boolean;
  replayed: boolean;
  event: EventRow;
  session: SessionRow | null;
  point: { id: string; name: string; locationId: string; locationName: string };
  open: boolean;
  checkInAt: string | null;
  durationMin: number | null;
  nowMs: number;
}): ScanResult {
  const { type, status, duplicate, replayed, event, point, open, checkInAt, durationMin } = opts;
  const flags = eventFlags(event);
  const atIso = isoOf(event.at);
  const atMs = Date.parse(atIso);
  const late = flags.includes('late_sync');
  const when = minuteLabel(tehranMinutes(atMs));
  let message: string;
  if (duplicate) {
    message = late ? 'این اسکن آفلاین قبلاً ثبت شده بود و دوباره اعمال نشد.' : 'اسکن تکراری نادیده گرفته شد؛ آخرین ثبت شما همین چند لحظه پیش بود.';
  } else if (type === 'in') {
    message = `${late ? 'ورود آفلاین ثبت شد' : 'ورود ثبت شد'} — ${point.locationName}${point.name ? ` (${point.name})` : ''} · ${when}`;
  } else {
    message = `${late ? 'خروج آفلاین ثبت شد' : 'خروج ثبت شد'} — مدت حضور ${durationFa(durationMin ?? 0)}`;
  }
  if (!duplicate && status === 'flagged') message += ' · برای بررسی علامت خورد';
  return {
    ok: true,
    type,
    status,
    statusLabel: duplicate ? 'تکراری' : status === 'ok' ? (late ? 'همگام‌سازی آفلاین' : 'ثبت شد') : status === 'flagged' ? 'ثبت شد — نیازمند بررسی' : status === 'outside' ? 'ثبت شد — خارج از محدوده' : status === 'low_accuracy' ? 'ثبت شد — دقت پایین موقعیت' : status === 'no_gps' ? 'ثبت شد — بدون موقعیت' : 'ثبت شد',
    duplicate,
    replayed,
    eventId: event.id,
    sessionId: event.sessionId ?? null,
    at: atIso,
    point,
    distance: typeof event.distance === 'number' ? event.distance : event.distance != null ? Number(event.distance) : null,
    inside: event.inside === undefined ? null : Boolean(event.inside),
    flags,
    flagLabels: flags.map(f => ATT_FLAG_NAMES[f] ?? f),
    message,
    open,
    checkInAt,
    durationMin,
    canUndo: !duplicate && event.createdVia === 'scan' && Number.isFinite(atMs) && opts.nowMs - atMs <= ATT_UNDO_MS,
    proofKind: event.proofKind || null,
  };
}

async function replay(staff: Staff, ev: EventRow, locs: Loc[], nowMs: number): Promise<ScanResult> {
  const point = ((await zite.attendancePoints.findOne({ id: ev.pointId ?? '' })) as PointRow | undefined) ?? { id: ev.pointId ?? '', locationId: ev.locationId ?? '', name: '' };
  const session = ev.sessionId ? ((await zite.attendanceSessions.findOne({ id: ev.sessionId })) as SessionRow | undefined) : undefined;
  const openSession = await zite.attendanceSessions.findOne({ filters: { staffId: staff.id, checkOutAt: null } });
  const isDup = ev.status === 'duplicate';
  return buildResult({
    type: (ev.type === 'out' ? 'out' : 'in') as 'in' | 'out',
    status: ev.status ?? 'ok',
    duplicate: isDup,
    replayed: true,
    event: ev,
    session: session ?? null,
    point: pointOut(point, locs),
    open: Boolean(openSession),
    checkInAt: openSession ? isoOf(openSession.checkInAt) : null,
    durationMin: session?.durationMin != null ? Number(session.durationMin) : null,
    nowMs,
  });
}

/** Records a duplicate event without changing any state (idempotent by min-interval). */
async function recordDuplicate(staff: Staff, point: PointRow, opts: { type: 'in' | 'out'; sessionId: string | null; session: SessionRow | null; openSession: SessionRow | null; locs: Loc[]; pos: { lat: number | null; lng: number | null; accuracy: number | null; distance: number | null; inside: boolean | null; flags: string[] }; deviceHash: string | null; input: ScanInput; nowMs: number; replayed?: boolean }): Promise<ScanResult> {
  const nowIso = new Date(opts.nowMs).toISOString();
  const clientAtIso = opts.input.clientAt && Number.isFinite(Date.parse(opts.input.clientAt)) ? new Date(Date.parse(opts.input.clientAt)).toISOString() : null;
  const ev = await createEvent({
    sessionId: opts.sessionId,
    staffId: staff.id,
    pointId: point.id,
    locationId: point.locationId,
    type: opts.type,
    at: nowIso,
    clientAt: clientAtIso,
    clientEventId: opts.input.clientEventId ?? null,
    lat: opts.pos.lat,
    lng: opts.pos.lng,
    accuracy: opts.pos.accuracy,
    distance: opts.pos.distance,
    inside: opts.pos.inside,
    status: 'duplicate',
    flags: JSON.stringify(opts.pos.flags),
    deviceHash: opts.deviceHash,
    note: opts.input.note?.trim() || null,
    createdVia: 'scan',
  });
  const open = opts.openSession ?? (await zite.attendanceSessions.findOne({ filters: { staffId: staff.id, checkOutAt: null } }));
  return buildResult({
    type: opts.type,
    status: 'duplicate',
    duplicate: true,
    replayed: Boolean(opts.replayed),
    event: ev,
    session: opts.session,
    point: pointOut(point, opts.locs),
    open: Boolean(open),
    checkInAt: open ? isoOf(open.checkInAt) : null,
    durationMin: opts.session?.durationMin != null ? Number(opts.session.durationMin) : null,
    nowMs: opts.nowMs,
  });
}

/**
 * The scan handler: first scan of the day = check-in, next = check-out.
 * Throws ZiteError (Persian) when the scan is rejected; rejected scans are stored for the admin (status outside/low_accuracy/no_gps).
 */
export async function processScan(staff: Staff, input: ScanInput, nowMs = Date.now()): Promise<ScanResult> {
  const { st, point, locs } = await resolvePointFor(staff, input.code, input.token, nowMs);

  // 1) idempotency: the same clientEventId is answered with the already stored result
  if (input.clientEventId) {
    const existing = (await zite.attendanceEvents.findOne({ filters: { clientEventId: input.clientEventId } })) as EventRow | undefined;
    if (existing) {
      if (existing.staffId !== staff.id) throw new ZiteError('CONFLICT', 'این رویداد قبلاً برای کاربر دیگری ثبت شده است');
      return replay(staff, existing, locs, nowMs);
    }
  }

  // 0) rate limit: at most 40 scan attempts per minute per staff member (accepted, rejected and duplicate alike)
  {
    const { rows } = await zite.sql({
      query: `SELECT count(*)::int AS n FROM "attendance_events" WHERE "staffId" = $1 AND "createdVia" = 'scan' AND "at" > $2::timestamptz`,
      params: [staff.id, new Date(nowMs - 60_000).toISOString()],
    });
    if (Number((rows[0] as { n?: number } | undefined)?.n ?? 0) >= 40) throw new ZiteError('RATE_LIMITED', 'تعداد تلاش‌های ثبت حضور در یک دقیقه بیش از حد مجاز است؛ کمی صبر کنید');
  }

  // 0.5) proof required: the employer's anti-fraud rule — a scan without a photo/video is refused when configured
  if (st.attendanceProofRequired && !input.proof) {
    throw new ZiteError('BAD_REQUEST', 'ارسال عکس یا فیلم برای ثبت حضور الزامی است؛ دوباره تلاش کنید و هنگام ثبت، عکس بگیرید یا فیلم کوتاه ضبط کنید');
  }
  // storage guard: disk floor (and video quota for videos) is checked before any event row is written
  if (input.proof) await ensureMediaCapacity({ video: input.proof.kind === 'video', size: input.proof.size });

  const open = (await zite.attendanceSessions.findOne({ filters: { staffId: staff.id, checkOutAt: null } })) as SessionRow | undefined;

  // 0.6) QR direction: a QR can be general (both) or enter-only (in) / exit-only (out)
  const direction = point.direction === 'in' || point.direction === 'out' ? point.direction : 'both';
  if (direction === 'in' && open) {
    throw new ZiteError('BAD_REQUEST', 'این QR فقط برای ثبت ورود است و شما هم‌اکنون حضور باز دارید؛ برای ثبت خروج از QR خروج استفاده کنید');
  }
  if (direction === 'out' && !open) {
    throw new ZiteError('BAD_REQUEST', 'این QR فقط برای ثبت خروج است؛ ابتدا با QR ورود، حضور خود را ثبت کنید');
  }
  const recent = (
    await zite.attendanceEvents.findAll({ filters: { staffId: staff.id }, sort: [{ field: 'at', direction: 'desc' }], limit: 8 })
  ).records as unknown as EventRow[];
  // accepted history only: duplicate rows and rejected attempts (outside / bad accuracy / no GPS) never block a retry
  const accepted = (e: EventRow) => e.status !== 'duplicate' && !eventFlags(e).includes('rejected');
  const last: EventRow | undefined = recent.find(accepted);
  const lastAtMs = last ? Date.parse(isoOf(last.at)) : null;

  // 2) position (server decides inside/distance/accuracy)
  const pos = evaluateAttendancePosition({
    enforce: st.attendanceEnforceGeofence,
    maxAccuracyM: st.attendanceMaxAccuracyM,
    pos: { lat: input.lat ?? null, lng: input.lng ?? null, accuracy: input.accuracy ?? null },
    fences: await loadFences(),
    scope: staff.customRoleId ? [staff.customRoleId, staff.role] : staff.role,
    locationId: point.locationId ?? '',
    exempt: staff.geoRequired === false,
  });
  const flags: string[] = [...pos.flags];

  // 3) client time (offline queue)
  const clientAtMs = input.clientAt ? Date.parse(input.clientAt) : NaN;
  const validClientAt = Number.isFinite(clientAtMs) ? clientAtMs : null;
  const ct = classifyClientTime(validClientAt, nowMs, st.attendanceLateSyncHours);
  if (ct.tooOld) throw new ZiteError('BAD_REQUEST', `زمان اسکن آفلاین قدیمی‌تر از ${fa(st.attendanceLateSyncHours)} ساعت است و قابل ثبت نیست`);
  if (ct.late) flags.push('late_sync');

  // 4) device binding (random browser id hashed; not a fingerprint)
  let deviceHash: string | null = null;
  if (input.deviceId) {
    deviceHash = await deviceHashOf(input.deviceId);
    const dev = await zite.staffDevices.findOne({ filters: { staffId: staff.id, deviceHash } });
    if (st.attendanceDeviceBinding) {
      if (isNewDevice(dev)) flags.push('new_device');
      const { rows } = await zite.sql({
        query: `SELECT count(*)::int AS n FROM "staff_devices" WHERE "deviceHash" = $1 AND "staffId" <> $2 AND COALESCE("lastSeenAt", "firstSeenAt") > $3::timestamptz`,
        params: [deviceHash, staff.id, new Date(nowMs - 24 * 3600_000).toISOString()],
      });
      if (Number((rows[0] as { n?: number } | undefined)?.n ?? 0) > 0) flags.push('shared_device');
    }
    const stamp = new Date(nowMs).toISOString();
    if (dev) await zite.staffDevices.update({ id: dev.id, record: { lastSeenAt: stamp } });
    else await zite.staffDevices.create({ record: { staffId: staff.id, deviceHash, firstSeenAt: stamp, lastSeenAt: stamp, approved: !st.attendanceDeviceBinding } });
    if (flags.includes('new_device')) {
      await pushNotifications([{ kind: 'attendance', severity: 'warn', title: 'دستگاه جدید در حضور و غیاب', body: `${staff.name} با دستگاهی که تأیید نشده ثبت حضور کرد`, dedupeKey: `att_device:${staff.id}:${deviceHash}`, locationId: point.locationId }]);
    }
  }

  // 5) repeated accuracy (a constant accuracy value over consecutive scans looks spoofed) and impossible travel
  if (pos.accuracy !== null && pos.accuracy > 0) {
    const prevAcc = recent.filter(e => accepted(e) && e.accuracy != null).slice(0, 2);
    if (prevAcc.length === 2 && Number(prevAcc[0].accuracy) === pos.accuracy && Number(prevAcc[1].accuracy) === pos.accuracy) flags.push('repeated_accuracy');
  }
  // effective time of this scan: the client timestamp for a late (offline) sync, server time otherwise
  const effMs = ct.late && validClientAt !== null ? validClientAt : nowMs;
  {
    const prevFix = recent.find(e => accepted(e) && e.lat != null && e.lng != null && e.status !== 'no_gps');
    if (pos.hasFix && prevFix) {
      // compare the previous fix with this one at its effective moment
      if (isImpossibleJump({ lat: Number(prevFix.lat), lng: Number(prevFix.lng), atMs: Date.parse(isoOf(prevFix.at)) }, { lat: pos.lat as number, lng: pos.lng as number, atMs: effMs })) flags.push('impossible_travel');
    }
  }

  const posInfo = { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, distance: pos.distance, inside: pos.inside, flags };
  const type: 'in' | 'out' = open ? 'out' : 'in';
  const nowIso = new Date(nowMs).toISOString();
  const effIso = new Date(effMs).toISOString();
  const clientAtIso = validClientAt !== null ? new Date(validClientAt).toISOString() : nowIso;

  // 6) duplicate within the minimum interval — no state change.
  // The open session's check-in is also a reference so a burst of simultaneous scans never turns into an immediate checkout.
  const openAtMs = open ? Date.parse(isoOf(open.checkInAt)) : null;
  const dupRefMs = lastAtMs !== null && openAtMs !== null ? Math.max(lastAtMs, openAtMs) : (lastAtMs ?? openAtMs);
  if (isDuplicateScan(dupRefMs, nowMs, st.attendanceMinIntervalSec)) {
    return recordDuplicate(staff, point, { type, sessionId: open?.id ?? null, session: open ?? null, openSession: open ?? null, locs, pos: posInfo, deviceHash, input, nowMs });
  }

  // 7) enforcement: rejected scans are stored for the admin but never touch the session
  if (pos.reject) {
    const rejectedEv = await createEvent({
      sessionId: open?.id ?? null,
      staffId: staff.id,
      pointId: point.id,
      locationId: point.locationId,
      type,
      at: nowIso,
      clientAt: clientAtIso,
      clientEventId: input.clientEventId ?? null,
      lat: pos.lat,
      lng: pos.lng,
      accuracy: pos.accuracy,
      distance: pos.distance,
      inside: false,
      status: pos.status,
      flags: JSON.stringify(uniq([...flags, 'rejected'])),
      deviceHash,
      note: input.note?.trim() || null,
      createdVia: 'scan',
      proofKind: input.proof?.kind ?? null,
    });
    await attachProof(staff.id, rejectedEv.id, input.proof);
    const lname = locName(locs, point.locationId);
    await logEvent(staff, {
      type: 'attendance',
      summary: `رد ثبت ${type === 'in' ? 'حضور' : 'خروج'} در ${lname}: ${pos.message ?? ''}`,
      locationId: point.locationId,
      geo: { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, distanceFromCenter: pos.distance, insideFlag: false, exceptionReason: pos.message ?? 'رد ثبت حضور' },
    });
    throw new ZiteError('FORBIDDEN', pos.message ?? 'ثبت حضور رد شد');
  }

  const flagsJson = JSON.stringify(uniq(flags));
  const status = acceptedStatus(flags, ct.late);
  const auditGeo = { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, distanceFromCenter: pos.distance, insideFlag: pos.inside, exceptionReason: pos.inside === false ? 'خارج از محدوده' : null };
  const flagText = uniq(flags).length ? ` · علامت: ${uniq(flags).map(f => ATT_FLAG_NAMES[f] ?? f).join('، ')}` : '';
  const lname = locName(locs, point.locationId);
  const pt = pointOut(point, locs);

  if (!open) {
    // ---- check-in ---------------------------------------------------------------------------------------------
    let session: SessionRow | null = null;
    let event: EventRow | null = null;
    try {
      const out = await zite.transaction(async () => {
        const s = (await zite.attendanceSessions.create({ record: { staffId: staff.id, locationId: point.locationId, pointInId: point.id, checkInAt: effIso, status: 'open', flags: flagsJson } })) as unknown as SessionRow;
        const e = await createEvent({
          sessionId: s.id,
          staffId: staff.id,
          pointId: point.id,
          locationId: point.locationId,
          type: 'in',
          at: nowIso,
          clientAt: clientAtIso,
          clientEventId: input.clientEventId ?? null,
          lat: pos.lat,
          lng: pos.lng,
          accuracy: pos.accuracy,
          distance: pos.distance,
          inside: pos.inside,
          status,
          flags: flagsJson,
          deviceHash,
          note: input.note?.trim() || null,
          createdVia: 'scan',
          proofKind: input.proof?.kind ?? null,
        });
        return { s, e };
      });
      session = out.s;
      event = out.e;
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      // a concurrent scan opened the session first: this one is a duplicate, never a second open session
      const winner = (await zite.attendanceSessions.findOne({ filters: { staffId: staff.id, checkOutAt: null } })) as SessionRow | undefined;
      return recordDuplicate(staff, point, { type, sessionId: winner?.id ?? null, session: winner ?? null, openSession: winner ?? null, locs, pos: posInfo, deviceHash, input, nowMs, replayed: false });
    }
    await attachProof(staff.id, event.id, input.proof);
    await logEvent(staff, { type: 'attendance', summary: `ثبت حضور · ${lname}${point.name ? ` · ${point.name}` : ''}${flagText}`, locationId: point.locationId, geo: auditGeo });
    return buildResult({ type: 'in', status, duplicate: false, replayed: false, event, session, point: pt, open: true, checkInAt: effIso, durationMin: null, nowMs });
  }

  // ---- check-out ------------------------------------------------------------------------------------------------
  const checkInMs = Date.parse(isoOf(open.checkInAt));
  const durationMin = Math.max(0, Math.round((effMs - checkInMs) / 60000));
  const sessionFlags = JSON.stringify(uniq([...parseFlags(open.flags), ...flags]));
  const won = await zite.attendanceSessions.updateIf({ id: open.id, expect: { checkOutAt: null }, record: { checkOutAt: effIso, pointOutId: point.id, durationMin, status: 'closed', flags: sessionFlags } });
  if (!won) {
    // another scan closed this session at the same moment → duplicate
    const cur = (await zite.attendanceSessions.findOne({ id: open.id })) as SessionRow | undefined;
    return recordDuplicate(staff, point, { type, sessionId: open.id, session: cur ?? null, openSession: null, locs, pos: posInfo, deviceHash, input, nowMs });
  }
  const event = await createEvent({
    sessionId: open.id,
    staffId: staff.id,
    pointId: point.id,
    locationId: point.locationId,
    type: 'out',
    at: nowIso,
    clientAt: clientAtIso,
    clientEventId: input.clientEventId ?? null,
    lat: pos.lat,
    lng: pos.lng,
    accuracy: pos.accuracy,
    distance: pos.distance,
    inside: pos.inside,
    status,
    flags: flagsJson,
    deviceHash,
    note: input.note?.trim() || null,
    createdVia: 'scan',
    proofKind: input.proof?.kind ?? null,
  });
  await attachProof(staff.id, event.id, input.proof);
  await logEvent(staff, { type: 'attendance', summary: `ثبت خروج · ${lname}${point.name ? ` · ${point.name}` : ''} · ${durationFa(durationMin)}${flagText}`, locationId: point.locationId, geo: auditGeo });
  const closed: SessionRow = { ...open, checkOutAt: effIso, durationMin, status: 'closed', pointOutId: point.id };
  return buildResult({ type: 'out', status, duplicate: false, replayed: false, event, session: closed, point: pt, open: false, checkInAt: null, durationMin, nowMs });
}

/** «اشتباه شد؟» — the user may undo their own last scan within two minutes (no row is deleted). */
export async function undoLastAttendance(staff: Staff, nowMs = Date.now()) {
  const recent = (
    await zite.attendanceEvents.findAll({ filters: { staffId: staff.id }, sort: [{ field: 'at', direction: 'desc' }], limit: 8 })
  ).records as unknown as EventRow[];
  const ev = recent.find(e => e.createdVia === 'scan' && e.status !== 'duplicate' && ['in', 'out'].includes(e.type ?? ''));
  if (!ev) throw new ZiteError('BAD_REQUEST', 'ثبتی برای برگرداندن پیدا نشد');
  const atMs = Date.parse(isoOf(ev.at));
  if (!Number.isFinite(atMs) || nowMs - atMs > ATT_UNDO_MS) throw new ZiteError('FORBIDDEN', 'مهلت «اشتباه شد؟» (۲ دقیقه) گذشته است؛ اصلاح با مدیر است');
  const nowIso = new Date(nowMs).toISOString();
  const session = ev.sessionId ? ((await zite.attendanceSessions.findOne({ id: ev.sessionId })) as SessionRow | undefined) : undefined;
  if (!session) throw new ZiteError('NOT_FOUND', 'نشست این ثبت پیدا نشد');
  if (ev.type === 'in') {
    if (session.checkOutAt) throw new ZiteError('CONFLICT', 'این ثبت قبلاً برگردانده یا بسته شده است؛ اصلاح با مدیر است');
    await zite.attendanceSessions.update({ id: session.id, record: { checkOutAt: nowIso, durationMin: 0, status: 'manual', flags: JSON.stringify(['undo']) } });
    await createEvent({
      sessionId: session.id,
      staffId: staff.id,
      pointId: ev.pointId,
      locationId: ev.locationId ?? session.locationId,
      type: 'out',
      at: nowIso,
      clientAt: nowIso,
      status: 'manual',
      flags: JSON.stringify(['undo']),
      note: 'برگرداندن ثبت ورود (اشتباه شد؟)',
      createdVia: 'manual',
      correctedBy: staff.id,
      correctionReason: 'undo',
    });
  } else {
    if (!session.checkOutAt) throw new ZiteError('CONFLICT', 'این نشست از قبل باز است');
    const won = await zite.attendanceSessions.updateIf({ id: session.id, expect: { checkOutAt: isoOf(session.checkOutAt) }, record: { checkOutAt: null, durationMin: null, status: 'open', pointOutId: null, flags: null } });
    if (!won) throw new ZiteError('CONFLICT', 'وضعیت نشست هم‌زمان تغییر کرد؛ دوباره تلاش کنید');
    await createEvent({
      sessionId: session.id,
      staffId: staff.id,
      pointId: ev.pointId,
      locationId: ev.locationId ?? session.locationId,
      type: 'in',
      at: nowIso,
      clientAt: nowIso,
      status: 'manual',
      flags: JSON.stringify(['undo']),
      note: 'برگرداندن ثبت خروج (اشتباه شد؟)',
      createdVia: 'manual',
      correctedBy: staff.id,
      correctionReason: 'undo',
    });
  }
  await logEvent(staff, { type: 'attendance', summary: `برگرداندن ثبت ${ev.type === 'in' ? 'حضور' : 'خروج'} (اشتباه شد؟)`, locationId: ev.locationId });
  return { ok: true as const, undone: ev.type as 'in' | 'out' };
}

/** Maintenance: closes sessions left open past `attendanceAutoCloseHours` (assumes checkout at the deadline, flags, notifies). */
export async function closeStaleSessions(nowMs = Date.now()) {
  const st = await getSettings();
  const cutoff = nowMs - st.attendanceAutoCloseHours * 3600_000;
  const { records } = await zite.attendanceSessions.findAll({ filters: { status: 'open', checkOutAt: null }, limit: 2000 });
  const stale = (records as unknown as SessionRow[]).filter(s => s.checkInAt && Date.parse(isoOf(s.checkInAt)) < cutoff);
  if (!stale.length) return { closed: 0 };
  const locs = await allLocations();
  const notes: { kind: string; severity: 'bad' | 'warn' | 'info'; title: string; body: string; dedupeKey: string; locationId?: string }[] = [];
  let closed = 0;
  for (const s of stale) {
    const checkInMs = Date.parse(isoOf(s.checkInAt));
    const autoOutIso = new Date(checkInMs + st.attendanceAutoCloseHours * 3600_000).toISOString();
    const durationMin = Math.round(st.attendanceAutoCloseHours * 60);
    const flags = uniq([...parseFlags(s.flags), 'auto_close']);
    const won = await zite.attendanceSessions.updateIf({ id: s.id, expect: { checkOutAt: null }, record: { checkOutAt: autoOutIso, durationMin, status: 'auto_closed', flags: JSON.stringify(flags) } });
    if (!won) continue;
    await createEvent({
      sessionId: s.id,
      staffId: s.staffId,
      pointId: s.pointOutId ?? s.pointInId,
      locationId: s.locationId,
      type: 'out',
      at: autoOutIso,
      status: 'flagged',
      flags: JSON.stringify(['auto_close']),
      note: `بستن خودکار پس از ${st.attendanceAutoCloseHours} ساعت بدون ثبت خروج`,
      createdVia: 'auto_close',
    });
    closed++;
    const person = await zite.staff.findOne({ id: s.staffId ?? '' });
    const lname = locName(locs, s.locationId);
    notes.push({ kind: 'attendance', severity: 'warn', title: 'بستن خودکار حضور', body: `${person?.name ?? ''} در ${lname}: خروج ثبت نشد و نشست به‌صورت خودکار بسته شد`, dedupeKey: `att_auto:${s.id}`, locationId: s.locationId });
    await zite.auditLog.create({ record: { type: 'attendance', summary: `بستن خودکار نشست حضور ${person?.name ?? ''} در ${lname} پس از ${fa(st.attendanceAutoCloseHours)} ساعت`, locationId: s.locationId, staffId: s.staffId ?? null, staffName: person?.name ?? '', packageCount: 0 } });
  }
  if (notes.length) await pushNotifications(notes);
  return { closed };
}

/** Maintenance: clears raw coordinates older than `attendanceRetentionDays` (inside/distance stay; nothing is deleted). */
export async function cleanupAttendanceRetention(nowMs = Date.now()) {
  const st = await getSettings();
  const cutoffIso = new Date(nowMs - st.attendanceRetentionDays * 864e5).toISOString();
  let purged = 0;
  let purgedProofs = 0;
  for (let round = 0; round < 40; round++) {
    const { rows } = await zite.sql({
      query: `SELECT "id" FROM "attendance_events" WHERE "at" < $1::timestamptz AND ("lat" IS NOT NULL OR "lng" IS NOT NULL OR "accuracy" IS NOT NULL) ORDER BY "at" LIMIT 500`,
      params: [cutoffIso],
    });
    const ids = rows as { id: string }[];
    if (!ids.length) break;
    for (const r of ids) {
      await zite.attendanceEvents.update({ id: r.id, record: { lat: null, lng: null, accuracy: null } });
      purged++;
    }
    if (ids.length < 500) break;
  }
  // Proof media past the retention window: the row stays (kind/size/date), only the heavy content is cleared
  // (disk file unlinked, path/data nulled, purgedAt stamped).
  const purgedIso = new Date(nowMs).toISOString();
  for (let round = 0; round < 40; round++) {
    const { rows } = await zite.sql({
      query: `SELECT "id", "path", "storage" FROM "attendance_proofs" WHERE "createdAt" < $1::timestamptz AND ("data" IS NOT NULL OR "path" IS NOT NULL) LIMIT 200`,
      params: [cutoffIso],
    });
    const list = rows as { id: string; path: string | null; storage: string | null }[];
    if (!list.length) break;
    for (const r of list) {
      if (r.storage === 'disk') await deleteMediaFile(r.path);
      await zite.attendanceProofs.update({ id: r.id, record: { data: null, path: null, purgedAt: purgedIso } });
      purgedProofs++;
    }
    if (list.length < 200) break;
  }
  if (purged || purgedProofs) {
    await zite.auditLog.create({ record: { type: 'attendance', summary: `پاک‌سازی مختصات خام ${fa(purged)} رویداد و محتوای ${fa(purgedProofs)} عکس/فیلم حضور قدیمی‌تر از ${fa(st.attendanceRetentionDays)} روز (سابقه حفظ شد)`, staffName: 'سامانه', packageCount: 0 } });
  }
  return { purged, purgedProofs };
}

/** Shift rows + parsed fields. */
export type ShiftRow = { id: string; name: string; startMin: number; endMin: number; graceLateMin: number; graceEarlyMin: number; days: number[]; locationId: string; active: boolean; deletedAt: string };

export async function loadShifts(): Promise<ShiftRow[]> {
  const { records } = await zite.attendanceShifts.findAll({ filters: { active: true }, sort: [{ field: 'name', direction: 'asc' }], limit: 500 });
  return records
    .filter(r => !r.deletedAt)
    .map(r => ({ id: r.id, name: r.name ?? '', startMin: Number(r.startMin ?? 0), endMin: Number(r.endMin ?? 0), graceLateMin: Number(r.graceLateMin ?? 0), graceEarlyMin: Number(r.graceEarlyMin ?? 0), days: parseShiftDays(r.days), locationId: r.locationId ?? '', active: r.active !== false, deletedAt: isoOf(r.deletedAt) }));
}

/** Picks the shift that applies to one staff member on an ISO date (staff assignment first, then role assignment). */
export function shiftFor(assignments: { staffId?: string; roleId?: string; shiftId?: string; fromDate?: string; toDate?: string; active?: boolean }[], shifts: ShiftRow[], staff: { id: string; role: string; customRoleId?: string }, date: string): ShiftRow | null {
  const byId = new Map(shifts.map(s => [s.id, s]));
  const valid = (a: { fromDate?: string; toDate?: string; active?: boolean }) => a.active !== false && (!a.fromDate || a.fromDate <= date) && (!a.toDate || a.toDate >= date);
  const staffA = assignments.find(a => a.staffId === staff.id && valid(a));
  if (staffA) return byId.get(staffA.shiftId ?? '') ?? null;
  const roleIds = [staff.customRoleId ?? '', staff.role].filter(Boolean);
  const roleA = assignments.find(a => a.roleId && roleIds.includes(a.roleId) && valid(a));
  return roleA ? byId.get(roleA.shiftId ?? '') ?? null : null;
}

/** Decoded flags/status of a staff event for review lists. */
export function eventView(ev: EventRow) {
  return { ...ev, flags: eventFlags(ev), at: isoOf(ev.at), clientAt: isoOf(ev.clientAt) };
}

// ----------------------------------------------------------------------------------------------- reports & overview

/** Asia/Tehran is UTC+3:30 all year (no DST since 2022); day boundaries of reports use this offset. */
const TEHRAN_OFFSET = '+03:30';
export const tehranDayStartIso = (date: string) => new Date(`${date}T00:00:00${TEHRAN_OFFSET}`).toISOString();
export const tehranDayEndIso = (date: string) => new Date(`${date}T23:59:59.999${TEHRAN_OFFSET}`).toISOString();
export function tehranDateTimeIso(date: string, hhmm: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? '').trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh > 23 || mm > 59) return null;
  return new Date(`${date}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00${TEHRAN_OFFSET}`).toISOString();
}

export type StaffLite = { id: string; name: string; role: Role; customRoleId: string; roleTitle: string; tracked: boolean; locationIds: string[] };

/** Every active staff member with the effective attendance-tracked flag (base role or custom role). */
export async function loadAttendanceStaff(): Promise<StaffLite[]> {
  const [staffRes, rolesRes] = await Promise.all([zite.staff.findAll({ limit: 2000 }), zite.roles.findAll({ limit: 500 })]);
  const roles = new Map(rolesRes.records.filter(r => !r.deletedAt).map(r => [r.id, r]));
  return staffRes.records
    .filter(s => s.active !== false)
    .map(s => {
      const custom = s.customRoleId ? roles.get(s.customRoleId) : undefined;
      const base = (custom?.baseRole ?? s.role ?? 'viewer') as Role;
      const tracked = custom ? custom.attendanceTracked !== false : BASE_ATTENDANCE_TRACKED[base] === true;
      return { id: s.id, name: s.name ?? '', role: base, customRoleId: custom ? custom.id : '', roleTitle: custom?.name ?? ROLE_NAMES[base] ?? base, tracked, locationIds: parseIds(s.locationIds) };
    });
}

export type SessionSqlRow = { id: string; staffId: string; locationId: string; pointInId: string; pointOutId: string; checkInAt: string; checkOutAt: string | null; durationMin: number | null; status: string; flags: string[] };

export async function loadAttendanceSessions(fromIso: string, toIso: string): Promise<SessionSqlRow[]> {
  const { rows } = await zite.sql({
    query: `SELECT "id","staffId","locationId","pointInId","pointOutId","checkInAt","checkOutAt","durationMin","status","flags" FROM "attendance_sessions" WHERE "checkInAt" >= $1::timestamptz AND "checkInAt" <= $2::timestamptz ORDER BY "checkInAt" ASC LIMIT 2000`,
    params: [fromIso, toIso],
  });
  return (rows as Record<string, unknown>[]).map(r => ({
    id: String(r.id),
    staffId: String(r.staffId ?? ''),
    locationId: String(r.locationId ?? ''),
    pointInId: r.pointInId ? String(r.pointInId) : '',
    pointOutId: r.pointOutId ? String(r.pointOutId) : '',
    checkInAt: isoOf(r.checkInAt),
    checkOutAt: r.checkOutAt ? isoOf(r.checkOutAt) : null,
    durationMin: r.durationMin != null ? Number(r.durationMin) : null,
    status: String(r.status ?? 'open'),
    flags: parseFlags(r.flags),
  }));
}

export async function loadHolidaySet(from: string, to: string): Promise<Set<string>> {
  const { records } = await zite.attendanceHolidays.findAll({ filters: { active: true }, limit: 2000 });
  return new Set(records.filter(h => h.date && h.date >= from && h.date <= to).map(h => String(h.date)));
}

/** «حاضرین الان» — open sessions inside the allowed locations. */
export async function getPresentNow(opts: { allowed: Loc[]; locationId?: string; nowMs?: number }) {
  const nowMs = opts.nowMs ?? Date.now();
  const allowedIds = opts.allowed.map(l => l.id);
  const locIds = opts.locationId ? allowedIds.filter(id => id === opts.locationId) : allowedIds;
  const { records } = await zite.attendanceSessions.findAll({ filters: { checkOutAt: null }, limit: 2000 });
  const [staffList, shifts, assignRes, pointRes] = await Promise.all([
    loadAttendanceStaff(),
    loadShifts(),
    zite.attendanceAssignments.findAll({ filters: { active: true }, limit: 1000 }),
    zite.attendancePoints.findAll({ limit: 500 }),
  ]);
  const pointName = new Map(pointRes.records.map(p => [p.id, p.name ?? '']));
  const staffById = new Map(staffList.map(s => [s.id, s]));
  const today = tehranIso(nowMs);
  const assignments = assignRes.records as unknown as Parameters<typeof shiftFor>[0];
  const present = (records as unknown as SessionRow[])
    .filter(s => !s.checkOutAt && locIds.includes(s.locationId ?? ''))
    .map(s => {
      const person = staffById.get(s.staffId ?? '');
      const checkInMs = Date.parse(isoOf(s.checkInAt));
      const shift = person ? shiftFor(assignments, shifts, { id: person.id, role: person.role, customRoleId: person.customRoleId }, today) : null;
      return {
        sessionId: s.id,
        staffId: s.staffId ?? '',
        staffName: person?.name ?? '—',
        roleTitle: person?.roleTitle ?? '',
        locationId: s.locationId ?? '',
        locationName: locName(opts.allowed, s.locationId),
        pointName: pointName.get(s.pointInId ?? '') ?? '',
        checkInAt: isoOf(s.checkInAt),
        sinceMin: Math.max(0, Math.round((nowMs - checkInMs) / 60000)),
        lateMin: shift ? Math.max(0, tehranMinutes(checkInMs) - (shift.startMin + shift.graceLateMin)) : 0,
        flags: parseFlags(s.flags),
      };
    })
    .sort((a, b) => a.checkInAt.localeCompare(b.checkInAt));
  const byLoc = new Map<string, { locationId: string; locationName: string; count: number }>();
  for (const p of present) {
    const g = byLoc.get(p.locationId) ?? { locationId: p.locationId, locationName: p.locationName, count: 0 };
    g.count++;
    byLoc.set(p.locationId, g);
  }
  return { at: new Date(nowMs).toISOString(), date: today, count: present.length, present, byLocation: [...byLoc.values()] };
}

export type AttReportRow = { staffId: string; staffName: string; roleTitle: string; roleKey: string; locationId: string; locationName: string; shiftName: string; summary: MonthSummary };
export type AttGroupRow = { key: string; label: string; people: number; daysPresent: number; daysAbsent: number; totalMin: number; lateDays: number; earlyDays: number; noCheckoutDays: number };
export type AttReport = { from: string; to: string; dates: string[]; today: string; rows: AttReportRow[]; byLocation: AttGroupRow[]; byRole: AttGroupRow[]; daysByStaff: Record<string, DayMetrics[]>; holidays: string[] };

/** Daily/monthly work-hours sheet per tracked staff member (shifts, late, early leave, no checkout, absence). */
export async function computeAttendanceReport(opts: { allowed: Loc[]; from: string; to: string; locationId?: string; staffId?: string; nowMs?: number }): Promise<AttReport> {
  const nowMs = opts.nowMs ?? Date.now();
  const today = tehranIso(nowMs);
  const dates = isoDateRange(opts.from, opts.to);
  if (!dates.length) throw new ZiteError('BAD_REQUEST', 'بازهٔ تاریخ نامعتبر است');
  if (dates.length > 120) throw new ZiteError('BAD_REQUEST', 'بازهٔ گزارش حداکثر ۱۲۰ روز است');
  const allowedIds = opts.allowed.map(l => l.id);
  const locIds = opts.locationId ? allowedIds.filter(id => id === opts.locationId) : allowedIds;
  const [allStaff, shifts, assignRes, holidays] = await Promise.all([
    loadAttendanceStaff(),
    loadShifts(),
    zite.attendanceAssignments.findAll({ filters: { active: true }, limit: 1000 }),
    loadHolidaySet(opts.from, opts.to),
  ]);
  const assignments = assignRes.records as unknown as Parameters<typeof shiftFor>[0];
  const sessions = (await loadAttendanceSessions(tehranDayStartIso(opts.from), tehranDayEndIso(opts.to))).filter(s => locIds.includes(s.locationId));
  const staff = allStaff.filter(s => s.tracked && (!opts.staffId || s.id === opts.staffId));
  const anchor = today >= opts.from && today <= opts.to ? today : opts.to;
  const rows: AttReportRow[] = [];
  const daysByStaff: Record<string, DayMetrics[]> = {};
  for (const p of staff) {
    const mine = sessions.filter(s => s.staffId === p.id).map(s => ({ checkInAt: s.checkInAt, checkOutAt: s.checkOutAt, status: s.status }));
    const shift = shiftFor(assignments, shifts, { id: p.id, role: p.role, customRoleId: p.customRoleId }, anchor);
    const summary = shift ? summarizeRange({ dates, shift, sessions: mine, holidays, today }) : summarizeNoShift({ dates, sessions: mine, holidays, today });
    const primaryLoc = p.locationIds.find(id => allowedIds.includes(id)) ?? '';
    rows.push({
      staffId: p.id,
      staffName: p.name,
      roleTitle: p.roleTitle,
      roleKey: p.customRoleId || p.role,
      locationId: opts.locationId || primaryLoc,
      locationName: opts.locationId ? locName(opts.allowed, opts.locationId) : primaryLoc ? locName(opts.allowed, primaryLoc) : '—',
      shiftName: shift?.name ?? '—',
      summary,
    });
    if (opts.staffId) daysByStaff[p.id] = summary.days;
  }
  const agg = (keyOf: (r: AttReportRow) => { key: string; label: string }): AttGroupRow[] => {
    const m = new Map<string, AttGroupRow>();
    for (const r of rows) {
      const k = keyOf(r);
      const g = m.get(k.key) ?? { key: k.key, label: k.label, people: 0, daysPresent: 0, daysAbsent: 0, totalMin: 0, lateDays: 0, earlyDays: 0, noCheckoutDays: 0 };
      g.people++;
      g.daysPresent += r.summary.daysPresent;
      g.daysAbsent += r.summary.daysAbsent;
      g.totalMin += r.summary.totalMin;
      g.lateDays += r.summary.lateDays;
      g.earlyDays += r.summary.earlyDays;
      g.noCheckoutDays += r.summary.noCheckoutDays;
      m.set(k.key, g);
    }
    return [...m.values()].sort((a, b) => b.totalMin - a.totalMin || a.label.localeCompare(b.label, 'fa'));
  };
  return {
    from: opts.from,
    to: opts.to,
    dates,
    today,
    rows,
    byLocation: agg(r => ({ key: r.locationId || 'none', label: r.locationName })),
    byRole: agg(r => ({ key: r.roleKey || 'none', label: r.roleTitle || '—' })),
    daysByStaff,
    holidays: [...holidays].sort(),
  };
}
