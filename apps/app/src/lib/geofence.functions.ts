import { z } from 'zod';
import { publicFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { allLocations, locName, requireStaff } from './auth.server';
import { logEvent } from './inventory.server';
import { ROLE_NAMES, type Role } from './constants';

const tok = z.object({ token: z.string() });
const ROLES: Role[] = ['admin', 'keeper', 'branch', 'viewer'];

const fenceShape = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(80),
  scopeType: z.enum(['site', 'role']),
  scopeId: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusM: z.number().min(10).max(100_000),
  active: z.boolean(),
});

/** Lists every geofence with a human-readable scope — administrators only. */
export const listGeofences = publicFn({ method: 'GET', description: 'Lists geofences for the geofence screen (admin)' })
  .validator(tok)
  .handler(async ({ data }) => {
    await requireStaff(data.token, { roles: ['admin'] });
    const [rows, locs, roles] = await Promise.all([zite.geofences.findAll({ sort: [{ field: 'createdAt', direction: 'desc' }], limit: 500 }), allLocations(), zite.roles.findAll({ limit: 500 })]);
    return rows.records.map(f => ({
      id: f.id,
      name: f.name ?? '',
      scopeType: (f.scopeType ?? 'site') as 'site' | 'role',
      scopeId: f.scopeId ?? '',
      scopeLabel: f.scopeType === 'role' ? ROLE_NAMES[(f.scopeId ?? '') as Role] ?? roles.records.find(r => r.id === f.scopeId)?.name ?? f.scopeId ?? '' : locName(locs, f.scopeId),
      lat: f.lat ?? 0,
      lng: f.lng ?? 0,
      radiusM: f.radiusM ?? 0,
      active: f.active !== false,
      createdAt: f.createdAt ?? '',
    }));
  });

/** Creates or updates one geofence — administrators only; changes land in the audit log. */
export const saveGeofence = publicFn({ method: 'POST', description: 'Creates or updates a geofence (admin)' })
  .validator(tok.extend({ fence: fenceShape }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'geofences-manage', roles: ['admin'] });
    const f = data.fence;
    if (f.scopeType === 'site') {
      const locs = await allLocations();
      if (!locs.some(l => l.id === f.scopeId)) throw new ZiteError('BAD_REQUEST', 'محل (سایت) انتخاب‌شده معتبر نیست');
    } else if (!ROLES.includes(f.scopeId as Role) && !(await zite.roles.findOne({ id: f.scopeId }))) {
      throw new ZiteError('BAD_REQUEST', 'نقش انتخاب‌شده معتبر نیست');
    }
    const record = { name: f.name, scopeType: f.scopeType, scopeId: f.scopeId, lat: f.lat, lng: f.lng, radiusM: f.radiusM, active: f.active };
    if (f.id) await zite.geofences.update({ id: f.id, record });
    else await zite.geofences.create({ record });
    const scope = f.scopeType === 'role' ? `نقش ${ROLE_NAMES[f.scopeId as Role] ?? (await zite.roles.findOne({ id: f.scopeId }))?.name ?? f.scopeId}` : `سایت ${locName(await allLocations(), f.scopeId)}`;
    await logEvent(staff, { type: 'admin', summary: `${f.id ? 'ویرایش' : 'تعریف'} محدودهٔ «${f.name}» برای ${scope} — شعاع ${Math.round(f.radiusM)} متر${f.active ? '' : ' (غیرفعال)'}` });
    return { ok: true };
  });

/** Deletes a geofence — administrators only. */
export const deleteGeofence = publicFn({ method: 'POST', description: 'Deletes a geofence (admin)' })
  .validator(tok.extend({ id: z.string().min(1) }))
  .handler(async ({ data }) => {
    const { staff } = await requireStaff(data.token, { perm: 'geofences-manage', roles: ['admin'] });
    const f = await zite.geofences.findOne({ id: data.id });
    if (!f) throw new ZiteError('NOT_FOUND', 'محدوده پیدا نشد');
    await zite.geofences.delete({ id: data.id });
    await logEvent(staff, { type: 'admin', summary: `حذف محدودهٔ «${f.name ?? ''}»` });
    return { ok: true };
  });
