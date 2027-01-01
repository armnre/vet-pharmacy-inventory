/**
 * Section H — attendance API (server functions). Every endpoint re-checks RBAC and the allowed locations
 * on the server; the admin dashboard tabs and the staff «حضور» page both talk to these functions.
 */
import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { BASE_ATTENDANCE_TRACKED, locName, requireStaff } from './auth.server';
import { logEvent } from './inventory.server';
import { getSettings, saveSettings } from './settings.server';
import { readMedia } from './media.server';
import { loadFences } from './geo.server';
import { fa, isoToJalali, jalaliToday, MONTHS } from './jalali';
import { randomToken } from './crypto.server';
import { ROLE_NAMES, type Role } from './constants';
import type { PermKey } from './permissions';
import {
  ATT_DIRECTION_NAMES,
  ATT_FLAG_NAMES,
  ATT_ROTATE_SEC,
  ATT_STATUS_NAMES,
  ATT_UNDO_MS,
  JALALI_DAYS,
  attendanceLink,
  attendanceRawPayload,
  dayMetrics,
  isoDateRange,
  jalaliMonthRange,
  minuteLabel,
  randomAttendanceCode,
  rotatingSlot,
  rotatingToken,
  summarizeNoShift,
  summarizeRange,
  tehranIso,
  tehranMinutes,
} from './attendance';
import {
  cleanupAttendanceRetention,
  closeStaleSessions,
  computeAttendanceReport,
  getPresentNow,
  isoOf,
  loadAttendanceStaff,
  loadShifts,
  normalizeProof,
  parseFlags,
  processScan,
  resolvePointFor,
  shiftFor,
  tehranDateTimeIso,
  undoLastAttendance,
  type EventRow,
  type PointRow,
  type SessionRow,
} from './attendance.server';

const tok = z.object({ token: z.string() });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const hhmm = z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/);
const isoDateOpt = z.union([isoDate, z.literal('')]).optional();
const hhmmOpt = z.union([hhmm, z.literal('')]).optional();

