import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { allLocations, parseIds, BASE_ATTENDANCE_TRACKED, requireStaff } from './auth.server';
import { logEvent } from './inventory.server';
import { fa, normDigits } from './jalali';
import { hashPassword, verifyPassword } from './password.server';
import { ROLE_NAMES, type Role } from './constants';
import { allowedForBase, effectivePermissions, parsePermissions, permissionsForBase, PERM_TITLE, type PermKey } from './permissions';

const tok = z.object({ token: z.string() });
const admin = async (token: string, perm?: PermKey) => requireStaff(token, { roles: ['admin'], perm });

export const listStaff = publicFn({ method: 'GET', description: 'Lists staff accounts for the admin screen' })
  .validator(tok)
  .handler(async ({ data }) => {
    await admin(data.token);
    const { records } = await zite.staff.findAll({ sort: [{ field: 'name', direction: 'asc' }], limit: 500 });
    return records.map(s => ({ id: s.id, name: s.name ?? '', phone: s.phone ?? '', role: s.role ?? 'viewer', customRoleId: s.customRoleId ?? '', locationIds: parseIds(s.locationIds), active: s.active !== false }));
  });

const staffInput = z.object({
  name: z.string().min(2),
  phone: z.string().min(10),
  role: z.enum(['admin', 'keeper', 'branch', 'viewer']),
  customRoleId: z.string().optional(),
  locationIds: z.array(z.string()),
});

export const saveStaff = publicFn({ method: 'POST', description: 'Creates or updates a staff account' })
  .validator(tok.extend({ id: z.string().optional(), staff: staffInput }))
  .handler(async ({ data }) => {
    const { staff: me } = await admin(data.token, 'users-manage');
    const s = { ...data.staff };
    if (s.customRoleId) {
      const r = await zite.roles.findOne({ id: s.customRoleId });
      if (!r || r.active === false || r.deletedAt) throw new ZiteError('BAD_REQUEST', 'نقش انتخاب‌شده معتبر نیست');
      s.role = (r.baseRole ?? 'branch') as typeof s.role;
    }
    const phone = normDigits(s.phone).replace(/\D/g, '');
    if ((s.role === 'keeper' || s.role === 'branch') && !s.locationIds.length) throw new ZiteError('BAD_REQUEST', 'حداقل یک محل انتخاب کنید');
    const dup = await zite.staff.findOne({ filters: { phone } });
    if (dup && dup.id !== data.id) throw new ZiteError('CONFLICT', 'این شماره برای کاربر دیگری ثبت شده است');
    if (data.id === me.id && s.role !== 'admin') throw new ZiteError('BAD_REQUEST', 'نقش خودتان را نمی‌توانید تغییر دهید');
    const record = { name: s.name.trim(), phone, role: s.role, customRoleId: s.customRoleId || null, locationIds: JSON.stringify(s.role === 'admin' || s.role === 'viewer' ? [] : s.locationIds) };
    if (data.id) await zite.staff.update({ id: data.id, record });
    else await zite.staff.create({ record: { ...record, active: true } });
    await logEvent(me, { type: 'admin', summary: `${data.id ? 'ویرایش' : 'ساخت'} کاربر ${s.name}` });
    return { ok: true };
  });

/** Readable temporary password: no look-alike characters. */
function tempPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), b => abc[b % abc.length]).join('');
}

