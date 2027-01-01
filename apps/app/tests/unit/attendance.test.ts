/**
 * Section H — pure attendance rules: payload parsing, rotating QR tokens, geofence evaluation,
 * duplicate/late-sync/impossible-travel detection, Jalali shift day metrics and summaries.
 */
import { describe, expect, it } from 'vitest';
import {
  ATT_UNDO_MS,
  JALALI_DAYS,
  acceptedStatus,
  attendanceLink,
  attendanceRawPayload,
  classifyClientTime,
  dayMetrics,
  deviceHashOf,
  durationFa,
  evaluateAttendancePosition,
  hmacHex,
  isAttendancePayload,
  isDuplicateScan,
  isImpossibleJump,
  isNewDevice,
  isoDateRange,
  jalaliMonthRange,
  jalaliWeekday,
  minuteLabel,
  needsReview,
  parseAttendancePayload,
  parseShiftDays,
  randomAttendanceCode,
  rotatingSlot,
  rotatingSlots,
  rotatingToken,
  summarizeNoShift,
  summarizeRange,
  tehranIso,
  tehranMinutes,
  verifyRotatingToken,
  type ShiftLite,
} from '../../src/lib/attendance';
import type { Fence } from '../../src/lib/geo';

const SITE = 'site-1';
const FENCES: Fence[] = [{ id: 'f1', scopeType: 'site', scopeId: SITE, lat: 35.69, lng: 51.39, radiusM: 100, active: true }];
const SCOPE = ['branch'];
const INSIDE = { lat: 35.6905, lng: 51.3905, accuracy: 12 };
const OUTSIDE = { lat: 35.6, lng: 51.3, accuracy: 12 };

describe('attendance payloads', () => {
  it('creates AT- codes with 16 unambiguous characters', () => {
    const codes = new Set<string>();
    for (let i = 0; i < 30; i++) codes.add(randomAttendanceCode());
    expect(codes.size).toBe(30);
    for (const c of codes) {
      expect(c).toMatch(/^AT-[A-Z2-9]{16}$/);
      expect(c).not.toMatch(/[O01IL]/);
    }
  });

  it('parses raw codes, typed rotating codes and links', () => {
    expect(parseAttendancePayload('AT-ABCDEFGH23456789')).toEqual({ code: 'AT-ABCDEFGH23456789' });
    expect(parseAttendancePayload('at-abcdefgh23456789')).toEqual({ code: 'AT-ABCDEFGH23456789' });
    expect(parseAttendancePayload('  AT-ABCDEFGH23456789  ')).toEqual({ code: 'AT-ABCDEFGH23456789' });
    expect(parseAttendancePayload('AT-ABCDEFGH23456789.ab12cd34')).toEqual({ code: 'AT-ABCDEFGH23456789', token: 'ab12cd34' });
    expect(parseAttendancePayload('/a/AT-ABCDEFGH23456789')).toEqual({ code: 'AT-ABCDEFGH23456789' });
    expect(parseAttendancePayload('https://lms.example.ir/a/AT-ABCDEFGH23456789?t=1a2b3c4d')).toEqual({ code: 'AT-ABCDEFGH23456789', token: '1a2b3c4d' });
    expect(parseAttendancePayload('https://lms.example.ir/a/AT-ABCDEFGH23456789')).toEqual({ code: 'AT-ABCDEFGH23456789' });
    expect(parseAttendancePayload('PK-ABCDEFGH23456789')).toBeNull();
    expect(parseAttendancePayload('AT-12')).toBeNull();
    expect(parseAttendancePayload('')).toBeNull();
    expect(parseAttendancePayload(null)).toBeNull();
    expect(isAttendancePayload('AT-ABCDEFGH23456789')).toBe(true);
    expect(isAttendancePayload('P-123')).toBe(false);
  });

  it('builds the printed link and the raw in-app payload', () => {
    expect(attendanceLink('https://lms.example.ir/', 'AT-ABCDEFGH23456789')).toBe('https://lms.example.ir/a/AT-ABCDEFGH23456789');
    expect(attendanceLink('https://lms.example.ir', 'AT-ABCDEFGH23456789', 'tok12345')).toBe('https://lms.example.ir/a/AT-ABCDEFGH23456789?t=tok12345');
    expect(attendanceRawPayload('AT-ABCDEFGH23456789')).toBe('AT-ABCDEFGH23456789');
    expect(attendanceRawPayload('AT-ABCDEFGH23456789', 'tok12345')).toBe('AT-ABCDEFGH23456789.tok12345');
  });
});