/** Public base URL for printable links: PUBLIC_BASE_URL, else derived from SITE_DOMAIN (sitectl env). */
function pubBase(): string {
  const explicit = (process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  if (explicit) return explicit;
  const host = (process.env.SITE_DOMAIN || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return host ? `https://${host}` : '';
}

/** Read endpoints are open to attendance.view and attendance.manage; writes need attendance.manage. */
async function staffWithAny(token: string, perms: PermKey[]) {
  const ctx = await requireStaff(token);
  if (!perms.some(p => ctx.staff.permissions.includes(p))) throw new ZiteError('FORBIDDEN', `نقش «${ctx.staff.roleTitle}» به این عملیات دسترسی ندارد`);
  return ctx;
}
const manager = (token: string) => requireStaff(token, { perm: 'attendance.manage' });

const flagLabels = (raw: unknown) => parseFlags(raw).map(f => ATT_FLAG_NAMES[f] ?? f);

// ----------------------------------------------------------------------------------------------- staff page

export const getAttendanceHome = publicFn({ method: 'GET', description: 'Attendance page of the signed-in staff member: today status, open session, last events and Jalali month summary' })
  .validator(tok)
  .handler(async ({ data }) => {
    const { staff, locs } = await requireStaff(data.token, { perm: 'attendance.self' });
    if (!staff.attendanceTracked) throw new ZiteError('FORBIDDEN', `نقش «${staff.roleTitle}» مشمول ثبت حضور نیست`);
    const st = await getSettings();
    const nowMs = Date.now();
    const [jy, jm] = jalaliToday();
    const mRange = jalaliMonthRange(jy, jm);
    const today = tehranIso(nowMs);
    const [allMine, shifts, assignRes, holidayRes, pointRes, recentRes] = await Promise.all([
      zite.attendanceSessions.findAll({ filters: { staffId: staff.id }, sort: [{ field: 'checkInAt', direction: 'desc' }], limit: 1000 }),
      loadShifts(),
      zite.attendanceAssignments.findAll({ filters: { active: true }, limit: 1000 }),
      zite.attendanceHolidays.findAll({ filters: { active: true }, limit: 2000 }),
      zite.attendancePoints.findAll({ limit: 500 }),
      zite.attendanceEvents.findAll({ filters: { staffId: staff.id }, sort: [{ field: 'at', direction: 'desc' }], limit: 12 }),
    ]);
    const mine = (allMine.records as unknown as SessionRow[])
      .map(s => ({ id: s.id, locationId: s.locationId ?? '', pointInId: s.pointInId ?? '', checkInAt: isoOf(s.checkInAt), checkOutAt: s.checkOutAt ? isoOf(s.checkOutAt) : null, status: s.status ?? 'open' }))
      .filter(s => s.checkInAt && tehranIso(Date.parse(s.checkInAt)) >= mRange.from && tehranIso(Date.parse(s.checkInAt)) <= mRange.to);
    const openSession = (allMine.records as unknown as SessionRow[]).find(s => !s.checkOutAt);
    const holidays = new Set(holidayRes.records.filter(h => h.active !== false && h.date && mRange.from <= h.date && h.date <= mRange.to).map(h => String(h.date)));
    const assignments = assignRes.records as unknown as Parameters<typeof shiftFor>[0];
    const shift = shiftFor(assignments, shifts, { id: staff.id, role: staff.role, customRoleId: staff.customRoleId }, today);
    const sessionsLite = mine.map(s => ({ checkInAt: s.checkInAt, checkOutAt: s.checkOutAt, status: s.status }));
    const summary = shift ? summarizeRange({ dates: mRange.days, shift, sessions: sessionsLite, holidays, today }) : summarizeNoShift({ dates: mRange.days, sessions: sessionsLite, holidays, today });
    const todayMetric = shift ? dayMetrics({ date: today, shift, sessions: sessionsLite, holiday: holidays.has(today) }) : summary.days.find(d => d.date === today);
    const pointName = new Map(pointRes.records.map(p => [p.id, p.name ?? '']));
    const recentRows = recentRes.records as unknown as EventRow[];
    const lastUndoId = recentRows.find(e => e.createdVia === 'scan' && e.status !== 'duplicate')?.id ?? '';
    const recent = recentRows.map(e => ({
      id: e.id,
      type: e.type === 'out' ? 'out' : 'in',
      at: isoOf(e.at),
      clientAt: isoOf(e.clientAt),
      status: String(e.status ?? ''),
      statusLabel: ATT_STATUS_NAMES[String(e.status ?? '')] ?? String(e.status ?? ''),
      flagLabels: flagLabels(e.flags),
      locationName: locName(locs, e.locationId),
      pointName: pointName.get(e.pointId ?? '') ?? '',
      inside: e.inside === undefined ? null : Boolean(e.inside),
      distance: e.distance != null ? Number(e.distance) : null,
      note: e.note ?? '',
      createdVia: e.createdVia ?? '',
      proofKind: e.proofKind ?? '',
      canUndo: e.id === lastUndoId && nowMs - Date.parse(isoOf(e.at)) <= ATT_UNDO_MS,
    }));
    const checkInMs = openSession ? Date.parse(isoOf(openSession.checkInAt)) : 0;
    return {
      enabled: st.attendanceEnabled,
      tracked: staff.attendanceTracked,
      settings: {
        enforce: st.attendanceEnforceGeofence,
        maxAccuracyM: st.attendanceMaxAccuracyM,
        minIntervalSec: st.attendanceMinIntervalSec,
        autoCloseHours: st.attendanceAutoCloseHours,
        lateSyncHours: st.attendanceLateSyncHours,
        proofRequired: st.attendanceProofRequired,
      },
      open: openSession
        ? {
            id: openSession.id,
            checkInAt: isoOf(openSession.checkInAt),
            locationId: openSession.locationId ?? '',
            locationName: locName(locs, openSession.locationId),
            pointName: pointName.get(openSession.pointInId ?? '') ?? '',
            elapsedMin: Math.max(0, Math.round((nowMs - checkInMs) / 60000)),
            lateMin: shift ? Math.max(0, tehranMinutes(checkInMs) - (shift.startMin + shift.graceLateMin)) : 0,
          }
        : null,
      today: {
        date: today,
        weekdayName: JALALI_DAYS[todayMetric?.weekday ?? 0],
        state: todayMetric?.state ?? 'off',
        lateMin: todayMetric?.lateMin ?? 0,
        earlyMin: todayMetric?.earlyMin ?? 0,
        workedMin: todayMetric?.workedMin ?? 0,
        noCheckout: todayMetric?.noCheckout ?? false,
      },
      recent,
      month: {
        jy,
        jm,
        label: `${MONTHS[jm - 1] ?? ''} ${fa(jy)}`,
        daysPresent: summary.daysPresent,
        daysAbsent: summary.daysAbsent,
        daysOff: summary.daysOff,
        daysHoliday: summary.daysHoliday,
        totalMin: summary.totalMin,
        lateDays: summary.lateDays,
        lateMin: summary.lateMin,
        earlyDays: summary.earlyDays,
        earlyMin: summary.earlyMin,
        noCheckoutDays: summary.noCheckoutDays,
        shiftName: shift?.name ?? '',
      },
      publicBaseUrl: pubBase(),
      serverNow: new Date(nowMs).toISOString(),
      undoMs: ATT_UNDO_MS,
      nowMinutes: tehranMinutes(nowMs),
    };
  });

export const resolveAttendanceCode = publicFn({ method: 'GET', description: 'Checks a scanned attendance code/link for the signed-in staff member before asking for the position' })
  .validator(tok.extend({ code: z.string().min(4).max(600), t: z.string().max(64).optional() }))
  .handler(async ({ data }) => {
    const { staff, locs } = await requireStaff(data.token, { perm: 'attendance.self' });
    const { st, point, code } = await resolvePointFor(staff, data.code, data.t, Date.now());
    return {
      code,
      point: { id: point.id, name: point.name ?? '', locationId: point.locationId ?? '', locationName: locName(locs, point.locationId), mode: point.mode ?? 'fixed', direction: point.direction === 'in' || point.direction === 'out' ? point.direction : 'both' },
      enabled: st.attendanceEnabled,
      tracked: staff.attendanceTracked,
      settings: { enforce: st.attendanceEnforceGeofence, maxAccuracyM: st.attendanceMaxAccuracyM, minIntervalSec: st.attendanceMinIntervalSec, proofRequired: st.attendanceProofRequired },
    };
  });

const proofShape = z.object({
  kind: z.enum(['photo', 'video']),
  data: z.string().min(40).max(12_000_000),
  durationSec: z.number().min(0).max(60).optional(),
});

export const checkAttendance = publicFn({ method: 'POST', description: 'Registers an attendance check-in/check-out scan (server decides time, geofence, duplicates and flags)' })
  .validator(
    tok.extend({
      code: z.string().min(4).max(600),
      t: z.string().max(64).optional(),
      lat: z.number().min(-90).max(90).nullable().optional(),
      lng: z.number().min(-180).max(180).nullable().optional(),
      accuracy: z.number().min(0).max(200000).nullable().optional(),
      clientAt: z.string().max(40).optional(),
      clientEventId: z.string().min(8).max(80).optional(),
      deviceId: z.string().min(4).max(120).optional(),
      note: z.string().max(300).optional(),
      proof: proofShape.optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'attendance.self' });
    return processScan(staff, {
      code: data.code,
      token: data.t,
      lat: data.lat ?? null,
      lng: data.lng ?? null,
      accuracy: data.accuracy ?? null,
      clientAt: data.clientAt,
      clientEventId: data.clientEventId,
      deviceId: data.deviceId,
      note: data.note,
      proof: data.proof ? normalizeProof(data.proof) : undefined,
    });
  });

export const undoAttendance = publicFn({ method: 'POST', description: '«اشتباه شد؟» — undoes the signed-in staff member’s own last scan within two minutes' })
  .validator(tok.extend({ eventId: z.string().optional() }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'attendance.self' });
    return undoLastAttendance(staff);
  });

// ----------------------------------------------------------------------------------------------- admin data