export const resetStaffPassword = publicFn({ method: 'POST', description: 'Gives a staff member a temporary password they must change at next sign-in' })
  .validator(tok.extend({ id: z.string() }))
  .handler(async ({ data }) => {
    const { staff: me } = await admin(data.token, 'users-manage');
    if (data.id === me.id) throw new ZiteError('BAD_REQUEST', 'رمز خودتان را از «تغییر رمز» عوض کنید؛ بازنشانی رمز فقط برای کاربران دیگر است');
    const s = await zite.staff.findOne({ id: data.id });
    if (!s) throw new ZiteError('NOT_FOUND', 'کاربر پیدا نشد');
    let username = s.username || (s.phone ?? '').replace(/\D/g, '');
    const dup = username ? await zite.staff.findOne({ filters: { username } }) : undefined;
    if (!username || (dup && dup.id !== s.id)) username = `u${(s.phone ?? '').replace(/\D/g, '').slice(-6) || s.id.slice(0, 6)}`;
    const password = tempPassword();
    await zite.staff.update({ id: s.id, record: { username, passwordHash: await hashPassword(password), mustChangePassword: true } });
    const { records: sessions } = await zite.sessions.findAll({ filters: { staffId: s.id }, limit: 500 });
    await Promise.all(sessions.map(r => zite.sessions.delete({ id: r.id })));
    await logEvent(me, { type: 'admin', summary: `رمز موقت برای ${s.name ?? ''}` });
    return { username, password };
  });

export const changeMyPassword = publicFn({ method: 'POST', description: 'Changes the signed-in staff member\'s username and password' })
  .validator(tok.extend({ current: z.string().max(200), username: z.string().min(3).max(50), password: z.string().min(8, { error: 'رمز حداقل ۸ کاراکتر باشد' }).max(200) }))
  .handler(async ({ data }) => {
    const { staff: me } = await requireStaff(data.token, { allowPendingPassword: true });
    const rec = await zite.staff.findOne({ id: me.id });
    if (rec?.passwordHash && !(await verifyPassword(data.current, rec.passwordHash))) throw new ZiteError('UNAUTHORIZED', 'رمز فعلی نادرست است');
    const username = data.username.trim().toLowerCase();
    const dup = await zite.staff.findOne({ filters: { username } });
    if (dup && dup.id !== me.id) throw new ZiteError('CONFLICT', 'این نام کاربری گرفته شده است');
    await zite.staff.update({ id: me.id, record: { username, passwordHash: await hashPassword(data.password), mustChangePassword: false } });
    await logEvent(me, { type: 'admin', summary: 'تغییر نام کاربری/رمز عبور' });
    return { ok: true };
  });

export const setStaffActive = publicFn({ method: 'POST', description: 'Activates or deactivates a staff account' })
  .validator(tok.extend({ id: z.string(), active: z.boolean() }))
  .handler(async ({ data }) => {
    const { staff: me } = await admin(data.token, 'users-manage');
    if (data.id === me.id) throw new ZiteError('BAD_REQUEST', 'حساب خودتان را نمی‌توانید غیرفعال کنید');
    const s = await zite.staff.update({ id: data.id, record: { active: data.active } });
    if (!data.active) {
      const { records } = await zite.sessions.findAll({ filters: { staffId: data.id }, limit: 200 });
      await Promise.all(records.map(r => zite.sessions.delete({ id: r.id })));
    }
    await logEvent(me, { type: 'admin', summary: `${data.active ? 'فعال‌سازی' : 'غیرفعال‌سازی'} کاربر ${s.fields.name ?? ''}` });
    return { ok: true };
  });

export const listLocationsAdmin = publicFn({ method: 'GET', description: 'Lists all locations for the admin screen' })
  .validator(tok)
  .handler(async ({ data }) => {
    await admin(data.token);
    return allLocations();
  });