describe('rotating QR tokens', () => {
  const secret = 'test-only-secret';
  const now = Date.parse('2026-12-28T10:00:05Z');

  it('accepts the current slot and one slot on each side, rejects older/future slots and wrong secrets', async () => {
    const slot = rotatingSlot(now, 30);
    expect(rotatingSlots(now, 30)).toEqual([slot - 1, slot, slot + 1]);
    const cur = await rotatingToken(secret, slot);
    const prev = await rotatingToken(secret, slot - 1);
    const next = await rotatingToken(secret, slot + 1);
    const old = await rotatingToken(secret, slot - 2);
    expect(cur).toMatch(/^[0-9a-f]{8}$/);
    expect(await verifyRotatingToken(secret, cur, now)).toBe(true);
    expect(await verifyRotatingToken(secret, prev, now)).toBe(true);
    expect(await verifyRotatingToken(secret, next, now)).toBe(true);
    expect(await verifyRotatingToken(secret, old, now)).toBe(false);
    expect(await verifyRotatingToken('other-secret', cur, now)).toBe(false);
    expect(await verifyRotatingToken(secret, undefined, now)).toBe(false);
    expect(await verifyRotatingToken(secret, '', now)).toBe(false);
  });

  it('hmacHex is deterministic and 256-bit hex', async () => {
    const a = await hmacHex('k', 'm');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await hmacHex('k', 'm')).toBe(a);
    expect(await hmacHex('k', 'm2')).not.toBe(a);
  });
});

describe('position evaluation (server side)', () => {
  const base = { fences: FENCES, scope: SCOPE, locationId: SITE, maxAccuracyM: 100 };

  it('inside with good accuracy in enforce mode is accepted', () => {
    const r = evaluateAttendancePosition({ ...base, enforce: true, pos: INSIDE });
    expect(r.status).toBe('ok');
    expect(r.reject).toBe(false);
    expect(r.inside).toBe(true);
    expect(r.hasFix).toBe(true);
    expect(r.flags).toEqual([]);
    expect(r.distance).toBeLessThan(100);
  });

  it('outside is rejected with a Persian distance message in enforce mode', () => {
    const r = evaluateAttendancePosition({ ...base, enforce: true, pos: OUTSIDE });
    expect(r.status).toBe('outside');
    expect(r.reject).toBe(true);
    expect(r.inside).toBe(false);
    expect(r.flags).toContain('outside');
    expect(r.message).toContain('خارج از محدودهٔ مجاز');
    expect(r.message).toContain('ثبت حضور رد شد');
    expect(r.message).toContain('متر');
  });

  it('outside in record-only mode is accepted with an outside flag', () => {
    const r = evaluateAttendancePosition({ ...base, enforce: false, pos: OUTSIDE });
    expect(r.status).toBe('outside');
    expect(r.reject).toBe(false);
    expect(r.flags).toEqual(['outside']);
    expect(r.message).toBeUndefined();
  });

  it('low accuracy is rejected in enforce mode and flagged in record-only mode', () => {
    const pos = { ...INSIDE, accuracy: 250 };
    const enforced = evaluateAttendancePosition({ ...base, enforce: true, pos });
    expect(enforced.status).toBe('low_accuracy');
    expect(enforced.reject).toBe(true);
    expect(enforced.message).toContain('دقت موقعیت');
    const recorded = evaluateAttendancePosition({ ...base, enforce: false, pos });
    expect(recorded.reject).toBe(false);
    expect(recorded.status).toBe('low_accuracy');
    expect(recorded.flags).toEqual(['low_accuracy']);
  });

  it('missing position is no_gps (reject or record-only)', () => {
    const pos = { lat: null, lng: null, accuracy: 10 };
    const enforced = evaluateAttendancePosition({ ...base, enforce: true, pos });
    expect(enforced.status).toBe('no_gps');
    expect(enforced.reject).toBe(true);
    expect(enforced.message).toContain('موقعیت مکانی در دسترس نیست');
    const recorded = evaluateAttendancePosition({ ...base, enforce: false, pos });
    expect(recorded.reject).toBe(false);
    expect(recorded.flags).toEqual(['no_gps']);
    expect(recorded.inside).toBeNull();
  });

  it('accuracy of exactly 0 is flagged as suspicious', () => {
    const r = evaluateAttendancePosition({ ...base, enforce: true, pos: { ...INSIDE, accuracy: 0 } });
    expect(r.reject).toBe(false);
    expect(r.status).toBe('ok');
    expect(r.flags).toContain('suspicious_accuracy');
    expect(acceptedStatus(r.flags, false)).toBe('flagged');
  });

  it('custom roles with geoRequired=false are exempt from enforcement', () => {
    const r = evaluateAttendancePosition({ ...base, enforce: true, exempt: true, pos: OUTSIDE });
    expect(r.reject).toBe(false);
    expect(r.status).toBe('outside');
    expect(r.inside).toBe(false);
  });

  it('no fence for the site means inside regardless of distance', () => {
    const r = evaluateAttendancePosition({ fences: [], scope: SCOPE, locationId: SITE, maxAccuracyM: 100, enforce: true, pos: OUTSIDE });
    expect(r.source).toBe('none');
    expect(r.inside).toBe(true);
    expect(r.reject).toBe(false);
    expect(r.status).toBe('ok');
  });
});