export const getAttendanceAdmin = publicFn({ method: 'GET', description: 'Admin attendance workspace: points, present now, shifts, assignments, holidays, devices and roles' })
  .validator(tok)
  .handler(async ({ data }) => {
    const { allowed, staff: me } = await staffWithAny(data.token, ['attendance.view', 'attendance.manage']);
    const allowedIds = allowed.map(l => l.id);
    const nowMs = Date.now();
    const [st, pointsRes, shifts, assignRes, holidayRes, deviceRes, staffList, rolesRes, fences, present] = await Promise.all([
      getSettings(),
      zite.attendancePoints.findAll({ limit: 500 }),
      loadShifts(),
      zite.attendanceAssignments.findAll({ limit: 1000 }),
      zite.attendanceHolidays.findAll({ limit: 1000 }),
      zite.staffDevices.findAll({ limit: 500 }),
      loadAttendanceStaff().then(rows => rows),
      zite.roles.findAll({ limit: 500 }),
      loadFences(),
      getPresentNow({ allowed, nowMs }),
    ]);
    const staffName = new Map(staffList.map(s => [s.id, s]));
    const customNames = new Map(rolesRes.records.filter(r => !r.deletedAt).map(r => [r.id, r.name ?? r.id]));
    const points = (pointsRes.records as unknown as PointRow[])
      .filter(p => allowedIds.includes(p.locationId ?? ''))
      .map(p => ({
        id: p.id,
        locationId: p.locationId ?? '',
        locationName: locName(allowed, p.locationId),
        name: p.name ?? '',
        code: p.code ?? '',
        mode: p.mode === 'rotating' ? 'rotating' : 'fixed',
        direction: p.direction === 'in' || p.direction === 'out' ? p.direction : 'both',
        active: p.active !== false && !p.revokedAt,
        createdAt: isoOf(p.createdAt),
        revokedAt: isoOf(p.revokedAt),
        rotatedAt: isoOf(p.rotatedAt),
        link: attendanceLink(pubBase(), p.code ?? ''),
        siteFence: fences.some(f => f.scopeType === 'site' && f.scopeId === p.locationId),
      }))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.locationName.localeCompare(b.locationName, 'fa') || a.name.localeCompare(b.name, 'fa'));
    const roleName = (roleId: string) => ROLE_NAMES[roleId as Role] ?? customNames.get(roleId) ?? roleId;
    const assignments = (assignRes.records as unknown as { id: string; staffId?: string; roleId?: string; shiftId?: string; fromDate?: string; toDate?: string; active?: boolean }[]).map(a => ({
      id: a.id,
      staffId: a.staffId ?? '',
      staffName: a.staffId ? staffName.get(a.staffId)?.name ?? '—' : '',
      roleId: a.roleId ?? '',
      roleName: a.roleId ? roleName(a.roleId) : '',
      shiftId: a.shiftId ?? '',
      fromDate: a.fromDate ?? '',
      toDate: a.toDate ?? '',
      active: a.active !== false,
    }));
    const holidays = (holidayRes.records as unknown as { id: string; date?: string; title?: string; active?: boolean }[])
      .map(h => ({ id: h.id, date: h.date ?? '', jalali: isoToJalali(h.date), title: h.title ?? '', active: h.active !== false }))
      .sort((a, b) => b.date.localeCompare(a.date));
    const allowedStaff = new Set(staffList.filter(s => s.locationIds.some(id => allowedIds.includes(id)) || s.role === 'admin' || s.role === 'viewer').map(s => s.id));
    const devices = (deviceRes.records as unknown as { id: string; staffId?: string; deviceHash?: string; firstSeenAt?: string; lastSeenAt?: string; approved?: boolean; note?: string }[])
      .filter(d => allowedStaff.has(d.staffId ?? ''))
      .map(d => ({
        id: d.id,
        staffId: d.staffId ?? '',
        staffName: staffName.get(d.staffId ?? '')?.name ?? '—',
        deviceHash: d.deviceHash ?? '',
        shortHash: (d.deviceHash ?? '').slice(0, 8),
        firstSeenAt: isoOf(d.firstSeenAt),
        lastSeenAt: isoOf(d.lastSeenAt) || isoOf(d.firstSeenAt),
        approved: d.approved === true,
        note: d.note ?? '',
      }));
    const roles = [
      ...(['admin', 'keeper', 'branch', 'viewer'] as Role[]).map(r => ({ id: r, name: ROLE_NAMES[r], tracked: BASE_ATTENDANCE_TRACKED[r] === true, base: '' })),
      ...rolesRes.records.filter(r => !r.deletedAt && r.active !== false).map(r => ({ id: r.id, name: r.name ?? '', tracked: r.attendanceTracked !== false, base: r.baseRole ?? '' })),
    ];
    return {
      now: new Date(nowMs).toISOString(),
      today: tehranIso(nowMs),
      canManage: me.permissions.includes('attendance.manage'),
      canSettings: me.permissions.includes('settings-manage'),
      publicBaseUrl: pubBase(),
      settings: {
        enabled: st.attendanceEnabled,
        enforce: st.attendanceEnforceGeofence,
        maxAccuracyM: st.attendanceMaxAccuracyM,
        minIntervalSec: st.attendanceMinIntervalSec,
        autoCloseHours: st.attendanceAutoCloseHours,
        deviceBinding: st.attendanceDeviceBinding,
        retentionDays: st.attendanceRetentionDays,
        lateSyncHours: st.attendanceLateSyncHours,
        proofRequired: st.attendanceProofRequired,
      },
      locations: allowed.map(l => ({ id: l.id, name: l.name, siteFence: fences.some(f => f.scopeType === 'site' && f.scopeId === l.id) })),
      points,
      present,
      staff: staffList.filter(s => s.tracked).map(s => ({ id: s.id, name: s.name, roleTitle: s.roleTitle, locationIds: s.locationIds })),
      roles,
      shifts,
      assignments,
      holidays,
      devices,
    };
  });