export const saveLocation = publicFn({ method: 'POST', description: 'Creates or updates a warehouse, storage spot, branch, farm, hall or room' })
  .validator(
    tok.extend({
      id: z.string().optional(),
      name: z.string().min(2),
      kind: z.enum(['warehouse', 'storage', 'branch', 'farm', 'hall', 'room']),
      parentId: z.string(),
      isCentral: z.boolean(),
      active: z.boolean(),
      lat: z.number().min(-90).max(90).nullable().optional(),
      lng: z.number().min(-180).max(180).nullable().optional(),
      radiusM: z.number().min(10).max(100_000).nullable().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { staff } = await admin(data.token, 'locations-manage');
    const locs = await allLocations();
    if (data.parentId && !locs.some(l => l.id === data.parentId && !l.parentId)) throw new ZiteError('BAD_REQUEST', 'والد نامعتبر است');
    if (data.parentId && data.parentId === data.id) throw new ZiteError('BAD_REQUEST', 'والد نامعتبر است');
    const lat = typeof data.lat === 'number' ? data.lat : null;
    const lng = typeof data.lng === 'number' ? data.lng : null;
    if ((lat === null) !== (lng === null)) throw new ZiteError('BAD_REQUEST', 'عرض و طول جغرافیایی باید با هم وارد شوند');
    const radiusM = lat !== null ? (typeof data.radiusM === 'number' ? data.radiusM : 150) : null;
    const prev = data.id ? locs.find(l => l.id === data.id) : undefined;
    const record = { name: data.name.trim(), kind: data.kind, parentId: data.parentId, isCentral: data.isCentral, active: data.active, lat, lng, radiusM };
    const locId = data.id ?? (await zite.locations.create({ record })).id;
    if (data.id) await zite.locations.update({ id: data.id, record });
    // The location's position is mirrored as its site geofence so attendance/geo checks use the same coordinates.
    const { records: siteFences } = await zite.geofences.findAll({ filters: { scopeType: 'site', scopeId: locId }, limit: 20 });
    const linked = siteFences.find(f => f.name === record.name) ?? siteFences.find(f => f.name === prev?.name) ?? siteFences[0];
    if (lat !== null && lng !== null) {
      const fence = { name: record.name, scopeType: 'site', scopeId: locId, lat, lng, radiusM: radiusM ?? 150, active: data.active };
      if (linked) await zite.geofences.update({ id: linked.id, record: fence });
      else await zite.geofences.create({ record: fence });
    } else if (linked && linked.active !== false && (linked.name === record.name || linked.name === prev?.name)) {
      await zite.geofences.update({ id: linked.id, record: { name: linked.name ?? record.name, scopeType: 'site', scopeId: locId, lat: linked.lat ?? 0, lng: linked.lng ?? 0, radiusM: linked.radiusM ?? 150, active: false } });
    }
    await logEvent(staff, {
      type: 'admin',
      summary: `${data.id ? 'ویرایش' : 'افزودن'} محل ${data.name}${lat !== null && lng !== null ? ` — موقعیت ${lat.toFixed(5)}, ${lng.toFixed(5)} (شعاع ${Math.round(radiusM ?? 150)} متر)` : ''}`,
    });
    return { ok: true, id: locId };
  });

export const saveItem = publicFn({ method: 'POST', description: 'Creates or updates a drug in the catalog' })
  .validator(
    tok.extend({
      id: z.string().optional(),
      name: z.string().min(2),
      category: z.string(),
      unit: z.string(),
      minStock: z.number().int().min(0),
      storage: z.string(),
      withdrawalDays: z.number().int().min(0),
      unitPrice: z.number().min(0).optional(),
      reorderPoint: z.number().int().min(0).optional(),
      reorderQty: z.number().int().min(0).optional(),
      maxStock: z.number().int().min(0).optional(),
      supplierId: z.string().optional(),
      manufacturerId: z.string().optional(),
      active: z.boolean(),
    }),
  )
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { roles: ['admin', 'keeper'], perm: 'items-manage' });
    const { token, id, ...record } = data;
    void token;
    if (staff.role !== 'admin' && id) {
      const cur = await zite.items.findOne({ id });
      if ((cur?.withdrawalDays ?? 0) !== record.withdrawalDays) throw new ZiteError('FORBIDDEN', 'دوره منع مصرف را فقط مدیر تنظیم می‌کند');
    }
    if (id) await zite.items.update({ id, record });
    else await zite.items.create({ record });
    await logEvent(staff, { type: 'admin', summary: `${id ? 'ویرایش' : 'تعریف'} دارو ${record.name} · منع مصرف ${record.withdrawalDays} روز${record.unitPrice ? ` · قیمت واحد ${record.unitPrice}` : ''}` });
    return { ok: true };
  });

const BASE_ROLES = ['admin', 'keeper', 'branch', 'viewer'] as const;