describe('timing and anti-fraud rules', () => {
  const now = Date.parse('2026-12-28T10:00:00Z');

  it('classifies live, late-sync and too-old client timestamps', () => {
    expect(classifyClientTime(now - 30_000, now, 24)).toEqual({ late: false, tooOld: false });
    expect(classifyClientTime(now - 5 * 60_000, now, 24)).toEqual({ late: true, tooOld: false });
    expect(classifyClientTime(now - 25 * 3600_000, now, 24)).toEqual({ late: true, tooOld: true });
    expect(classifyClientTime(null, now, 24)).toEqual({ late: false, tooOld: false });
    expect(classifyClientTime(now + 10_000, now, 24)).toEqual({ late: false, tooOld: false });
  });

  it('a second scan inside the minimum interval is a duplicate', () => {
    expect(isDuplicateScan(now - 30_000, now, 60)).toBe(true);
    expect(isDuplicateScan(now - 59_000, now, 60)).toBe(true);
    expect(isDuplicateScan(now - 60_000, now, 60)).toBe(false);
    expect(isDuplicateScan(now - 120_000, now, 60)).toBe(false);
    expect(isDuplicateScan(null, now, 60)).toBe(false);
  });

  it('detects impossible travel (faster than 160 km/h) and ignores normal moves', () => {
    const prev = { lat: 35.69, lng: 51.39, atMs: now - 30 * 60_000 };
    expect(isImpossibleJump(prev, { lat: 35.7, lng: 51.4, atMs: now })).toBe(false);
    expect(isImpossibleJump(prev, { lat: 29.59, lng: 52.58, atMs: now })).toBe(true); // ~700 km in 30 minutes
    expect(isImpossibleJump(prev, { lat: 35.69, lng: 51.39, atMs: prev.atMs })).toBe(false);
    expect(isImpossibleJump(null, { lat: 35.7, lng: 51.4, atMs: now })).toBe(false);
  });

  it('treats unknown or unapproved devices as new', () => {
    expect(isNewDevice(null)).toBe(true);
    expect(isNewDevice(undefined)).toBe(true);
    expect(isNewDevice({ approved: false })).toBe(true);
    expect(isNewDevice({ approved: true })).toBe(false);
  });

  it('deviceHashOf is a stable sha256 of the random browser id', async () => {
    const a = await deviceHashOf('device-1');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await deviceHashOf('device-1')).toBe(a);
    expect(await deviceHashOf('device-2')).not.toBe(a);
  });

  it('acceptedStatus picks the primary status; needsReview covers review flags', () => {
    expect(acceptedStatus([], false)).toBe('ok');
    expect(acceptedStatus([], true)).toBe('late_sync');
    expect(acceptedStatus(['late_sync'], true)).toBe('late_sync');
    expect(acceptedStatus(['outside'], true)).toBe('outside');
    expect(acceptedStatus(['no_gps'], false)).toBe('no_gps');
    expect(acceptedStatus(['low_accuracy'], false)).toBe('low_accuracy');
    expect(acceptedStatus(['new_device'], false)).toBe('flagged');
    expect(acceptedStatus(['new_device'], true)).toBe('flagged');
    expect(acceptedStatus(['auto_close'], false)).toBe('flagged');
    expect(needsReview(['new_device'])).toBe(true);
    expect(needsReview(['shared_device'])).toBe(true);
    expect(needsReview(['impossible_travel'])).toBe(true);
    expect(needsReview(['repeated_accuracy'])).toBe(true);
    expect(needsReview(['late_sync'])).toBe(false);
    expect(needsReview([])).toBe(false);
  });
});