export const getAttendanceSuspicious = publicFn({ method: 'GET', description: 'Suspicious attendance events (flagged, outside, low accuracy, no GPS) for review' })
  .validator(tok.extend({ locationId: z.string().optional(), includeReviewed: z.boolean().optional() }))
  .handler(async ({ data }) => {
    const { allowed, staff: me } = await staffWithAny(data.token, ['attendance.view', 'attendance.manage']);
    const allowedIds = allowed.map(l => l.id);
    const locIds = data.locationId ? allowedIds.filter(id => id === data.locationId) : allowedIds;
    const { rows } = await zite.sql({
      query: `SELECT "id","sessionId","staffId","pointId","locationId","type","at","clientAt","lat","lng","accuracy","distance","inside","status","flags","deviceHash","note","createdVia","correctedBy","correctionReason","proofKind" FROM "attendance_events" WHERE "locationId" = ANY($1) AND ("status" IN ('flagged','outside','low_accuracy','no_gps') OR ("createdVia" = 'scan' AND "correctedBy" IS NOT NULL)) AND ($2::boolean OR "correctedBy" IS NULL) ORDER BY "at" DESC LIMIT 300`,
      params: [locIds, data.includeReviewed === true],
    });
    const [staffList, pointRes] = await Promise.all([loadAttendanceStaff(), zite.attendancePoints.findAll({ limit: 500 })]);
    const staffById = new Map(staffList.map(s => [s.id, s]));
    const pointName = new Map(pointRes.records.map(p => [p.id, p.name ?? '']));
    const items = (rows as Record<string, unknown>[]).map(r => ({
      id: String(r.id ?? ''),
      staffId: String(r.staffId ?? ''),
      staffName: staffById.get(String(r.staffId ?? ''))?.name ?? '—',
      roleTitle: staffById.get(String(r.staffId ?? ''))?.roleTitle ?? '',
      locationId: String(r.locationId ?? ''),
      locationName: locName(allowed, String(r.locationId ?? '')),
      pointName: pointName.get(String(r.pointId ?? '')) ?? '',
      type: r.type === 'out' ? 'out' : 'in',
      at: isoOf(r.at),
      clientAt: isoOf(r.clientAt),
      lat: r.lat != null ? Number(r.lat) : null,
      lng: r.lng != null ? Number(r.lng) : null,
      accuracy: r.accuracy != null ? Number(r.accuracy) : null,
      distance: r.distance != null ? Number(r.distance) : null,
      inside: r.inside === undefined || r.inside === null ? null : Boolean(r.inside),
      status: String(r.status ?? ''),
      statusLabel: ATT_STATUS_NAMES[String(r.status ?? '')] ?? String(r.status ?? ''),
      flags: parseFlags(r.flags),
      flagLabels: flagLabels(r.flags),
      note: r.note ? String(r.note) : '',
      createdVia: String(r.createdVia ?? 'scan'),
      correctedBy: r.correctedBy ? String(r.correctedBy) : '',
      reviewedBy: r.correctedBy ? staffById.get(String(r.correctedBy))?.name ?? '—' : '',
      correctionReason: r.correctionReason ? String(r.correctionReason) : '',
      proofKind: r.proofKind ? String(r.proofKind) : '',
      reviewed: Boolean(r.correctedBy),
    }));
    return { items, openCount: items.filter(i => !i.reviewed).length, canManage: me.permissions.includes('attendance.manage') };
  });

/** Returns the photo/video attached to one attendance event (for the reviewer of suspicious items). */
export const getAttendanceProof = publicFn({ method: 'GET', description: 'Returns the photo or video proof attached to an attendance event' })
  .validator(tok.extend({ eventId: z.string().min(1) }))
  .handler(async ({ data }) => {
    const { allowed } = await staffWithAny(data.token, ['attendance.view', 'attendance.manage']);
    const ev = await zite.attendanceEvents.findOne({ id: data.eventId });
    if (!ev) throw new ZiteError('NOT_FOUND', 'رویداد حضور پیدا نشد');
    if (!allowed.some(l => l.id === ev.locationId)) throw new ZiteError('FORBIDDEN', 'به این محل دسترسی ندارید');
    const rows = (await zite.attendanceProofs.findAll({ filters: { eventId: ev.id }, limit: 5 })).records;
    const p = rows[0];
    const stored = p ? await readMedia(p) : null;
    if (!p || !stored) throw new ZiteError('NOT_FOUND', 'عکس یا فیلم این رویداد پیدا نشد یا پس از مدت نگهداری پاک شده است');
    const mimeType = p.mimeType ?? stored.mimeType;
    return {
      id: p.id,
      eventId: ev.id,
      kind: p.kind === 'video' ? 'video' : 'photo',
      mimeType,
      size: p.size != null ? Number(p.size) : stored.bytes.length,
      durationSec: p.durationSec != null ? Number(p.durationSec) : null,
      data: p.data ?? `data:${mimeType};base64,${stored.bytes.toString('base64')}`,
      createdAt: isoOf(p.createdAt),
    };
  });

export const getAttendanceReport = publicFn({ method: 'GET', description: 'Attendance report for a date range: per-person day totals (late, early leave, no checkout, absence), site and role comparison' })
  .validator(tok.extend({ from: isoDate, to: isoDate, locationId: z.string().optional(), staffId: z.string().optional() }))
  .handler(async ({ data }) => {
    const { allowed, staff: me } = await staffWithAny(data.token, ['attendance.view', 'attendance.manage']);
    if (data.from > data.to) throw new ZiteError('BAD_REQUEST', 'تاریخ شروع باید قبل از پایان باشد');
    if (data.locationId && !allowed.some(l => l.id === data.locationId)) throw new ZiteError('FORBIDDEN', 'به این محل دسترسی ندارید');
    const rep = await computeAttendanceReport({ allowed, from: data.from, to: data.to, locationId: data.locationId || undefined, staffId: data.staffId || undefined });
    return { ...rep, canManage: me.permissions.includes('attendance.manage') };
  });

export const getAttendanceDisplay = publicFn({ method: 'GET', description: 'Current QR payload of one attendance point for the rotating display page' })
  .validator(tok.extend({ id: z.string().min(1) }))
  .handler(async ({ data }) => {
    const { allowed } = await staffWithAny(data.token, ['attendance.view', 'attendance.manage']);
    const point = (await zite.attendancePoints.findOne({ id: data.id })) as PointRow | undefined;
    if (!point) throw new ZiteError('NOT_FOUND', 'نقطهٔ حضور پیدا نشد');
    if (!allowed.some(l => l.id === point.locationId)) throw new ZiteError('FORBIDDEN', 'به این محل دسترسی ندارید');
    if (point.revokedAt || point.active === false) throw new ZiteError('BAD_REQUEST', 'این نقطه غیرفعال شده است');
    const nowMs = Date.now();
    const slot = rotatingSlot(nowMs, ATT_ROTATE_SEC);
    const token = point.mode === 'rotating' ? await rotatingToken(point.rotatingSecret ?? '', slot) : '';
    const raw = attendanceRawPayload(point.code ?? '', token || undefined);
    const link = attendanceLink(pubBase(), point.code ?? '', token || undefined);
    return {
      id: point.id,
      name: point.name ?? '',
      code: point.code ?? '',
      mode: point.mode === 'rotating' ? 'rotating' : 'fixed',
      direction: point.direction === 'in' || point.direction === 'out' ? point.direction : 'both',
      locationName: locName(allowed, point.locationId),
      raw,
      link,
      token,
      stepSec: ATT_ROTATE_SEC,
      startsAt: slot * ATT_ROTATE_SEC * 1000,
      expiresAt: (slot + 1) * ATT_ROTATE_SEC * 1000,
      serverNow: nowMs,
      publicBaseUrl: pubBase(),
    };
  });