export const listRoles = publicFn({ method: 'GET', description: 'Lists the four system roles and the custom roles with their permission matrix, location scope and user counts' })
  .validator(tok)
  .handler(async ({ data }) => {
    await admin(data.token);
    const [{ records }, { rows }, { rows: roleRows }] = await Promise.all([
      zite.roles.findAll({ sort: [{ field: 'name', direction: 'asc' }], limit: 500 }),
      zite.sql({ query: `SELECT "customRoleId" AS id, count(*)::int AS n FROM "Staff" WHERE COALESCE("customRoleId", '') <> '' GROUP BY 1` }),
      zite.sql({ query: `SELECT role AS id, count(*)::int AS n FROM "Staff" WHERE COALESCE("customRoleId", '') = '' GROUP BY 1` }),
    ]);
    const counts = new Map((rows as { id: string; n: number }[]).map(r => [r.id, r.n]));
    const baseCounts = new Map((roleRows as { id: string; n: number }[]).map(r => [r.id, r.n]));
    const system = BASE_ROLES.map(b => ({
      id: `system:${b}`,
      system: true,
      deletable: false,
      name: ROLE_NAMES[b],
      baseRole: b,
      geoRequired: true,
      attendanceTracked: BASE_ATTENDANCE_TRACKED[b],
      canRequest: permissionsForBase(b).includes('request'),
      canConsume: permissionsForBase(b).includes('consume'),
      permissions: permissionsForBase(b) as string[],
      locationIds: [] as string[],
      description: BASE_HINT[b],
      active: true,
      users: baseCounts.get(b) ?? 0,
    }));
    const custom = records.map(r => {
      const baseRole = (['admin', 'keeper', 'branch', 'viewer'].includes(r.baseRole ?? '') ? r.baseRole : 'branch') as Role;
      const explicit = parsePermissions(r.permissions) !== null;
      const permissions = effectivePermissions(baseRole, parsePermissions(r.permissions), { canConsume: r.canConsume !== false, canRequest: r.canRequest !== false });
      const deletedAt = r.deletedAt ? new Date(r.deletedAt as string).toISOString() : '';
      return {
        id: r.id,
        system: false,
        deletable: !deletedAt,
        name: r.name ?? '',
        baseRole,
        geoRequired: r.geoRequired === true,
        attendanceTracked: r.attendanceTracked !== false,
        canRequest: permissions.includes('request'),
        canConsume: permissions.includes('consume'),
        permissions: permissions as string[],
        /** false = saved before the permission matrix (effective permissions are derived from the base pattern). */
        explicit,
        locationIds: parseIds(r.locationIds),
        description: r.description ?? '',
        active: r.active !== false && !deletedAt,
        deletedAt,
        users: counts.get(r.id) ?? 0,
      };
    });
    return [...system, ...custom];
  });

const BASE_HINT: Record<(typeof BASE_ROLES)[number], string> = {
  admin: 'همه‌چیز در همه محل‌ها',
  keeper: 'ورود، ارسال و دریافت، مصرف در محل‌های خودش',
  branch: 'مصرف، دریافت جعبه و درخواست در محل‌های خودش',
  viewer: 'فقط مشاهده و گزارش',
};