describe('Tehran time and Jalali calendar', () => {
  it('uses Asia/Tehran for ISO dates and minutes', () => {
    expect(tehranIso(Date.parse('2026-12-27T21:00:00Z'))).toBe('2026-12-28');
    expect(tehranIso(Date.parse('2026-12-27T20:29:59Z'))).toBe('2026-12-27');
    expect(tehranMinutes(Date.parse('2026-12-27T04:30:00Z'))).toBe(480);
    expect(minuteLabel(510)).toBe('۰۸:۳۰');
    expect(minuteLabel(1445)).toBe('۰۰:۰۵');
  });

  it('Jalali weekdays start on Saturday', () => {
    expect(JALALI_DAYS).toHaveLength(7);
    expect(JALALI_DAYS[0]).toBe('شنبه');
    expect(jalaliWeekday('2026-12-26')).toBe(0); // Saturday
    expect(jalaliWeekday('2026-12-27')).toBe(1); // Sunday
    expect(jalaliWeekday('2027-01-01')).toBe(6); // Friday
  });

  it('builds a Jalali month range and ISO date ranges', () => {
    const m = jalaliMonthRange(1405, 10);
    expect(m.from).toBe('2026-12-22');
    expect(m.days).toHaveLength(30);
    expect(m.to).toBe('2027-01-20');
    expect(isoDateRange('2026-12-28', '2027-01-02')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(isoDateRange('2027-01-02', '2026-12-28')).toEqual([]);
  });

  it('parses shift weekdays', () => {
    expect(parseShiftDays('[0,1,2,3,4,5]')).toEqual([0, 1, 2, 3, 4, 5]);
    expect(parseShiftDays('[6,0,0,9]')).toEqual([0, 6]);
    expect(parseShiftDays('bad')).toEqual([]);
    expect(parseShiftDays(null)).toEqual([]);
  });
});

describe('shift day metrics and summaries', () => {
  const shift: ShiftLite = { id: 's1', name: 'صبح', startMin: 480, endMin: 960, graceLateMin: 10, graceEarlyMin: 10, days: [0, 1, 2, 3, 4, 5] };
  const t = (local: string) => new Date(local).toISOString();
  const SUN = '2026-12-27'; // یکشنبه

  it('present on time', () => {
    const m = dayMetrics({ date: SUN, shift, sessions: [{ checkInAt: t(`${SUN}T08:05:00+03:30`), checkOutAt: t(`${SUN}T16:00:00+03:30`) }] });
    expect(m.state).toBe('present');
    expect(m.lateMin).toBe(0);
    expect(m.earlyMin).toBe(0);
    expect(m.workedMin).toBe(475);
    expect(m.noCheckout).toBe(false);
  });

  it('late beyond the grace is counted', () => {
    const m = dayMetrics({ date: SUN, shift, sessions: [{ checkInAt: t(`${SUN}T08:15:00+03:30`), checkOutAt: t(`${SUN}T16:00:00+03:30`) }] });
    expect(m.state).toBe('late');
    expect(m.lateMin).toBe(5);
  });

  it('early leave beyond the grace is counted', () => {
    const m = dayMetrics({ date: SUN, shift, sessions: [{ checkInAt: t(`${SUN}T08:00:00+03:30`), checkOutAt: t(`${SUN}T15:00:00+03:30`) }] });
    expect(m.earlyMin).toBe(50);
    expect(m.workedMin).toBe(420);
  });

  it('absent on a workday, off on a weekly day off, holiday, open session without checkout', () => {
    expect(dayMetrics({ date: SUN, shift, sessions: [] }).state).toBe('absent');
    expect(dayMetrics({ date: '2026-12-25', shift, sessions: [] }).state).toBe('off'); // Friday
    expect(dayMetrics({ date: SUN, shift, sessions: [], holiday: true }).state).toBe('holiday');
    const open = dayMetrics({ date: SUN, shift, sessions: [{ checkInAt: t(`${SUN}T08:00:00+03:30`), checkOutAt: null }] });
    expect(open.state).toBe('open');
    expect(open.noCheckout).toBe(true);
  });

  it('summarizes a week: present, absent, holiday, off, late, early, no-checkout', () => {
    const dates = isoDateRange('2026-12-26', '2027-01-01'); // Sat..Fri
    const sessions = [
      { checkInAt: t('2026-12-26T08:00:00+03:30'), checkOutAt: t('2026-12-26T16:00:00+03:30') }, // Sat 8h
      { checkInAt: t('2026-12-27T08:20:00+03:30'), checkOutAt: t('2026-12-27T16:00:00+03:30') }, // Sun late 10m
      { checkInAt: t('2026-12-29T08:00:00+03:30'), checkOutAt: t('2026-12-29T15:00:00+03:30') }, // Tue early 50m
      { checkInAt: t('2026-12-30T08:00:00+03:30'), checkOutAt: null }, // Wed open
    ];
    const sum = summarizeRange({ dates, shift, sessions, holidays: new Set(['2026-12-31']), today: '2027-01-01' });
    expect(sum.daysPresent).toBe(4);
    expect(sum.daysAbsent).toBe(1); // Mon
    expect(sum.daysHoliday).toBe(1); // Thu
    expect(sum.daysOff).toBe(1); // Fri
    expect(sum.totalMin).toBe(480 + 460 + 420);
    expect(sum.lateDays).toBe(1);
    expect(sum.lateMin).toBe(10);
    expect(sum.earlyDays).toBe(1);
    expect(sum.earlyMin).toBe(50);
    expect(sum.noCheckoutDays).toBe(1);
    const mon = sum.days.find(d => d.date === '2026-12-28');
    expect(mon?.state).toBe('absent');
  });

  it('days after today are not counted as absent', () => {
    const dates = isoDateRange('2026-12-26', '2027-01-01');
    const sum = summarizeRange({ dates, shift, sessions: [], holidays: new Set(), today: '2026-12-28' });
    expect(sum.daysAbsent).toBe(3); // Sat 26, Sun 27 and Mon 28 (today) are workdays without a session
    expect(sum.daysOff).toBe(0);
  });

  it('summarizes without a shift (no lateness/absence, presence only)', () => {
    const dates = isoDateRange('2026-12-26', '2026-12-28');
    const sum = summarizeNoShift({
      dates,
      sessions: [{ checkInAt: t('2026-12-27T09:00:00+03:30'), checkOutAt: t('2026-12-27T12:30:00+03:30') }],
      holidays: new Set(['2026-12-28']),
      today: '2026-12-28',
    });
    expect(sum.daysPresent).toBe(1);
    expect(sum.daysAbsent).toBe(0);
    expect(sum.daysHoliday).toBe(1);
    expect(sum.totalMin).toBe(210);
    expect(sum.lateMin).toBe(0);
  });

  it('formats durations in Persian', () => {
    expect(durationFa(0)).toBe('۰ دقیقه');
    expect(durationFa(45)).toBe('۴۵ دقیقه');
    expect(durationFa(60)).toBe('۱ ساعت');
    expect(durationFa(135)).toBe('۲ ساعت و ۱۵ دقیقه');
    expect(durationFa(null)).toBe('۰ دقیقه');
    expect(ATT_UNDO_MS).toBe(120_000);
  });
});