/** Turns the attendance system on or off right away — the master switch saves on every flip, no separate save button. */
export const setAttendanceEnabled = publicFn({ method: 'POST', description: 'Turns the attendance system on or off immediately (admin with settings-manage)' })
  .validator(tok.extend({ enabled: z.boolean() }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'settings-manage', roles: ['admin'] });
    const before = await getSettings();
    const changed = before.attendanceEnabled !== data.enabled;
    if (changed) {
      await saveSettings({ ...before, attendanceEnabled: data.enabled });
      await logEvent(staff, { type: 'admin', summary: `سامانهٔ حضور و غیاب ${data.enabled ? 'روشن' : 'خاموش'} شد` });
    }
    return { ok: true as const, enabled: data.enabled, changed };
  });

export const runAttendanceMaintenance = publicFn({ method: 'POST', description: 'Runs attendance maintenance now: auto-close stale open sessions and purge raw coordinates older than the retention window' })
  .validator(tok)
  .handler(async ({ data }) => {
    await manager(data.token);
    const nowMs = Date.now();
    const closed = await closeStaleSessions(nowMs);
    const purged = await cleanupAttendanceRetention(nowMs);
    return { ok: true as const, at: new Date(nowMs).toISOString(), closed: closed.closed, purged: purged.purged, purgedProofs: purged.purgedProofs };
  });

// ----------------------------------------------------------------------------------------------- points & posters

export const saveAttendancePoint = publicFn({ method: 'POST', description: 'Creates or edits an attendance point (site, name, fixed/rotating QR, general/enter/exit QR)' })
  .validator(tok.extend({ id: z.string().optional(), locationId: z.string().min(1), name: z.string().min(2).max(60), mode: z.enum(['fixed', 'rotating']).optional(), direction: z.enum(['both', 'in', 'out']).optional() }))
  .handler(async ({ data }) => {
    const { allowed, locs, staff: me } = await manager(data.token);
    const allowedIds = allowed.map(l => l.id);
    if (!allowedIds.includes(data.locationId)) throw new ZiteError('FORBIDDEN', 'به این محل دسترسی ندارید');
    const name = data.name.trim();
    const mode = data.mode === 'rotating' ? 'rotating' : 'fixed';
    const direction = data.direction === 'in' || data.direction === 'out' ? data.direction : 'both';
    const dirLabel = ATT_DIRECTION_NAMES[direction] ?? direction;
    const lname = locName(locs, data.locationId);
    if (data.id) {
      const p = (await zite.attendancePoints.findOne({ id: data.id })) as PointRow | undefined;
      if (!p) throw new ZiteError('NOT_FOUND', 'نقطهٔ حضور پیدا نشد');
      if (!allowedIds.includes(p.locationId ?? '')) throw new ZiteError('FORBIDDEN', 'به این محل دسترسی ندارید');
      const rec: Record<string, unknown> = { name, locationId: data.locationId, mode, direction };
      if (mode === 'rotating' && !p.rotatingSecret) rec.rotatingSecret = randomToken();
      await zite.attendancePoints.update({ id: p.id, record: rec });
      await logEvent(me, { type: 'attendance', summary: `ویرایش نقطهٔ حضور «${name}» در ${lname} (${ATT_DIRECTION_NAMES[p.direction ?? 'both'] ?? 'ورود و خروج'} ← ${dirLabel})`, locationId: data.locationId });
      return { ok: true, id: p.id, code: p.code ?? '', link: attendanceLink(pubBase(), p.code ?? '') };
    }
    const code = randomAttendanceCode();
    const created = await zite.attendancePoints.create({ record: { locationId: data.locationId, name, code, mode, direction, rotatingSecret: mode === 'rotating' ? randomToken() : null, active: true } });
    await logEvent(me, { type: 'attendance', summary: `ساخت نقطهٔ حضور «${name}» در ${lname} (کد ${code} · ${dirLabel})`, locationId: data.locationId });
    return { ok: true, id: created.id, code, link: attendanceLink(pubBase(), code) };
  });

export const rotateAttendancePoint = publicFn({ method: 'POST', description: 'Rotates the code of an attendance point; posters with the old code become invalid' })
  .validator(tok.extend({ id: z.string().min(1) }))
  .handler(async ({ data }) => {
    const { allowed, locs, staff: me } = await manager(data.token);
    const p = (await zite.attendancePoints.findOne({ id: data.id })) as PointRow | undefined;
    if (!p) throw new ZiteError('NOT_FOUND', 'نقطهٔ حضور پیدا نشد');
    if (!allowed.some(l => l.id === p.locationId)) throw new ZiteError('FORBIDDEN', 'به این محل دسترسی ندارید');
    const code = randomAttendanceCode();
    const rec: Record<string, unknown> = { code, rotatedAt: new Date().toISOString() };
    if (p.mode === 'rotating') rec.rotatingSecret = randomToken();
    await zite.attendancePoints.update({ id: p.id, record: rec });
    await logEvent(me, { type: 'attendance', summary: `چرخش کد نقطهٔ حضور «${p.name ?? ''}» در ${locName(locs, p.locationId)}؛ پوسترهای قبلی باطل شد`, locationId: p.locationId });
    return { ok: true, code, link: attendanceLink(pubBase(), code) };
  });

export const setAttendancePointActive = publicFn({ method: 'POST', description: 'Deactivates or re-activates an attendance point (never deletes it)' })
  .validator(tok.extend({ id: z.string().min(1), active: z.boolean() }))
  .handler(async ({ data }) => {
    const { allowed, locs, staff: me } = await manager(data.token);
    const p = (await zite.attendancePoints.findOne({ id: data.id })) as PointRow | undefined;
    if (!p) throw new ZiteError('NOT_FOUND', 'نقطهٔ حضور پیدا نشد');
    if (!allowed.some(l => l.id === p.locationId)) throw new ZiteError('FORBIDDEN', 'به این محل دسترسی ندارید');
    await zite.attendancePoints.update({ id: p.id, record: data.active ? { active: true, revokedAt: null } : { active: false, revokedAt: new Date().toISOString() } });
    await logEvent(me, { type: 'attendance', summary: `${data.active ? 'فعال‌سازی' : 'غیرفعال‌سازی'} نقطهٔ حضور «${p.name ?? ''}» در ${locName(locs, p.locationId)}`, locationId: p.locationId });
    return { ok: true };
  });

// ----------------------------------------------------------------------------------------------- shifts & holidays