export const saveRole = publicFn({ method: 'POST', description: 'Creates or updates a custom role: base pattern, permission matrix, location scope and the geofence tick' })
  .validator(
    tok.extend({
      id: z.string().optional(),
      name: z.string().trim().min(2).max(60),
      baseRole: z.enum(BASE_ROLES),
      geoRequired: z.boolean(),
      attendanceTracked: z.boolean().optional(),
      canRequest: z.boolean().optional(),
      canConsume: z.boolean().optional(),
      permissions: z.array(z.string()).optional(),
      locationIds: z.array(z.string()).optional(),
      description: z.string().max(500),
      active: z.boolean(),
    }),
  )
  .handler(async ({ data }) => {
    const { staff: me } = await admin(data.token, 'roles-manage');
    const { token, id, permissions: rawPerms, locationIds: rawLocs, canRequest: legacyReq, canConsume: legacyCon, ...rest } = data;
    void token;
    if (id?.startsWith('system:')) throw new ZiteError('FORBIDDEN', 'نقش‌های سیستمی قابل ویرایش نیستند');
    const dup = await zite.roles.findOne({ filters: { name: rest.name } });
    if (dup && dup.id !== id) throw new ZiteError('CONFLICT', 'نقشی با این نام وجود دارد');
    // C12: the matrix can never exceed what the base pattern allows (no privilege escalation).
    let effective: PermKey[];
    if (rawPerms !== undefined) {
      const allowed = new Set<string>(allowedForBase(rest.baseRole));
      const bad = rawPerms.find(p => !allowed.has(p));
      if (bad) throw new ZiteError('FORBIDDEN', `مجوز «${PERM_TITLE[bad as PermKey] ?? bad}» برای الگوی پایه «${ROLE_NAMES[rest.baseRole]}» مجاز نیست`);
      effective = effectivePermissions(rest.baseRole, [...new Set(rawPerms)]);
    } else {
      effective = effectivePermissions(rest.baseRole, null, { canConsume: legacyCon, canRequest: legacyReq });
    }
    const record: Record<string, unknown> = {
      ...rest,
      canConsume: effective.includes('consume'),
      canRequest: effective.includes('request'),
    };
    for (const k of Object.keys(record)) if (record[k] === undefined) delete record[k];
    if (rawPerms !== undefined) record.permissions = JSON.stringify(effective);
    if (rawLocs !== undefined) {
      const locs = [...new Set(rawLocs.filter(Boolean))];
      if (locs.length) {
        const known = new Set((await allLocations()).map(l => l.id));
        if (locs.some(l => !known.has(l))) throw new ZiteError('BAD_REQUEST', 'محل انتخاب‌شده معتبر نیست');
      }
      record.locationIds = JSON.stringify(locs);
    }
    if (id) {
      await zite.roles.update({ id, record });
      // keep the users' permission level in step with the role
      const { records } = await zite.staff.findAll({ filters: { customRoleId: id }, limit: 2000, fields: ['role'] });
      const stale = records.filter(s => s.role !== record.baseRole);
      await Promise.all(stale.map(s => zite.staff.update({ id: s.id, record: { role: rest.baseRole } })));
    } else {
      await zite.roles.create({ record: { ...record, locationIds: (record.locationIds as string | undefined) ?? '[]' } });
    }
    await logEvent(me, { type: 'admin', summary: `${id ? 'ویرایش' : 'ساخت'} نقش ${rest.name}${rest.geoRequired ? ' · ملزم به محدوده' : ''}${rest.attendanceTracked === true ? ' · مشمول حضور' : ''}${rawPerms !== undefined ? ` · ${fa(effective.length)} مجوز` : ''}` });
    return { ok: true };
  });

/** Soft delete: the role row is kept (active=false, deletedAt) so history and audit stay intact. */
export const deleteRole = publicFn({ method: 'POST', description: 'Deactivates a custom role (soft delete); the row is never removed' })
  .validator(tok.extend({ id: z.string() }))
  .handler(async ({ data }) => {
    const { staff: me } = await admin(data.token, 'roles-manage');
    if (data.id.startsWith('system:')) throw new ZiteError('FORBIDDEN', 'نقش‌های سیستمی قابل حذف یا غیرفعال‌سازی نیستند');
    const r = await zite.roles.findOne({ id: data.id });
    if (!r || r.deletedAt) throw new ZiteError('NOT_FOUND', 'نقش پیدا نشد');
    const used = await zite.staff.findOne({ filters: { customRoleId: data.id } });
    if (used) throw new ZiteError('CONFLICT', 'این نقش به کاربرانی داده شده؛ اول نقش آن‌ها را عوض کنید یا نقش را غیرفعال کنید');
    await zite.roles.update({ id: data.id, record: { active: false, deletedAt: new Date().toISOString() } });
    await logEvent(me, { type: 'admin', summary: `غیرفعال‌سازی (حذف نرم) نقش ${r.name ?? ''}` });
    return { ok: true };
  });
