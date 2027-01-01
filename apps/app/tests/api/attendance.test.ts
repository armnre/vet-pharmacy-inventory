/**
 * Section H — attendance through the real server functions on real PostgreSQL (DATABASE_URL required).
 *
 * Covered: settings & RBAC (self/view/manage), disabled/untracked guards, in→out toggle, duplicate window,
 * clientEventId idempotency, 10 concurrent scans of one user (exactly one open session), geofence enforce
 * vs record-only with Persian errors, low accuracy, no GPS, device binding/approval/shared device,
 * repeated accuracy, impossible travel, rotating QR tokens, auto-close + notification, late sync window,
 * retention cleanup, undo within two minutes, manual correction with audit log, shift/assignment/holiday
 * reports, report kinds in getReport.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const enabled = Boolean(process.env.DATABASE_URL);
type Call = (o: { data: Record<string, unknown> }) => Promise<unknown>;

describe.skipIf(!enabled)('attendance (Section H)', async () => {
  const { zite } = await import('../../standalone/platform/db/index');
  const { closePool, getPool } = await import('../../standalone/platform/db/postgres');
  const { sha256 } = await import('../../src/lib/crypto.server');
  const settingsFn = await import('../../src/lib/settings.functions');
  const fenceFn = await import('../../src/lib/geofence.functions');
  const att = await import('../../src/lib/attendance.functions');
  const adminFn = await import('../../src/lib/admin.functions');
  const reportsFn = await import('../../src/lib/reports.functions');
  const { SETTINGS_DEFAULTS } = await import('../../src/lib/constants');
  const { deviceHashOf, rotatingToken, rotatingSlot } = await import('../../src/lib/attendance');

  const tag = `att${Date.now().toString(36)}`;
  const tok = { admin: `${tag}-admin`, keeper: `${tag}-keeper`, branch: `${tag}-branch`, branch2: `${tag}-branch2`, viewer: `${tag}-viewer` };
  const ids: Record<string, string> = {};
  let siteA = '';
  let siteB = '';
  let testStart = '';
  let pFixed: { id: string; code: string; link: string } = { id: '', code: '', link: '' };
  let pRot: { id: string; code: string; link: string } = { id: '', code: '', link: '' };
  let pB: { id: string; code: string; link: string } = { id: '', code: '', link: '' };

  const IN = { lat: 35.69, lng: 51.39 };
  const OUT = { lat: 35.6, lng: 51.3 };
  const FAR = { lat: 36.3, lng: 59.6 };
  const uuid = () => crypto.randomUUID();
  const dev = { keeper: `${tag}-dev-keeper`, branch: `${tag}-dev-branch`, branch2: `${tag}-dev-branch2` };

  const save = async (patch: Record<string, unknown>) => {
    const cur = (await (settingsFn.getSystemSettings as Call)({ data: { token: tok.admin } })) as Record<string, unknown>;
    return (settingsFn.saveSystemSettings as Call)({ data: { token: tok.admin, settings: { ...cur, ...patch } } });
  };
  const reset = () => save({ ...SETTINGS_DEFAULTS });

  const scan = (token: string, data: Record<string, unknown>) => (att.checkAttendance as Call)({ data: { token, ...data } }) as Promise<Record<string, unknown>>;
  const home = (token: string) => (att.getAttendanceHome as Call)({ data: { token } }) as Promise<Record<string, any>>;
  const adminGet = (token: string) => (att.getAttendanceAdmin as Call)({ data: { token } }) as Promise<Record<string, any>>;
  const suspicious = (token: string, extra: Record<string, unknown> = {}) => (att.getAttendanceSuspicious as Call)({ data: { token, ...extra } }) as Promise<Record<string, any>>;
  const report = (token: string, extra: Record<string, unknown>) => (att.getAttendanceReport as Call)({ data: { token, ...extra } }) as Promise<Record<string, any>>;

  const sql = (query: string, params: unknown[] = []) => getPool().query(query, params);
  const clean = async (staffId: string) => {
    await sql(`DELETE FROM "attendance_events" WHERE "staffId" = $1`, [staffId]);
    await sql(`DELETE FROM "attendance_sessions" WHERE "staffId" = $1`, [staffId]);
    await sql(`DELETE FROM "staff_devices" WHERE "staffId" = $1`, [staffId]);
  };
  const age = async (staffId: string, minutes = 5) => {
    await sql(`UPDATE "attendance_events" SET "at" = "at" - ($2 || ' minutes')::interval WHERE "staffId" = $1`, [staffId, String(minutes)]);
    await sql(`UPDATE "attendance_sessions" SET "checkInAt" = "checkInAt" - ($2 || ' minutes')::interval, "checkOutAt" = "checkOutAt" - ($2 || ' minutes')::interval WHERE "staffId" = $1`, [staffId, String(minutes)]);
  };
  const approveDevice = async (staffId: string, deviceId: string) => {
    const hash = await deviceHashOf(deviceId);
    await sql(`INSERT INTO "staff_devices" ("staffId","deviceHash","approved","firstSeenAt") VALUES ($1,$2,true,now()) ON CONFLICT ("staffId","deviceHash") DO UPDATE SET "approved" = true`, [staffId, hash]);
  };
  const sessionsOf = async (staffId: string) => (await sql(`SELECT * FROM "attendance_sessions" WHERE "staffId" = $1 ORDER BY "checkInAt"`, [staffId])).rows as { id: string; status: string; checkOutAt: string | null; checkInAt: string; durationMin: number | null; flags: string | null; locationId: string }[];
  const eventsOf = async (staffId: string) => (await sql(`SELECT * FROM "attendance_events" WHERE "staffId" = $1 ORDER BY "at"`, [staffId])).rows as { id: string; type: string; status: string; flags: string | null; createdVia: string; lat: number | null; lng: number | null; accuracy: number | null; inside: boolean | null; distance: number | null; correctedBy: string | null; correctionReason: string | null; clientEventId: string | null }[];
  const auditLike = async (part: string) => Number((await sql(`SELECT count(*)::int AS n FROM "AuditLog" WHERE "locationId" = ANY($1) AND "summary" ILIKE $2`, [[siteA, siteB], `%${part}%`])).rows[0].n);
  const auditAny = async (part: string) => Number((await sql(`SELECT count(*)::int AS n FROM "AuditLog" WHERE "summary" ILIKE $1`, [`%${part}%`])).rows[0].n);
  const tehranToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());

  const goodScan = (staffId: string, token: string, deviceId: string, extra: Record<string, unknown> = {}) =>
    approveDevice(staffId, deviceId).then(() => scan(token, { code: pFixed.code, ...IN, accuracy: 12, deviceId, clientEventId: uuid(), ...extra }));

  beforeAll(async () => {
    testStart = new Date(Date.now() - 2000).toISOString();
    const loc = async (name: string, kind: string) => (await zite.locations.create({ record: { name, kind, active: true } })).id;
    siteA = await loc(`${tag}-siteA`, 'warehouse');
    siteB = await loc(`${tag}-siteB`, 'branch');
    const mk = async (name: keyof typeof tok, role: string, locationIds: string[]) => {
      const s = await zite.staff.create({ record: { name: `${tag}-${name}`, phone: `09${String(Date.now()).slice(-8)}${Object.keys(ids).length}`, role, locationIds: JSON.stringify(locationIds), active: true } });
      ids[name] = s.id;
      await zite.sessions.create({ record: { token: await sha256(tok[name]), staffId: s.id, expiresAt: new Date(Date.now() + 3600_000).toISOString() } });
    };
    await mk('admin', 'admin', []);
    await mk('keeper', 'keeper', [siteA]);
    await mk('branch', 'branch', [siteA]);
    await mk('branch2', 'branch', [siteA]);
    await mk('viewer', 'viewer', []);
    await (fenceFn.saveGeofence as Call)({ data: { token: tok.admin, fence: { name: `${tag}-siteA`, scopeType: 'site', scopeId: siteA, lat: IN.lat, lng: IN.lng, radiusM: 100, active: true } } });
    pFixed = ((await (att.saveAttendancePoint as Call)({ data: { token: tok.admin, locationId: siteA, name: 'درب اصلی', mode: 'fixed' } })) as { id: string; code: string; link: string });
    pRot = ((await (att.saveAttendancePoint as Call)({ data: { token: tok.admin, locationId: siteA, name: 'درب چرخان', mode: 'rotating' } })) as { id: string; code: string; link: string });
    pB = ((await (att.saveAttendancePoint as Call)({ data: { token: tok.admin, locationId: siteB, name: 'انبار شعبه', mode: 'fixed' } })) as { id: string; code: string; link: string });
    await save({ attendanceEnabled: true, attendanceEnforceGeofence: true, attendanceMaxAccuracyM: 100, attendanceMinIntervalSec: 60, attendanceAutoCloseHours: 14, attendanceDeviceBinding: true, attendanceRetentionDays: 365, attendanceLateSyncHours: 24 });
  });

  afterAll(async () => {
    await reset().catch(() => {});
    const staffIds = Object.values(ids);
    await sql(`DELETE FROM "attendance_proofs" WHERE "staffId" = ANY($1)`, [staffIds]);
    await sql(`DELETE FROM "attendance_events" WHERE "locationId" = ANY($1) OR "staffId" = ANY($2)`, [[siteA, siteB], staffIds]);
    await sql(`DELETE FROM "attendance_sessions" WHERE "locationId" = ANY($1) OR "staffId" = ANY($2)`, [[siteA, siteB], staffIds]);
    await sql(`DELETE FROM "attendance_points" WHERE "locationId" = ANY($1)`, [[siteA, siteB]]);
    await sql(`DELETE FROM "attendance_assignments" WHERE "staffId" = ANY($1)`, [staffIds]);
    await sql(`DELETE FROM "attendance_shifts" WHERE "name" LIKE $1`, [`${tag}%`]);
    await sql(`DELETE FROM "attendance_holidays" WHERE "title" LIKE $1`, [`${tag}%`]);
    await sql(`DELETE FROM "staff_devices" WHERE "staffId" = ANY($1)`, [staffIds]);
    await sql(`DELETE FROM "Notifications" WHERE "dedupeKey" LIKE 'att_%' AND ("locationId" = ANY($1) OR "locationId" IS NULL)`, [[siteA, siteB]]);
    await sql(`DELETE FROM "AuditLog" WHERE "locationId" = ANY($1) OR "staffId" = ANY($2)`, [[siteA, siteB], staffIds]);
    await sql(`DELETE FROM "AuditLog" WHERE "locationId" IS NULL AND "createdAt" >= $1::timestamptz AND "summary" ILIKE '%پاک‌سازی مختصات خام%'`, [testStart]);
    await sql(`DELETE FROM "Geofences" WHERE "name" LIKE $1`, [`${tag}%`]);
    await sql(`DELETE FROM "Sessions" WHERE "staffId" = ANY($1)`, [staffIds]);
    await sql(`DELETE FROM "Staff" WHERE id = ANY($1)`, [staffIds]);
    await sql(`DELETE FROM "Locations" WHERE "name" LIKE $1`, [`${tag}%`]);
    await closePool();
  });

  it('guards: RBAC for self/view/manage and the disabled / untracked switches', async () => {
    // branch has only attendance.self
    await expect(adminGet(tok.branch)).rejects.toThrow(/دسترسی/);
    await expect((att.saveAttendancePoint as Call)({ data: { token: tok.branch, locationId: siteA, name: 'xy', mode: 'fixed' } })).rejects.toThrow(/دسترسی/);
    // viewer can read but not manage
    const v = await adminGet(tok.viewer);
    expect(Array.isArray(v.points)).toBe(true);
    await expect((att.saveAttendanceShift as Call)({ data: { token: tok.viewer, name: 'xy', startMin: 480, endMin: 960, graceLateMin: 0, graceEarlyMin: 0, days: [0] } })).rejects.toThrow(/دسترسی/);
    await expect(suspicious(tok.branch)).rejects.toThrow(/دسترسی/);
    // keeper cannot create points outside the allowed locations
    await expect((att.saveAttendancePoint as Call)({ data: { token: tok.keeper, locationId: siteB, name: 'نامعتبر', mode: 'fixed' } })).rejects.toThrow(/دسترسی|محل/);
    // a daily maintenance run is manage-only
    await expect((att.runAttendanceMaintenance as Call)({ data: { token: tok.keeper } })).rejects.toThrow(/دسترسی/);
    // disabled switch
    await save({ attendanceEnabled: false });
    await expect(scan(tok.branch, { code: pFixed.code, ...IN, accuracy: 12 })).rejects.toThrow(/غیرفعال/);
    await save({ attendanceEnabled: true });
    // admin is not tracked (BASE_ATTENDANCE_TRACKED.admin = false)
    await expect((att.resolveAttendanceCode as Call)({ data: { token: tok.admin, code: pFixed.code } })).rejects.toThrow(/مشمول/);
    await expect(home(tok.admin)).rejects.toThrow(/مشمول/);
    // tracked branch can read the home payload even before any scan
    const h = await home(tok.branch);
    expect(h.enabled).toBe(true);
    expect(h.tracked).toBe(true);
    expect(h.open).toBeNull();
  });

  it('master switch: setAttendanceEnabled persists immediately, is audited and admin-only', async () => {
    // keeper (attendance.manage) and viewer cannot flip the system switch
    await expect((att.setAttendanceEnabled as Call)({ data: { token: tok.keeper, enabled: false } })).rejects.toThrow(/دسترسی/);
    await expect((att.setAttendanceEnabled as Call)({ data: { token: tok.viewer, enabled: false } })).rejects.toThrow(/دسترسی/);
    expect((await adminGet(tok.admin)).canSettings).toBe(true);
    expect((await adminGet(tok.viewer)).canSettings).toBe(false);
    const offAuditBefore = await auditAny('سامانهٔ حضور و غیاب خاموش شد');
    const onAuditBefore = await auditAny('سامانهٔ حضور و غیاب روشن شد');

    const off = (await (att.setAttendanceEnabled as Call)({ data: { token: tok.admin, enabled: false } })) as { enabled: boolean; changed: boolean };
    expect(off).toMatchObject({ enabled: false, changed: true });
    expect((await sql(`SELECT "attendanceEnabled" FROM "Settings" WHERE id = 'general'`)).rows[0].attendanceEnabled).toBe(false);
    expect((await adminGet(tok.admin)).settings.enabled).toBe(false);
    expect(await auditAny('سامانهٔ حضور و غیاب خاموش شد')).toBe(offAuditBefore + 1);
    // the system really is off for staff until it is turned back on
    await expect(scan(tok.branch, { code: pFixed.code, ...IN, accuracy: 12 })).rejects.toThrow(/غیرفعال/);

    const on = (await (att.setAttendanceEnabled as Call)({ data: { token: tok.admin, enabled: true } })) as { enabled: boolean; changed: boolean };
    expect(on).toMatchObject({ enabled: true, changed: true });
    expect((await sql(`SELECT "attendanceEnabled" FROM "Settings" WHERE id = 'general'`)).rows[0].attendanceEnabled).toBe(true);
    expect(await auditAny('سامانهٔ حضور و غیاب روشن شد')).toBe(onAuditBefore + 1);
    // flipping to the value already stored is a no-op and writes no audit entry
    const again = (await (att.setAttendanceEnabled as Call)({ data: { token: tok.admin, enabled: true } })) as { changed: boolean };
    expect(again.changed).toBe(false);
    expect(await auditAny('سامانهٔ حضور و غیاب روشن شد')).toBe(onAuditBefore + 1);
  });

  it('resolves raw codes, links and rejects invalid codes', async () => {
    const r = (await (att.resolveAttendanceCode as Call)({ data: { token: tok.branch, code: pFixed.link } })) as { point: { id: string; locationName: string; mode: string }; code: string };
    expect(r.point.id).toBe(pFixed.id);
    expect(r.point.mode).toBe('fixed');
    expect(r.point.locationName).toContain('siteA');
    const raw = (await (att.resolveAttendanceCode as Call)({ data: { token: tok.branch, code: pFixed.code } })) as { code: string };
    expect(raw.code).toBe(pFixed.code);
    await expect((att.resolveAttendanceCode as Call)({ data: { token: tok.branch, code: 'AT-DOESNOTEXIST12345' } })).rejects.toThrow(/معتبر نیست/);
    await expect((att.resolveAttendanceCode as Call)({ data: { token: tok.branch, code: 'not-a-code' } })).rejects.toThrow(/معتبر نیست/);
  });

  it('in → out toggle, duplicate window inside 60 s, and audit entries', async () => {
    await clean(ids.branch);
    const first = await goodScan(ids.branch, tok.branch, dev.branch);
    expect(first.type).toBe('in');
    expect(first.status).toBe('ok');
    expect(first.duplicate).toBe(false);
    expect(first.open).toBe(true);
    expect(first.inside).toBe(true);
    expect(Number(first.distance)).toBeLessThan(100);
    expect(first.canUndo).toBe(true);

    // immediate second scan: duplicate, nothing changes
    const dup = await scan(tok.branch, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch, clientEventId: uuid() });
    expect(dup.duplicate).toBe(true);
    expect(dup.status).toBe('duplicate');
    expect(dup.open).toBe(true);
    expect((await sessionsOf(ids.branch)).length).toBe(1);

    const home1 = await home(tok.branch);
    expect(home1.open?.id).toBeTruthy();
    const present = await adminGet(tok.keeper);
    expect(present.present.present.some((p: { staffId: string }) => p.staffId === ids.branch)).toBe(true);

    await age(ids.branch);
    const out = await scan(tok.branch, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch, clientEventId: uuid() });
    expect(out.type).toBe('out');
    expect(out.status).toBe('ok');
    expect(out.open).toBe(false);
    expect(typeof out.durationMin).toBe('number');
    const sessions = await sessionsOf(ids.branch);
    expect(sessions.length).toBe(1);
    expect(sessions[0].status).toBe('closed');
    expect(sessions[0].checkOutAt).toBeTruthy();
    expect(await auditLike('ثبت حضور')).toBeGreaterThanOrEqual(1);
    expect(await auditLike('ثبت خروج')).toBeGreaterThanOrEqual(1);
    const evs = await eventsOf(ids.branch);
    expect(evs.filter(e => e.status !== 'duplicate').length).toBe(2);
    expect(evs.some(e => e.status === 'duplicate')).toBe(true);
    const home2 = await home(tok.branch);
    expect(home2.open).toBeNull();
    expect(home2.recent[0].type).toBe('out');
    expect(home2.month.daysPresent).toBeGreaterThanOrEqual(1);
  });

  it('clientEventId idempotency: the same UUID is answered once and stored once', async () => {
    await clean(ids.branch);
    await approveDevice(ids.branch, dev.branch);
    const cid = uuid();
    const a = await scan(tok.branch, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch, clientEventId: cid });
    const b = await scan(tok.branch, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch, clientEventId: cid });
    expect(a.replayed).toBe(false);
    expect(b.replayed).toBe(true);
    expect(b.eventId).toBe(a.eventId);
    expect(b.type).toBe('in');
    const evs = await eventsOf(ids.branch);
    expect(evs.filter(e => e.clientEventId === cid).length).toBe(1);
    expect((await sessionsOf(ids.branch)).length).toBe(1);
    // the same UUID cannot be replayed by another staff member
    await expect(scan(tok.branch2, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch2, clientEventId: cid })).rejects.toThrow(/کاربر دیگری/);
  });

  it('10 concurrent scans of one user leave exactly one open session', async () => {
    await clean(ids.branch2);
    await approveDevice(ids.branch2, dev.branch2);
    const results = await Promise.all(Array.from({ length: 10 }, () => scan(tok.branch2, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch2, clientEventId: uuid() })));
    expect(results.length).toBe(10);
    for (const r of results) expect(r.ok).toBe(true);
    const nonDup = results.filter(r => r.duplicate === false);
    expect(nonDup.length).toBe(1);
    expect(nonDup[0].type).toBe('in');
    for (const r of results) expect(r.open).toBe(true);
    const sessions = await sessionsOf(ids.branch2);
    expect(sessions.filter(s => s.checkOutAt === null).length).toBe(1);
    expect(sessions.length).toBe(1);
  });

  it('geofence: outside is rejected in enforce mode (Persian distance message) and stored for review; record-only accepts with a flag', async () => {
    await clean(ids.branch2);
    await approveDevice(ids.branch2, dev.branch2);
    await expect(scan(tok.branch2, { code: pFixed.code, ...OUT, accuracy: 12, deviceId: dev.branch2, clientEventId: uuid() })).rejects.toThrow(/خارج از محدودهٔ مجاز.*متر.*ثبت حضور رد شد/);
    expect((await sessionsOf(ids.branch2)).length).toBe(0);
    const rejected = await eventsOf(ids.branch2);
    expect(rejected.length).toBe(1);
    expect(rejected[0].status).toBe('outside');
    expect(rejected[0].inside).toBe(false);
    expect(await auditLike('رد ثبت حضور')).toBeGreaterThanOrEqual(1);

    // low accuracy and missing GPS are rejected too
    await expect(scan(tok.branch2, { code: pFixed.code, ...IN, accuracy: 250, deviceId: dev.branch2, clientEventId: uuid() })).rejects.toThrow(/دقت موقعیت/);
    await expect(scan(tok.branch2, { code: pFixed.code, lat: null, lng: null, accuracy: 12, deviceId: dev.branch2, clientEventId: uuid() })).rejects.toThrow(/موقعیت مکانی در دسترس نیست/);

    // record-only mode
    await save({ attendanceEnforceGeofence: false });
    await clean(ids.branch2);
    await approveDevice(ids.branch2, dev.branch2);
    const rec = await scan(tok.branch2, { code: pFixed.code, ...OUT, accuracy: 12, deviceId: dev.branch2, clientEventId: uuid() });
    expect(rec.type).toBe('in');
    expect(rec.status).toBe('outside');
    expect(rec.open).toBe(true);
    expect(rec.flags).toContain('outside');
    expect(rec.inside).toBe(false);
    await save({ attendanceEnforceGeofence: true });

    // a point at a site without a fence is inside even far away
    await clean(ids.branch2);
    await approveDevice(ids.branch2, dev.branch2);
    const noFence = await scan(tok.branch2, { code: pB.code, ...FAR, accuracy: 12, deviceId: dev.branch2, clientEventId: uuid() });
    expect(noFence.type).toBe('in');
    expect(noFence.status).toBe('ok');
    expect(noFence.inside).toBe(true);
  });

  it('anti-fraud: new device flag → approve in suspicious list (device approved), shared device, repeated accuracy, impossible travel', async () => {
    await clean(ids.branch);
    await clean(ids.branch2);
    // new device (binding is on, no approved row)
    const fresh = `${tag}-dev-fresh`;
    const e1 = await scan(tok.branch, { code: pFixed.code, ...IN, accuracy: 12, deviceId: fresh, clientEventId: uuid() });
    expect(e1.type).toBe('in');
    expect(e1.status).toBe('flagged');
    expect(e1.flags).toContain('new_device');
    const susp = await suspicious(tok.admin);
    const item = susp.items.find((i: { id: string }) => i.id === e1.eventId);
    expect(item).toBeTruthy();
    expect(item.reviewed).toBe(false);
    expect(item.flagLabels).toContain('دستگاه جدید');
    // rejecting requires a note
    await expect((att.reviewAttendanceEvent as Call)({ data: { token: tok.admin, id: e1.eventId, action: 'reject' } })).rejects.toThrow(/یادداشت/);
    const rv = (await (att.reviewAttendanceEvent as Call)({ data: { token: tok.admin, id: e1.eventId, action: 'approve', note: 'گوشی شخصی' } })) as { status: string };
    expect(rv.status).toBe('ok');
    const again = await suspicious(tok.admin);
    expect(again.items.some((i: { id: string }) => i.id === e1.eventId)).toBe(false);
    const all = await suspicious(tok.admin, { includeReviewed: true });
    const reviewed = all.items.find((i: { id: string }) => i.id === e1.eventId);
    expect(reviewed.reviewed).toBe(true);
    expect(reviewed.correctionReason).toContain('گوشی شخصی');
    const adm = await adminGet(tok.admin);
    const device = adm.devices.find((d: { staffId: string; deviceHash: string }) => d.staffId === ids.branch);
    expect(device.approved).toBe(true);

    // shared device: branch2 now scans with the very same device id that branch used
    await age(ids.branch);
    await expect(scan(tok.branch2, { code: pFixed.code, ...IN, accuracy: 12, deviceId: fresh, clientEventId: uuid() })).resolves.toMatchObject({ type: 'in' });
    const shared = await eventsOf(ids.branch2);
    expect(shared[shared.length - 1].flags).toContain('shared_device');

    // repeated accuracy: three consecutive non-duplicate events with the same accuracy value
    await clean(ids.branch2);
    await approveDevice(ids.branch2, dev.branch2);
    const s1 = await scan(tok.branch2, { code: pFixed.code, ...IN, accuracy: 15, deviceId: dev.branch2, clientEventId: uuid() });
    expect(s1.status).toBe('ok');
    await age(ids.branch2);
    const s2 = await scan(tok.branch2, { code: pFixed.code, ...IN, accuracy: 15, deviceId: dev.branch2, clientEventId: uuid() });
    expect(s2.status).toBe('ok');
    await age(ids.branch2);
    const s3 = await scan(tok.branch2, { code: pFixed.code, ...IN, accuracy: 15, deviceId: dev.branch2, clientEventId: uuid() });
    expect(s3.flags).toContain('repeated_accuracy');
    expect(s3.status).toBe('flagged');

    // impossible travel: Tehran → Mashhad in five minutes (previous fix aged by 5 minutes)
    await clean(ids.branch2);
    await approveDevice(ids.branch2, dev.branch2);
    await scan(tok.branch2, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch2, clientEventId: uuid() });
    await age(ids.branch2, 5);
    const jump = await scan(tok.branch2, { code: pB.code, ...FAR, accuracy: 12, deviceId: dev.branch2, clientEventId: uuid() });
    expect(jump.type).toBe('out');
    expect(jump.flags).toContain('impossible_travel');
    expect(jump.status).toBe('flagged');
    expect(await auditLike('ثبت حضور')).toBeGreaterThanOrEqual(1);
  });

  it('rotating QR: display token, ±1 slot acceptance, stale token rejection and code rotation', async () => {
    const d = (await (att.getAttendanceDisplay as Call)({ data: { token: tok.admin, id: pRot.id } })) as { token: string; raw: string; link: string; stepSec: number; expiresAt: number };
    expect(d.token).toMatch(/^[0-9a-f]{8}$/);
    expect(d.raw).toBe(`${pRot.code}.${d.token}`);
    expect(d.link).toContain(`/a/${pRot.code}?t=${d.token}`);
    expect(d.stepSec).toBe(30);
    await clean(ids.branch2);
    await approveDevice(ids.branch2, dev.branch2);
    // the link payload with ?t= is accepted
    const viaLink = await scan(tok.branch2, { code: d.link, ...IN, accuracy: 12, deviceId: dev.branch2, clientEventId: uuid() });
    expect(viaLink.type).toBe('in');
    expect(viaLink.status).toBe('ok');
    // a token from three slots ago is refused
    await clean(ids.branch2);
    const slot = rotatingSlot(Date.now());
    const oldSecret = (await sql(`SELECT "rotatingSecret" FROM "attendance_points" WHERE id = $1`, [pRot.id])).rows[0].rotatingSecret as string;
    const staleTok = await rotatingToken(oldSecret, slot - 3);
    await expect((att.resolveAttendanceCode as Call)({ data: { token: tok.branch2, code: `${pRot.code}.${staleTok}` } })).rejects.toThrow(/چرخان/);
    // rotating the code invalidates the old poster
    const rot = (await (att.rotateAttendancePoint as Call)({ data: { token: tok.admin, id: pRot.id } })) as { code: string; link: string };
    expect(rot.code).not.toBe(pRot.code);
    expect(rot.code).toMatch(/^AT-[A-Z2-9]{16}$/);
    await expect((att.resolveAttendanceCode as Call)({ data: { token: tok.branch2, code: pRot.code } })).rejects.toThrow(/معتبر نیست/);
    pRot.code = rot.code;
    pRot.link = rot.link;
    // deactivate / reactivate
    await (att.setAttendancePointActive as Call)({ data: { token: tok.admin, id: pRot.id, active: false } });
    await expect((att.resolveAttendanceCode as Call)({ data: { token: tok.branch2, code: pRot.code } })).rejects.toThrow(/غیرفعال/);
    await (att.setAttendancePointActive as Call)({ data: { token: tok.admin, id: pRot.id, active: true } });
    // a rotating point cannot be resolved by its bare code: the current display token is required
    await expect((att.resolveAttendanceCode as Call)({ data: { token: tok.branch2, code: pRot.code } })).rejects.toThrow(/چرخان/);
    const d2 = (await (att.getAttendanceDisplay as Call)({ data: { token: tok.admin, id: pRot.id } })) as { raw: string };
    const okResolve = (await (att.resolveAttendanceCode as Call)({ data: { token: tok.branch2, code: d2.raw } })) as { point: { mode: string } };
    expect(okResolve.point.mode).toBe('rotating');
    // admin workspace shows the fence warning for site A points and none for site B
    const adm = await adminGet(tok.admin);
    const ptA = adm.points.find((p: { id: string }) => p.id === pFixed.id);
    const ptB = adm.points.find((p: { id: string }) => p.id === pB.id);
    expect(ptA.siteFence).toBe(true);
    expect(ptB.siteFence).toBe(false);
    expect(adm.locations.find((l: { id: string }) => l.id === siteA).siteFence).toBe(true);
  });

  it('auto-close: stale open sessions close at the deadline, flag, notify and are kept in the audit log', async () => {
    await clean(ids.branch2);
    await approveDevice(ids.branch2, dev.branch2);
    const inRes = await scan(tok.branch2, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch2, clientEventId: uuid() });
    const sid = inRes.sessionId as string;
    await sql(`UPDATE "attendance_sessions" SET "checkInAt" = now() - interval '15 hours' WHERE id = $1`, [sid]);
    const m = (await (att.runAttendanceMaintenance as Call)({ data: { token: tok.admin } })) as { closed: number; purged: number };
    expect(m.closed).toBeGreaterThanOrEqual(1);
    const s = (await sessionsOf(ids.branch2)).find(x => x.id === sid)!;
    expect(s.status).toBe('auto_closed');
    expect(s.durationMin).toBe(840);
    expect(s.flags).toContain('auto_close');
    expect(s.checkOutAt).toBeTruthy();
    const evs = await eventsOf(ids.branch2);
    expect(evs.some(e => e.createdVia === 'auto_close' && e.type === 'out')).toBe(true);
    expect(await auditLike('بستن خودکار')).toBeGreaterThanOrEqual(1);
    const note = await sql(`SELECT "kind","title","body" FROM "Notifications" WHERE "dedupeKey" = $1`, [`att_auto:${sid}`]);
    expect(note.rows.length).toBe(1);
    expect(note.rows[0].kind).toBe('attendance');
    // idempotent second run
    const m2 = (await (att.runAttendanceMaintenance as Call)({ data: { token: tok.admin } })) as { closed: number };
    expect(m2.closed).toBe(0);
    // the person can check in again after the auto-close
    await age(ids.branch2);
    const next = await scan(tok.branch2, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch2, clientEventId: uuid() });
    expect(next.type).toBe('in');
    expect(next.open).toBe(true);
  });

  it('late sync: clientAt in the past is accepted with late_sync and the session uses the client time; the window is enforced', async () => {
    await clean(ids.branch);
    await approveDevice(ids.branch, dev.branch);
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    const res = await scan(tok.branch, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch, clientEventId: uuid(), clientAt: fiveMinAgo });
    expect(res.type).toBe('in');
    expect(res.status).toBe('late_sync');
    expect(res.flags).toContain('late_sync');
    const s = (await sessionsOf(ids.branch))[0];
    expect(Math.abs(Date.parse(s.checkInAt) - Date.parse(fiveMinAgo))).toBeLessThan(2000);
    await age(ids.branch);
    const out = await scan(tok.branch, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch, clientEventId: uuid() });
    expect(out.type).toBe('out');
    expect(out.status).toBe('ok');
    expect(Number(out.durationMin)).toBeGreaterThanOrEqual(4);
    // older than the 24 h window is refused
    const tooOld = new Date(Date.now() - 25 * 3600_000).toISOString();
    await clean(ids.branch);
    await approveDevice(ids.branch, dev.branch);
    await expect(scan(tok.branch, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch, clientEventId: uuid(), clientAt: tooOld })).rejects.toThrow(/قدیمی‌تر/);
    expect((await eventsOf(ids.branch)).length).toBe(0);
  });

  it('undo («اشتباه شد؟»): own last scan within two minutes, keeps rows, reopens after undo of checkout, expires after two minutes', async () => {
    await clean(ids.branch);
    await approveDevice(ids.branch, dev.branch);
    const inRes = await scan(tok.branch, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch, clientEventId: uuid() });
    expect(inRes.canUndo).toBe(true);
    const u1 = (await (att.undoAttendance as Call)({ data: { token: tok.branch } })) as { ok: boolean; undone: string };
    expect(u1.undone).toBe('in');
    let s = (await sessionsOf(ids.branch))[0];
    expect(s.status).toBe('manual');
    expect(s.checkOutAt).toBeTruthy();
    expect(s.durationMin).toBe(0);
    expect((await home(tok.branch)).open).toBeNull();
    // the manual undo event is not undoable again: the same scan is already undone
    await expect((att.undoAttendance as Call)({ data: { token: tok.branch } })).rejects.toThrow(/برگردانده|پیدا نشد/);

    await age(ids.branch);
    const in2 = await scan(tok.branch, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch, clientEventId: uuid() });
    expect(in2.type).toBe('in');
    await age(ids.branch);
    const out2 = await scan(tok.branch, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch, clientEventId: uuid() });
    expect(out2.type).toBe('out');
    const u2 = (await (att.undoAttendance as Call)({ data: { token: tok.branch } })) as { undone: string };
    expect(u2.undone).toBe('out');
    s = (await sessionsOf(ids.branch)).find(x => x.id === out2.sessionId)!;
    expect(s.checkOutAt).toBeNull();
    expect(s.status).toBe('open');
    expect((await home(tok.branch)).open?.id).toBe(s.id);
    // an event older than two minutes cannot be undone
    await age(ids.branch, 5);
    await sql(`UPDATE "attendance_events" SET "at" = now() - interval '5 minutes' WHERE "staffId" = $1`, [ids.branch]);
    await expect((att.undoAttendance as Call)({ data: { token: tok.branch } })).rejects.toThrow(/مهلت/);
    expect((await sessionsOf(ids.branch)).length).toBe(2); // first (undone) day + the reopened one; nothing was ever deleted
    expect((await eventsOf(ids.branch)).length).toBeGreaterThanOrEqual(4);
  });

  it('manual correction needs a reason, is audit-logged, keeps the original rows and respects RBAC', async () => {
    await clean(ids.branch);
    const today = tehranToday();
    await expect((att.saveManualAttendance as Call)({ data: { token: tok.keeper, staffId: ids.branch, locationId: siteA, date: today, inTime: '08:00', outTime: '16:00', reason: 'فراموشی' } })).rejects.toThrow(/دسترسی/);
    await expect((att.saveManualAttendance as Call)({ data: { token: tok.admin, staffId: ids.branch, locationId: siteA, date: today, inTime: '08:00', outTime: '07:00', reason: 'اشتباه' } })).rejects.toThrow(/بعد از ورود/);
    await expect((att.saveManualAttendance as Call)({ data: { token: tok.admin, staffId: ids.admin, locationId: siteA, date: today, inTime: '08:00', outTime: '16:00', reason: 'مشمول نیست' } })).rejects.toThrow(/مشمول/);
    const m = (await (att.saveManualAttendance as Call)({ data: { token: tok.admin, staffId: ids.branch, locationId: siteA, date: today, inTime: '08:00', outTime: '16:00', reason: 'فراموشی ثبت خروج' } })) as { sessionId: string };
    let s = (await sessionsOf(ids.branch)).find(x => x.id === m.sessionId)!;
    expect(s.status).toBe('manual');
    expect(s.durationMin).toBe(480);
    const evs = await eventsOf(ids.branch);
    expect(evs.length).toBe(2);
    expect(evs.every(e => e.createdVia === 'manual' && e.status === 'manual' && e.correctedBy === ids.admin && e.correctionReason === 'فراموشی ثبت خروج')).toBe(true);
    expect(await auditLike('ثبت دستی')).toBeGreaterThanOrEqual(1);

    // correcting the session keeps the original in/out events untouched
    const corrected = (await (att.saveManualAttendance as Call)({ data: { token: tok.admin, staffId: ids.branch, locationId: siteA, date: today, inTime: '08:30', outTime: '16:30', reason: 'ورود از ۸:۳۰ درست است', sessionId: m.sessionId } })) as { sessionId: string };
    expect(corrected.sessionId).toBe(m.sessionId);
    s = (await sessionsOf(ids.branch)).find(x => x.id === m.sessionId)!;
    expect(s.status).toBe('manual');
    expect(s.durationMin).toBe(480);
    expect(s.flags).toContain('manual');
    const evsAfter = await eventsOf(ids.branch);
    expect(evsAfter.length).toBe(2);
    expect(evsAfter.map(e => e.type).sort()).toEqual(['in', 'out']);
    const prevTime = await sql(`SELECT "summary" FROM "AuditLog" WHERE "locationId" = $1 AND "summary" ILIKE '%قبلاً ۰۸:۰۰–۱۶:۰۰%'`, [siteA]);
    expect(prevTime.rows.length).toBeGreaterThanOrEqual(1);
    expect(await auditLike('اصلاح دستی')).toBeGreaterThanOrEqual(1);

    // an open manual session blocks a second open entry
    await clean(ids.branch2);
    await (att.saveManualAttendance as Call)({ data: { token: tok.admin, staffId: ids.branch2, locationId: siteA, date: today, inTime: '09:00', reason: 'ورود دستی بدون خروج' } });
    await expect((att.saveManualAttendance as Call)({ data: { token: tok.admin, staffId: ids.branch2, locationId: siteA, date: today, inTime: '10:00', reason: 'دومین ورود باز' } })).rejects.toThrow(/حضور باز/);
  });

  it('retention cleanup clears raw coordinates after the retention window and keeps inside/distance', async () => {
    await clean(ids.branch2);
    await approveDevice(ids.branch2, dev.branch2);
    await scan(tok.branch2, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch2, clientEventId: uuid() });
    await age(ids.branch2);
    await scan(tok.branch2, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch2, clientEventId: uuid() });
    const before = await eventsOf(ids.branch2);
    expect(before.filter(e => e.lat !== null).length).toBe(2);
    await sql(`UPDATE "attendance_events" SET "at" = now() - interval '400 days' WHERE "staffId" = $1`, [ids.branch2]);
    const m = (await (att.runAttendanceMaintenance as Call)({ data: { token: tok.admin } })) as { purged: number };
    expect(m.purged).toBeGreaterThanOrEqual(2);
    const after = await eventsOf(ids.branch2);
    expect(after.length).toBe(before.length);
    for (const e of after) {
      expect(e.lat).toBeNull();
      expect(e.lng).toBeNull();
      expect(e.accuracy).toBeNull();
      expect(e.inside).toBe(true);
      expect(e.distance).not.toBeNull();
    }
    expect(await auditAny('پاک‌سازی مختصات خام')).toBeGreaterThanOrEqual(1);
    const m2 = (await (att.runAttendanceMaintenance as Call)({ data: { token: tok.admin } })) as { purged: number };
    expect(m2.purged).toBe(0);
  });

  it('shifts, assignments, holidays and the monthly/absence/site reports (Jalali day sheet)', async () => {
    const today = tehranToday();
    const shiftName = `${tag}-صبح اداری`;
    await expect((att.saveAttendanceShift as Call)({ data: { token: tok.keeper, name: 'xy', startMin: 480, endMin: 960, graceLateMin: 0, graceEarlyMin: 0, days: [0] } })).rejects.toThrow(/دسترسی/);
    await expect((att.saveAttendanceShift as Call)({ data: { token: tok.admin, name: 'بدون روز', startMin: 480, endMin: 960, graceLateMin: 0, graceEarlyMin: 0, days: [] } })).rejects.toThrow();
    const sh = (await (att.saveAttendanceShift as Call)({ data: { token: tok.admin, name: shiftName, startMin: 480, endMin: 960, graceLateMin: 10, graceEarlyMin: 10, days: [0, 1, 2, 3, 4, 5, 6], locationId: siteA } })) as { id: string };
    await expect((att.saveAttendanceAssignment as Call)({ data: { token: tok.admin, roleId: 'branch', shiftId: sh.id, fromDate: '', toDate: '' } })).resolves.toMatchObject({ ok: true });
    try {
      // one present-late day for branch2, no sessions for branch (absent)
      await clean(ids.branch2);
      await clean(ids.branch);
      await (att.saveManualAttendance as Call)({ data: { token: tok.admin, staffId: ids.branch2, locationId: siteA, date: today, inTime: '08:15', outTime: '16:00', reason: 'ورود با ۵ دقیقه تاخیر' } });
      const rep = await report(tok.keeper, { from: today, to: today });
      expect(rep.rows.length).toBeGreaterThanOrEqual(2);
      const b2 = rep.rows.find((r: { staffId: string }) => r.staffId === ids.branch2);
      expect(b2.shiftName).toBe(shiftName);
      expect(b2.summary.daysPresent).toBe(1);
      expect(b2.summary.lateMin).toBe(5);
      expect(b2.summary.totalMin).toBe(465);
      const b1 = rep.rows.find((r: { staffId: string }) => r.staffId === ids.branch);
      expect(b1.summary.daysAbsent).toBe(1);
      expect(b1.summary.daysPresent).toBe(0);
      // location filter: keeper cannot read site B
      await expect(report(tok.keeper, { from: today, to: today, locationId: siteB })).rejects.toThrow(/دسترسی/);
      // single staff detail includes the Jalali day sheet
      const one = await report(tok.keeper, { from: today, to: today, staffId: ids.branch2 });
      expect(one.daysByStaff[ids.branch2][0].state).toBe('late');
      expect(one.byRole.some((g: { key: string }) => g.key === 'branch')).toBe(true);
      expect(one.byLocation.some((g: { key: string }) => g.key === siteA)).toBe(true);

      // holiday: today becomes a holiday → no presence counted, no absence
      const hd = (await (att.saveAttendanceHoliday as Call)({ data: { token: tok.admin, date: today, title: `${tag}-تعطیلی` } })) as { ok: boolean };
      expect(hd.ok).toBe(true);
      const repH = await report(tok.keeper, { from: today, to: today });
      const b1h = repH.rows.find((r: { staffId: string }) => r.staffId === ids.branch);
      expect(b1h.summary.daysHoliday).toBe(1);
      expect(b1h.summary.daysAbsent).toBe(0);
      const holRow = (await sql(`SELECT id FROM "attendance_holidays" WHERE "date" = $1 AND "title" LIKE $2`, [today, `${tag}%`])).rows[0];
      await (att.removeAttendanceHoliday as Call)({ data: { token: tok.admin, id: holRow.id } });
      const holAfter = (await sql(`SELECT "active" FROM "attendance_holidays" WHERE id = $1`, [holRow.id])).rows[0];
      expect(holAfter.active).toBe(false);
    } finally {
      const asg = (await sql(`SELECT id FROM "attendance_assignments" WHERE "roleId" = 'branch' AND "shiftId" = $1`, [sh.id])).rows;
      for (const a of asg) await (att.removeAttendanceAssignment as Call)({ data: { token: tok.admin, id: a.id } });
    }

    // report kinds through getReport (RBAC + rows)
    const r1 = (await (reportsFn.getReport as Call)({ data: { token: tok.admin, kind: 'attMonthly', from: today, to: today } })) as { columns: string[]; rows: (string | number)[][] };
    expect(r1.columns).toContain('ساعت کارکرد');
    expect(r1.rows.some(r => String(r[0]).includes('branch2'))).toBe(true);
    const r2 = (await (reportsFn.getReport as Call)({ data: { token: tok.keeper, kind: 'attAbsence' } })) as { columns: string[]; rows: (string | number)[][] };
    expect(r2.columns).toContain('تاریخ‌های غیبت');
    expect(Array.isArray(r2.rows)).toBe(true);
    const r3 = (await (reportsFn.getReport as Call)({ data: { token: tok.viewer, kind: 'attSites', from: today, to: today } })) as { columns: string[]; rows: (string | number)[][] };
    expect(r3.rows.some(r => r[0] === 'محل')).toBe(true);
    expect(r3.rows.some(r => r[0] === 'نقش')).toBe(true);
    const r4 = (await (reportsFn.getReport as Call)({ data: { token: tok.admin, kind: 'attPresent' } })) as { columns: string[]; rows: (string | number)[][] };
    expect(r4.columns).toContain('ثبت ورود');
    await expect((reportsFn.getReport as Call)({ data: { token: tok.branch, kind: 'attMonthly' } })).rejects.toThrow(/دسترسی/);
  });

  it('QR direction: enter-only / exit-only codes enforce the order and a general code does both', async () => {
    await clean(ids.branch);
    const pIn = (await (att.saveAttendancePoint as Call)({ data: { token: tok.admin, locationId: siteA, name: `${tag}-درب ورود`, mode: 'fixed', direction: 'in' } })) as { id: string; code: string };
    const pOut = (await (att.saveAttendancePoint as Call)({ data: { token: tok.admin, locationId: siteA, name: `${tag}-درب خروج`, mode: 'fixed', direction: 'out' } })) as { id: string; code: string };
    try {
      await approveDevice(ids.branch, dev.branch);
      const mk = (code: string, extra: Record<string, unknown> = {}) => scan(tok.branch, { code, ...IN, accuracy: 12, deviceId: dev.branch, clientEventId: uuid(), ...extra });
      await expect(mk(pOut.code)).rejects.toThrow(/فقط برای ثبت خروج/);
      const inR = await mk(pIn.code);
      expect(inR.type).toBe('in');
      expect(inR.status).toBe('ok');
      await expect(mk(pIn.code)).rejects.toThrow(/فقط برای ثبت ورود/);
      await age(ids.branch);
      const outR = await mk(pOut.code, { accuracy: 13 });
      expect(outR.type).toBe('out');
      expect(outR.status).toBe('ok');
      await age(ids.branch);
      await expect(mk(pOut.code)).rejects.toThrow(/فقط برای ثبت خروج/);
      // resolve + admin list report the direction; points created without one default to «both»
      const res = (await (att.resolveAttendanceCode as Call)({ data: { token: tok.branch, code: pOut.code } })) as { point: { direction: string } };
      expect(res.point.direction).toBe('out');
      const adm = await adminGet(tok.keeper);
      expect(adm.points.find((p: { id: string }) => p.id === pIn.id).direction).toBe('in');
      expect(adm.points.find((p: { id: string }) => p.id === pOut.id).direction).toBe('out');
      expect(adm.points.find((p: { id: string }) => p.id === pFixed.id).direction).toBe('both');
      // editing the direction writes an audit entry and an invalid value is rejected by the validator
      await (att.saveAttendancePoint as Call)({ data: { token: tok.admin, id: pOut.id, locationId: siteA, name: `${tag}-درب خروج`, mode: 'fixed', direction: 'both' } });
      expect(await auditAny('فقط خروج')).toBeGreaterThanOrEqual(1);
      await expect((att.saveAttendancePoint as Call)({ data: { token: tok.admin, locationId: siteA, name: 'نامعتبر', mode: 'fixed', direction: 'sideways' } })).rejects.toThrow();
      await age(ids.branch);
      const both = await mk(pOut.code, { accuracy: 14 });
      expect(both.type).toBe('in');
      expect(both.status).toBe('ok');
    } finally {
      await sql(`DELETE FROM "attendance_points" WHERE id = ANY($1)`, [[pIn.id, pOut.id]]);
    }
  });

  it('photo/video proof: required mode refuses a scan without proof; proof is stored, readable and purged by retention', async () => {
    await clean(ids.branch2);
    const b64 = (s: string, repeat: number) => Buffer.from(s.repeat(repeat)).toString('base64');
    const photo = () => ({ kind: 'photo', data: `data:image/jpeg;base64,${b64('proof-data-', 30)}` });
    const video = () => ({ kind: 'video', data: `data:video/webm;base64,${b64('proof-video-', 60)}`, durationSec: 3 });
    const mk = (extra: Record<string, unknown> = {}) => scan(tok.branch2, { code: pFixed.code, ...IN, accuracy: 12, deviceId: dev.branch2, clientEventId: uuid(), ...extra });
    await save({ attendanceProofRequired: true });
    try {
      await approveDevice(ids.branch2, dev.branch2);
      await expect(mk()).rejects.toThrow(/عکس یا فیلم برای ثبت حضور الزامی/);
      await expect(mk({ proof: { kind: 'photo', data: `data:text/plain;base64,${b64('x', 40)}` } })).rejects.toThrow(/فرمت عکس/);
      await expect(mk({ proof: { kind: 'photo', data: `data:image/jpeg;base64,${'A'.repeat(2_800_000)}` } })).rejects.toThrow(/حجم عکس/);
      await expect(mk({ proof: { kind: 'video', data: `data:video/x-msvideo;base64,${b64('v', 60)}` } })).rejects.toThrow(/فرمت فیلم/);
      // refused attempts leave no event behind
      expect((await eventsOf(ids.branch2)).length).toBe(0);
      const r1 = await mk({ proof: photo() });
      expect(r1.type).toBe('in');
      expect(r1.status).toBe('ok');
      expect(r1.proofKind).toBe('photo');
      const rows1 = (await sql(`SELECT * FROM "attendance_proofs" WHERE "eventId" = $1`, [r1.eventId])).rows;
      expect(rows1.length).toBe(1);
      expect(rows1[0].kind).toBe('photo');
      expect(rows1[0].mimeType).toBe('image/jpeg');
      expect(Number(rows1[0].size)).toBeGreaterThan(100);
      expect(String(rows1[0].data)).toMatch(/^data:image\/jpeg;base64,/);
      // authenticated media endpoint (D5): RBAC + payload; branch (self only) is refused
      const { handleMediaHttp } = await import('../../src/lib/media-http.server');
      const proofReq = (token: string) => new Request(`http://localhost/api/media/proof/${r1.eventId}`, { headers: { authorization: `Bearer ${token}` } });
      const got = await handleMediaHttp('proof', String(r1.eventId), proofReq(tok.keeper));
      expect(got.status).toBe(200);
      expect(got.headers.get('content-type')).toBe('image/jpeg');
      expect(got.headers.get('x-media-kind')).toBe('photo');
      expect(Buffer.from(await got.arrayBuffer()).equals(Buffer.from(photo().data.split(',')[1], 'base64'))).toBe(true);
      expect((await handleMediaHttp('proof', String(r1.eventId), proofReq(tok.branch2))).status).toBe(403);
      // exit with a short video proof
      await age(ids.branch2);
      const r2 = await mk({ proof: video(), accuracy: 13 });
      expect(r2.type).toBe('out');
      expect(r2.status).toBe('ok');
      expect(r2.proofKind).toBe('video');
      const rows2 = (await sql(`SELECT * FROM "attendance_proofs" WHERE "eventId" = $1`, [r2.eventId])).rows;
      expect(rows2.length).toBe(1);
      expect(rows2[0].kind).toBe('video');
      expect(rows2[0].mimeType).toBe('video/webm');
      expect(Number(rows2[0].durationSec)).toBe(3);
      // retention: content is cleared, the row itself stays, and the viewer gets a clear Persian message
      await sql(`UPDATE "attendance_proofs" SET "createdAt" = now() - interval '400 days' WHERE "staffId" = $1`, [ids.branch2]);
      const m = (await (att.runAttendanceMaintenance as Call)({ data: { token: tok.admin } })) as { purged: number; purgedProofs: number };
      expect(m.purgedProofs).toBeGreaterThanOrEqual(2);
      const after = (await sql(`SELECT "data", "kind" FROM "attendance_proofs" WHERE "staffId" = $1`, [ids.branch2])).rows;
      expect(after.length).toBe(2);
      for (const p of after) {
        expect(p.data).toBeNull();
        expect(p.kind).toBeTruthy();
      }
      const vanished = await handleMediaHttp('proof', String(r1.eventId), proofReq(tok.keeper));
      expect(vanished.status).toBe(404);
      expect(((await vanished.json()) as { message: string }).message).toMatch(/پیدا نشد یا پس از مدت نگهداری/);
      expect(await auditAny('پاک‌سازی مختصات خام')).toBeGreaterThanOrEqual(1);
      // optional mode: a scan without proof is accepted again and has no proofKind
      await save({ attendanceProofRequired: false });
      await age(ids.branch2);
      const r3 = await mk({ accuracy: 14 });
      expect(r3.type).toBe('in');
      expect(r3.status).toBe('ok');
      expect(r3.proofKind).toBeNull();
    } finally {
      await save({ attendanceProofRequired: false }).catch(() => {});
    }
  });

  it('location geo: farm → hall hierarchy stores coordinates and mirrors them into a site geofence', async () => {
    const farm = (await (adminFn.saveLocation as Call)({ data: { token: tok.admin, name: `${tag}-مزرعه`, kind: 'farm', parentId: '', isCentral: false, active: true, lat: 35.71, lng: 51.41, radiusM: 300 } })) as { ok: boolean; id: string };
    const hall = (await (adminFn.saveLocation as Call)({ data: { token: tok.admin, name: `${tag}-سالن۱`, kind: 'hall', parentId: farm.id, isCentral: false, active: true, lat: 35.711, lng: 51.411, radiusM: 80 } })) as { ok: boolean; id: string };
    const room = (await (adminFn.saveLocation as Call)({ data: { token: tok.admin, name: `${tag}-اتاق`, kind: 'room', parentId: farm.id, isCentral: false, active: true, lat: null, lng: null, radiusM: null } })) as { ok: boolean; id: string };
    try {
      // a hall cannot be nested under another child: the parent must be a root
      await expect((adminFn.saveLocation as Call)({ data: { token: tok.admin, name: `${tag}-نامعتبر`, kind: 'hall', parentId: hall.id, isCentral: false, active: true } })).rejects.toThrow(/والد نامعتبر/);
      // latitude without longitude is refused
      await expect((adminFn.saveLocation as Call)({ data: { token: tok.admin, name: `${tag}-ناقص`, kind: 'hall', parentId: farm.id, isCentral: false, active: true, lat: 35.7, lng: null } })).rejects.toThrow(/عرض و طول جغرافیایی/);
      const locs = (await (adminFn.listLocationsAdmin as Call)({ data: { token: tok.admin } })) as { id: string; name: string; kind: string; parentId: string; lat: number | null; lng: number | null; radiusM: number | null }[];
      const f1 = locs.find(l => l.id === farm.id);
      expect(f1).toMatchObject({ kind: 'farm', parentId: '', lat: 35.71, lng: 51.41, radiusM: 300 });
      const h1 = locs.find(l => l.id === hall.id);
      expect(h1).toMatchObject({ kind: 'hall', parentId: farm.id, lat: 35.711, lng: 51.411, radiusM: 80 });
      const r1 = locs.find(l => l.id === room.id);
      expect(r1).toMatchObject({ kind: 'room', parentId: farm.id, lat: null, lng: null, radiusM: null });
      const fenceOf = async (id: string) => (await sql(`SELECT * FROM "Geofences" WHERE "scopeType" = 'site' AND "scopeId" = $1`, [id])).rows[0];
      const ff = await fenceOf(farm.id);
      expect(ff).toBeTruthy();
      expect(Number(ff.lat)).toBeCloseTo(35.71, 5);
      expect(Number(ff.lng)).toBeCloseTo(51.41, 5);
      expect(Number(ff.radiusM)).toBe(300);
      expect(ff.active).toBe(true);
      const hf = await fenceOf(hall.id);
      expect(hf).toBeTruthy();
      expect(Number(hf.lat)).toBeCloseTo(35.711, 5);
      expect(Number(hf.radiusM)).toBe(80);
      // default radius when coordinates are given without one
      const hall2 = (await (adminFn.saveLocation as Call)({ data: { token: tok.admin, id: hall.id, name: `${tag}-سالن۱`, kind: 'hall', parentId: farm.id, isCentral: false, active: true, lat: 35.712, lng: 51.412 } })) as { ok: boolean; id: string };
      expect(hall2.ok).toBe(true);
      const hf2 = await fenceOf(hall.id);
      expect(hf2.id).toBe(hf.id);
      expect(Number(hf2.radiusM)).toBe(150);
      expect(Number(hf2.lat)).toBeCloseTo(35.712, 5);
      // clearing the coordinates deactivates the mirrored fence (the row is kept)
      await (adminFn.saveLocation as Call)({ data: { token: tok.admin, id: hall.id, name: `${tag}-سالن۱`, kind: 'hall', parentId: farm.id, isCentral: false, active: true, lat: null, lng: null, radiusM: null } });
      const hf3 = await fenceOf(hall.id);
      expect(hf3.id).toBe(hf.id);
      expect(hf3.active).toBe(false);
      // the room without coordinates gets no fence
      expect(await fenceOf(room.id)).toBeUndefined();
      // audit entries mention the coordinates
      expect(await auditAny('موقعیت 35.71000')).toBeGreaterThanOrEqual(1);
    } finally {
      await sql(`DELETE FROM "Geofences" WHERE "scopeId" = ANY($1)`, [[farm.id, hall.id, room.id]]);
      await sql(`DELETE FROM "Locations" WHERE id = ANY($1)`, [[farm.id, hall.id, room.id]]);
      await sql(`DELETE FROM "AuditLog" WHERE "summary" LIKE $1`, [`%${tag}-%`]);
    }
  });
});

