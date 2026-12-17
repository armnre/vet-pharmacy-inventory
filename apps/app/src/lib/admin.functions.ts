import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { allLocations, parseIds, requireStaff } from './auth.server';
import { logEvent } from './inventory.server';
import { normDigits } from './jalali';
import { hashPassword, verifyPassword } from './password.server';

const tok = z.object({ token: z.string() });
const admin = async (token: string) => requireStaff(token, { roles: ['admin'] });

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
    const { staff: me } = await admin(data.token);
    const s = { ...data.staff };
    if (s.customRoleId) {
      const r = await zite.roles.findOne({ id: s.customRoleId });
      if (!r || r.active === false) throw new ZiteError('BAD_REQUEST', 'نقش انتخاب‌شده معتبر نیست');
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
    const { staff: me } = await admin(data.token);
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
    const { staff: me } = await admin(data.token);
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

export const saveLocation = publicFn({ method: 'POST', description: 'Creates or updates a warehouse, storage spot, branch or farm' })
  .validator(
    tok.extend({
      id: z.string().optional(),
      name: z.string().min(2),
      kind: z.enum(['warehouse', 'storage', 'branch', 'farm']),
      parentId: z.string(),
      isCentral: z.boolean(),
      active: z.boolean(),
    }),
  )
  .handler(async ({ data }) => {
    const { staff } = await admin(data.token);
    const locs = await allLocations();
    if (data.parentId && !locs.some(l => l.id === data.parentId && !l.parentId)) throw new ZiteError('BAD_REQUEST', 'والد نامعتبر است');
    if (data.parentId && data.parentId === data.id) throw new ZiteError('BAD_REQUEST', 'والد نامعتبر است');
    const record = { name: data.name.trim(), kind: data.kind, parentId: data.parentId, isCentral: data.isCentral, active: data.active };
    if (data.id) await zite.locations.update({ id: data.id, record });
    else await zite.locations.create({ record });
    await logEvent(staff, { type: 'admin', summary: `${data.id ? 'ویرایش' : 'افزودن'} محل ${data.name}` });
    return { ok: true };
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
      controlled: z.boolean().optional(),
      coldChain: z.boolean().optional(),
      supplierId: z.string().optional(),
      manufacturerId: z.string().optional(),
      active: z.boolean(),
    }),
  )
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { roles: ['admin', 'keeper'] });
    const { token, id, ...record } = data;
    void token;
    if (staff.role !== 'admin' && id) {
      const cur = await zite.items.findOne({ id });
      if ((cur?.withdrawalDays ?? 0) !== record.withdrawalDays) throw new ZiteError('FORBIDDEN', 'دوره منع مصرف را فقط مدیر تنظیم می‌کند');
      if (record.controlled !== undefined && Boolean(cur?.controlled) !== record.controlled) throw new ZiteError('FORBIDDEN', 'تحت کنترل بودن دارو را فقط مدیر تنظیم می‌کند');
    }
    if (id) await zite.items.update({ id, record });
    else await zite.items.create({ record });
    await logEvent(staff, { type: 'admin', summary: `${id ? 'ویرایش' : 'تعریف'} دارو ${record.name} · منع مصرف ${record.withdrawalDays} روز${record.unitPrice ? ` · قیمت واحد ${record.unitPrice}` : ''}` });
    return { ok: true };
  });

const BASE_ROLES = ['admin', 'keeper', 'branch', 'viewer'] as const;

export const listRoles = publicFn({ method: 'GET', description: 'Lists custom roles (vet, worker, farm manager…) with how many users have each' })
  .validator(tok)
  .handler(async ({ data }) => {
    await requireStaff(data.token);
    const [{ records }, { rows }] = await Promise.all([
      zite.roles.findAll({ sort: [{ field: 'name', direction: 'asc' }], limit: 500 }),
      zite.sql({ query: `SELECT "customRoleId" AS id, count(*)::int AS n FROM "Staff" WHERE "customRoleId" IS NOT NULL AND "customRoleId" <> '' GROUP BY 1` }),
    ]);
    const counts = new Map((rows as { id: string; n: number }[]).map(r => [r.id, r.n]));
    return records.map(r => ({ id: r.id, name: r.name ?? '', baseRole: (r.baseRole ?? 'branch') as (typeof BASE_ROLES)[number], geoRequired: r.geoRequired === true, canRequest: r.canRequest !== false, canConsume: r.canConsume !== false, description: r.description ?? '', active: r.active !== false, users: counts.get(r.id) ?? 0 }));
  });

export const saveRole = publicFn({ method: 'POST', description: 'Creates or updates a custom role and its permissions' })
  .validator(tok.extend({ id: z.string().optional(), name: z.string().trim().min(2).max(60), baseRole: z.enum(BASE_ROLES), geoRequired: z.boolean(), canRequest: z.boolean(), canConsume: z.boolean(), description: z.string().max(500), active: z.boolean() }))
  .handler(async ({ data }) => {
    const { staff: me } = await admin(data.token);
    const { token, id, ...record } = data;
    void token;
    const dup = await zite.roles.findOne({ filters: { name: record.name } });
    if (dup && dup.id !== id) throw new ZiteError('CONFLICT', 'نقشی با این نام وجود دارد');
    if (id) {
      await zite.roles.update({ id, record });
      // keep the users' permission level in step with the role
      const { records } = await zite.staff.findAll({ filters: { customRoleId: id }, limit: 2000, fields: ['role'] });
      const stale = records.filter(s => s.role !== record.baseRole);
      await Promise.all(stale.map(s => zite.staff.update({ id: s.id, record: { role: record.baseRole } })));
    } else await zite.roles.create({ record });
    await logEvent(me, { type: 'admin', summary: `${id ? 'ویرایش' : 'ساخت'} نقش ${record.name}${record.geoRequired ? ' · ملزم به محدوده' : ''}` });
    return { ok: true };
  });

export const deleteRole = publicFn({ method: 'POST', description: 'Deletes a custom role that no user has' })
  .validator(tok.extend({ id: z.string() }))
  .handler(async ({ data }) => {
    const { staff: me } = await admin(data.token);
    const r = await zite.roles.findOne({ id: data.id });
    if (!r) throw new ZiteError('NOT_FOUND', 'نقش پیدا نشد');
    const used = await zite.staff.findOne({ filters: { customRoleId: data.id } });
    if (used) throw new ZiteError('CONFLICT', 'این نقش به کاربرانی داده شده؛ اول نقش آن‌ها را عوض کنید یا نقش را غیرفعال کنید');
    await zite.roles.delete({ id: data.id });
    await logEvent(me, { type: 'admin', summary: `حذف نقش ${r.name ?? ''}` });
    return { ok: true };
  });