export const saveAttendanceShift = publicFn({ method: 'POST', description: 'Creates or edits a shift (start/end minutes, grace, Jalali weekdays, optional site)' })
  .validator(
    tok.extend({
      id: z.string().optional(),
      name: z.string().min(2).max(60),
      startMin: z.number().int().min(0).max(1439),
      endMin: z.number().int().min(0).max(1439),
      graceLateMin: z.number().int().min(0).max(240),
      graceEarlyMin: z.number().int().min(0).max(240),
      days: z.array(z.number().int().min(0).max(6)).min(1),
      locationId: z.string().optional(),
      active: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { allowed, locs, staff: me } = await manager(data.token);
    const locId = data.locationId && allowed.some(l => l.id === data.locationId) ? data.locationId : '';
    const name = data.name.trim();
    const days = JSON.stringify([...new Set(data.days)].sort());
    const label = `${minuteLabel(data.startMin)}–${minuteLabel(data.endMin)}`;
    if (data.id) {
      const s = await zite.attendanceShifts.findOne({ id: data.id });
      if (!s || s.deletedAt) throw new ZiteError('NOT_FOUND', 'شیفت پیدا نشد');
      await zite.attendanceShifts.update({ id: s.id, record: { name, startMin: data.startMin, endMin: data.endMin, graceLateMin: data.graceLateMin, graceEarlyMin: data.graceEarlyMin, days, locationId: locId || null, active: data.active !== false } });
      await logEvent(me, { type: 'attendance', summary: `ویرایش شیفت «${name}» (${label})${locId ? ` · ${locName(locs, locId)}` : ''}`, locationId: locId || undefined });
      return { ok: true, id: s.id };
    }
    const created = await zite.attendanceShifts.create({ record: { name, startMin: data.startMin, endMin: data.endMin, graceLateMin: data.graceLateMin, graceEarlyMin: data.graceEarlyMin, days, locationId: locId || null, active: data.active !== false } });
    await logEvent(me, { type: 'attendance', summary: `ساخت شیفت «${name}» (${label})${locId ? ` · ${locName(locs, locId)}` : ''}`, locationId: locId || undefined });
    return { ok: true, id: created.id };
  });

export const deleteAttendanceShift = publicFn({ method: 'POST', description: 'Deactivates a shift (soft delete; assignments stay in history)' })
  .validator(tok.extend({ id: z.string().min(1) }))
  .handler(async ({ data }) => {
    const { restrictLoc, staff: me } = await managerWithLocScope(data.token);
    const s = await zite.attendanceShifts.findOne({ id: data.id });
    if (!s || s.deletedAt) throw new ZiteError('NOT_FOUND', 'شیفت پیدا نشد');
    if (s.locationId) restrictLoc(s.locationId);
    await zite.attendanceShifts.update({ id: s.id, record: { active: false, deletedAt: new Date().toISOString() } });
    await logEvent(me, { type: 'attendance', summary: `غیرفعال‌سازی شیفت «${s.name ?? ''}» (حذف فیزیکی انجام نشد)`, locationId: s.locationId ?? undefined });
    return { ok: true };
  });

export const saveAttendanceAssignment = publicFn({ method: 'POST', description: 'Assigns a shift to one staff member or to a role (optional date window)' })
  .validator(tok.extend({ id: z.string().optional(), staffId: z.string().optional(), roleId: z.string().optional(), shiftId: z.string().min(1), fromDate: isoDateOpt, toDate: isoDateOpt, active: z.boolean().optional() }))
  .handler(async ({ data }) => {
    const { allowed, staff: me } = await manager(data.token);
    const staffId = data.staffId || '';
    const roleId = data.roleId || '';
    if ((staffId && roleId) || (!staffId && !roleId)) throw new ZiteError('BAD_REQUEST', 'یا کاربر و یا نقش را انتخاب کنید (فقط یکی)');
    const shift = await zite.attendanceShifts.findOne({ id: data.shiftId });
    if (!shift || shift.deletedAt || shift.active === false) throw new ZiteError('BAD_REQUEST', 'شیفت انتخاب‌شده معتبر نیست');
    if (shift.locationId && !allowed.some(l => l.id === shift.locationId)) throw new ZiteError('FORBIDDEN', 'به محل این شیفت دسترسی ندارید');
    const fromDate = data.fromDate || '';
    const toDate = data.toDate || '';
    if (fromDate && toDate && fromDate > toDate) throw new ZiteError('BAD_REQUEST', 'تاریخ شروع نباید بعد از پایان باشد');
    const staffList = await loadAttendanceStaff();
    let who = '';
    if (staffId) {
      const person = staffList.find(s => s.id === staffId);
      if (!person) throw new ZiteError('NOT_FOUND', 'کاربر پیدا نشد');
      who = person.name;
    } else {
      const custom = await zite.roles.findOne({ id: roleId });
      who = ROLE_NAMES[roleId as Role] ?? custom?.name ?? roleId;
    }
    const record = { staffId: staffId || null, roleId: roleId || null, shiftId: data.shiftId, fromDate: fromDate || null, toDate: toDate || null, active: data.active !== false };
    if (data.id) {
      const a = await zite.attendanceAssignments.findOne({ id: data.id });
      if (!a) throw new ZiteError('NOT_FOUND', 'تخصیص پیدا نشد');
      await zite.attendanceAssignments.update({ id: a.id, record });
    } else {
      await zite.attendanceAssignments.create({ record });
    }
    await logEvent(me, { type: 'attendance', summary: `${data.id ? 'ویرایش' : 'تخصیص'} شیفت «${shift.name ?? ''}» به ${who}${fromDate || toDate ? ` (${fromDate ? isoToJalali(fromDate) : 'از ابتدا'} تا ${toDate ? isoToJalali(toDate) : 'نامحدود'})` : ''}`, locationId: shift.locationId ?? undefined });
    return { ok: true };
  });

export const removeAttendanceAssignment = publicFn({ method: 'POST', description: 'Ends a shift assignment (soft: active=false)' })
  .validator(tok.extend({ id: z.string().min(1) }))
  .handler(async ({ data }) => {
    const { staff: me } = await manager(data.token);
    const a = await zite.attendanceAssignments.findOne({ id: data.id });
    if (!a) throw new ZiteError('NOT_FOUND', 'تخصیص پیدا نشد');
    await zite.attendanceAssignments.update({ id: a.id, record: { active: false } });
    await logEvent(me, { type: 'attendance', summary: 'پایان تخصیص شیفت (غیرفعال شد؛ رکورد حفظ شد)' });
    return { ok: true };
  });

export const saveAttendanceHoliday = publicFn({ method: 'POST', description: 'Adds or re-activates a holiday date (Jalali calendar is computed from the ISO date)' })
  .validator(tok.extend({ date: isoDate, title: z.string().min(2).max(80) }))
  .handler(async ({ data }) => {
    const { staff: me } = await manager(data.token);
    if (!isoDateRange(data.date, data.date).length) throw new ZiteError('BAD_REQUEST', 'تاریخ نامعتبر است');
    const title = data.title.trim();
    const existing = await zite.attendanceHolidays.findOne({ filters: { date: data.date } });
    if (existing) await zite.attendanceHolidays.update({ id: existing.id, record: { title, active: true } });
    else await zite.attendanceHolidays.create({ record: { date: data.date, title, active: true } });
    await logEvent(me, { type: 'attendance', summary: `${existing ? 'ویرایش' : 'ثبت'} تعطیلی ${isoToJalali(data.date)} — ${title}` });
    return { ok: true };
  });

export const removeAttendanceHoliday = publicFn({ method: 'POST', description: 'Removes a holiday from the calendar (soft: active=false)' })
  .validator(tok.extend({ id: z.string().min(1) }))
  .handler(async ({ data }) => {
    const { staff: me } = await manager(data.token);
    const h = await zite.attendanceHolidays.findOne({ id: data.id });
    if (!h) throw new ZiteError('NOT_FOUND', 'تعطیلی پیدا نشد');
    await zite.attendanceHolidays.update({ id: h.id, record: { active: false } });
    await logEvent(me, { type: 'attendance', summary: `حذف تعطیلی ${isoToJalali(h.date ?? '')} — ${h.title ?? ''} (غیرفعال شد)` });
    return { ok: true };
  });

// ----------------------------------------------------------------------------------------------- review & devices

export const approveStaffDevice = publicFn({ method: 'POST', description: 'Approves or revokes a staff attendance device (new devices are flagged until approved)' })
  .validator(tok.extend({ id: z.string().min(1), approved: z.boolean() }))
  .handler(async ({ data }) => {
    const { staff: me } = await manager(data.token);
    const d = await zite.staffDevices.findOne({ id: data.id });
    if (!d) throw new ZiteError('NOT_FOUND', 'دستگاه پیدا نشد');
    const person = await zite.staff.findOne({ id: d.staffId ?? '' });
    await zite.staffDevices.update({ id: d.id, record: { approved: data.approved, note: data.approved ? 'تأیید مدیر' : 'لغو تأیید مدیر' } });
    await logEvent(me, { type: 'attendance', summary: `${data.approved ? 'تأیید' : 'لغو تأیید'} دستگاه حضور ${person?.name ?? ''} (${String(d.deviceHash ?? '').slice(0, 8)})` });
    return { ok: true };
  });

export const reviewAttendanceEvent = publicFn({ method: 'POST', description: 'Approves or rejects a suspicious attendance event with an optional note; the original row is never deleted' })
  .validator(tok.extend({ id: z.string().min(1), action: z.enum(['approve', 'reject']), note: z.string().max(300).optional() }))
  .handler(async ({ data }) => {
    const { allowed, staff: me } = await manager(data.token);
    const ev = (await zite.attendanceEvents.findOne({ id: data.id })) as EventRow | undefined;
    if (!ev) throw new ZiteError('NOT_FOUND', 'رویداد پیدا نشد');
    if (!allowed.some(l => l.id === ev.locationId)) throw new ZiteError('FORBIDDEN', 'به این محل دسترسی ندارید');
    if (ev.correctedBy) throw new ZiteError('CONFLICT', 'این مورد قبلاً بررسی شده است');
    const note = data.note?.trim() ?? '';
    if (data.action === 'reject' && note.length < 2) throw new ZiteError('BAD_REQUEST', 'برای رد مورد مشکوک، یادداشت دلیل لازم است');
    const flags = parseFlags(ev.flags);
    let status = String(ev.status ?? 'flagged');
    if (data.action === 'approve') {
      status = flags.includes('outside') ? 'outside' : flags.includes('no_gps') ? 'no_gps' : flags.includes('low_accuracy') ? 'low_accuracy' : 'ok';
      if (ev.deviceHash && flags.includes('new_device')) {
        const dev = await zite.staffDevices.findOne({ filters: { staffId: ev.staffId ?? '', deviceHash: ev.deviceHash } });
        if (dev) await zite.staffDevices.update({ id: dev.id, record: { approved: true, note: 'تأیید همراه با بررسی مورد مشکوک' } });
      }
    } else {
      status = 'flagged';
      flags.push('rejected');
    }
    await zite.attendanceEvents.update({
      id: ev.id,
      record: { status, flags: JSON.stringify([...new Set(flags)]), correctedBy: me.id, correctionReason: `${data.action === 'approve' ? 'تأیید مدیر' : 'رد مدیر'}${note ? `: ${note}` : ''}` },
    });
    const person = await zite.staff.findOne({ id: ev.staffId ?? '' });
    const labelText = [...new Set(flagLabels(ev.flags).concat(data.action === 'reject' ? ['ردشده'] : []))].join('، ');
    await logEvent(me, { type: 'attendance', summary: `${data.action === 'approve' ? 'تأیید' : 'رد'} مورد مشکوک حضور — ${person?.name ?? ''}${labelText ? ` · ${labelText}` : ''}${note ? ` · یادداشت: ${note}` : ''}`, locationId: ev.locationId });
    return { ok: true, status };
  });

// ----------------------------------------------------------------------------------------------- manual correction

export const saveManualAttendance = publicFn({ method: 'POST', description: 'Manual attendance entry/correction by a manager with a mandatory reason (audit-logged; original rows are kept)' })
  .validator(
    tok.extend({
      staffId: z.string().min(1),
      locationId: z.string().min(1),
      date: isoDate,
      inTime: hhmm,
      outTime: hhmmOpt,
      reason: z.string().min(3).max(300),
      sessionId: z.string().optional(),
      note: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { allowed, locs, staff: me } = await manager(data.token);
    const allowedIds = allowed.map(l => l.id);
    if (!allowedIds.includes(data.locationId)) throw new ZiteError('FORBIDDEN', 'به این محل دسترسی ندارید');
    if (!isoDateRange(data.date, data.date).length) throw new ZiteError('BAD_REQUEST', 'تاریخ نامعتبر است');
    const staffList = await loadAttendanceStaff();
    const person = staffList.find(s => s.id === data.staffId);
    if (!person) throw new ZiteError('NOT_FOUND', 'کارمند پیدا نشد');
    if (!person.tracked) throw new ZiteError('BAD_REQUEST', 'این کاربر مشمول حضور و غیاب نیست');
    const inIso = tehranDateTimeIso(data.date, data.inTime);
    if (!inIso) throw new ZiteError('BAD_REQUEST', 'ساعت ورود نامعتبر است');
    const outIso = data.outTime ? tehranDateTimeIso(data.date, data.outTime) : null;
    if (data.outTime && !outIso) throw new ZiteError('BAD_REQUEST', 'ساعت خروج نامعتبر است');
    if (outIso && Date.parse(outIso) <= Date.parse(inIso)) throw new ZiteError('BAD_REQUEST', 'ساعت خروج باید بعد از ورود باشد');
    const reason = data.reason.trim();
    const note = data.note?.trim() || reason;
    const lname = locName(locs, data.locationId);

    if (data.sessionId) {
      const s = (await zite.attendanceSessions.findOne({ id: data.sessionId })) as SessionRow | undefined;
      if (!s) throw new ZiteError('NOT_FOUND', 'نشست پیدا نشد');
      if (s.staffId !== data.staffId) throw new ZiteError('BAD_REQUEST', 'این نشست به کاربر دیگری تعلق دارد');
      if (!allowedIds.includes(s.locationId ?? '')) throw new ZiteError('FORBIDDEN', 'به این محل دسترسی ندارید');
      if (!outIso) throw new ZiteError('BAD_REQUEST', 'برای اصلاح نشست، ساعت خروج لازم است');
      const durationMin = Math.round((Date.parse(outIso) - Date.parse(inIso)) / 60000);
      const prevIn = minuteLabel(tehranMinutes(Date.parse(isoOf(s.checkInAt))));
      const prevOut = s.checkOutAt ? minuteLabel(tehranMinutes(Date.parse(isoOf(s.checkOutAt)))) : 'بدون خروج';
      const flags = [...new Set([...parseFlags(s.flags), 'manual'])];
      await zite.attendanceSessions.update({ id: s.id, record: { checkInAt: inIso, checkOutAt: outIso, durationMin, status: 'manual', flags: JSON.stringify(flags) } });
      await logEvent(me, { type: 'attendance', summary: `اصلاح دستی حضور ${person.name} · ${isoToJalali(data.date)} ${data.inTime}–${data.outTime} (قبلاً ${prevIn}–${prevOut}) · دلیل: ${reason}`, locationId: s.locationId });
      return { ok: true, sessionId: s.id };
    }

    const open = await zite.attendanceSessions.findOne({ filters: { staffId: data.staffId, checkOutAt: null } });
    if (open && !outIso) throw new ZiteError('CONFLICT', 'این کاربر هم‌اکنون حضور باز دارد؛ ابتدا خروج یا اصلاح نشست باز انجام شود');
    const nowIso = new Date().toISOString();
    let sessionId = '';
    try {
      sessionId = await zite.transaction(async () => {
        const s = await zite.attendanceSessions.create({
          record: { staffId: data.staffId, locationId: data.locationId, checkInAt: inIso, checkOutAt: outIso, durationMin: outIso ? Math.round((Date.parse(outIso) - Date.parse(inIso)) / 60000) : null, status: outIso ? 'manual' : 'open', flags: JSON.stringify(['manual', 'manual_entry']) },
        });
        await zite.attendanceEvents.create({
          record: { sessionId: s.id, staffId: data.staffId, locationId: data.locationId, type: 'in', at: inIso, clientAt: nowIso, status: 'manual', flags: JSON.stringify(['manual', 'manual_entry']), note, createdVia: 'manual', correctedBy: me.id, correctionReason: reason },
        });
        if (outIso) {
          await zite.attendanceEvents.create({
            record: { sessionId: s.id, staffId: data.staffId, locationId: data.locationId, type: 'out', at: outIso, clientAt: nowIso, status: 'manual', flags: JSON.stringify(['manual', 'manual_entry']), note, createdVia: 'manual', correctedBy: me.id, correctionReason: reason },
          });
        }
        return s.id;
      });
    } catch (e) {
      const err = e as { code?: string; message?: string };
      if (err?.code === '23505' || /duplicate key|unique constraint/i.test(err?.message ?? '')) throw new ZiteError('CONFLICT', 'این کاربر هم‌اکنون حضور باز دارد');
      throw e;
    }
    await logEvent(me, { type: 'attendance', summary: `ثبت دستی حضور ${person.name} · ${isoToJalali(data.date)} ${data.inTime}${data.outTime ? `–${data.outTime}` : ' (بدون خروج)'} · ${lname} · دلیل: ${reason}`, locationId: data.locationId });
    return { ok: true, sessionId };
  });

export const getAttendanceOverview = publicFn({ method: 'GET', description: 'Small attendance counters for the home dashboard: present right now and suspicious events waiting for review' })
  .validator(tok)
  .handler(async ({ data }) => {
    const { allowed, staff: me } = await staffWithAny(data.token, ['attendance.view', 'attendance.manage']);
    const allowedIds = allowed.map(l => l.id);
    const [st, present, susp] = await Promise.all([
      getSettings(),
      getPresentNow({ allowed, nowMs: Date.now() }),
      zite.sql({
        query: `SELECT COUNT(*)::int AS n FROM "attendance_events" WHERE "locationId" = ANY($1) AND "status" IN ('flagged','outside','low_accuracy','no_gps') AND "correctedBy" IS NULL`,
        params: [allowedIds],
      }),
    ]);
    const n = Number((susp.rows[0] as { n?: number } | undefined)?.n ?? 0);
    return { enabled: st.attendanceEnabled, present: present.count, suspicious: n, canManage: me.permissions.includes('attendance.manage') };
  });

// ----------------------------------------------------------------------------------------------- helpers

/** manager + a guard that rejects locations outside the allowed list (for records that carry their own site). */
async function managerWithLocScope(token: string) {
  const ctx = await manager(token);
  const allowedIds = ctx.allowed.map(l => l.id);
  return {
    ...ctx,
    restrictLoc: (locId: string) => {
      if (!allowedIds.includes(locId)) throw new ZiteError('FORBIDDEN', 'به این محل دسترسی ندارید');
    },
  };
}
