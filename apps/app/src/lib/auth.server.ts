import { zite } from 'zitejs/db';
import { ZiteError } from 'zitejs/start';
import { ROLE_NAMES, type Role } from './constants';
import { sha256 } from './crypto.server';
import { effectivePermissions, parsePermissions, permissionsForBase, type PermKey } from './permissions';

export type Staff = {
  id: string;
  name: string;
  phone: string;
  /** Permission level (one of the four built-in ones). A custom role maps onto one of these. */
  role: Role;
  locationIds: string[];
  mustChangePassword: boolean;
  /** Custom role (e.g. دامپزشک، کارگر) or '' for a built-in one. */
  customRoleId: string;
  roleTitle: string;
  geoRequired: boolean;
  canConsume: boolean;
  canRequest: boolean;
  /** C12: effective permission matrix (always within the base pattern; deny-by-default). */
  permissions: PermKey[];
  /** C12: locations the custom role itself is limited to (empty = no extra limit). */
  roleLocations: string[];
  /** Section H: whether this role is subject to attendance check-in/check-out. */
  attendanceTracked: boolean;
};

/** Built-in roles subject to attendance: field staff are tracked, the system admin and the read-only viewer are not. */
export const BASE_ATTENDANCE_TRACKED: Record<Role, boolean> = { admin: false, keeper: true, branch: true, viewer: false };

/** Resolves a staff row's custom role into the effective permissions. */
export async function resolveRole(s: { role?: string; customRoleId?: string }) {
  const base = ((s.role as Role) ?? 'viewer') as Role;
  const custom = s.customRoleId ? await zite.roles.findOne({ id: s.customRoleId }) : undefined;
  if (custom && custom.active !== false && !custom.deletedAt) {
    const role = (['admin', 'keeper', 'branch', 'viewer'].includes(custom.baseRole ?? '') ? custom.baseRole : base) as Role;
    const permissions = effectivePermissions(role, parsePermissions(custom.permissions), { canConsume: custom.canConsume !== false, canRequest: custom.canRequest !== false });
    return {
      role,
      customRoleId: custom.id,
      roleTitle: custom.name ?? ROLE_NAMES[role],
      geoRequired: custom.geoRequired === true,
      canConsume: permissions.includes('consume'),
      canRequest: permissions.includes('request'),
      permissions,
      roleLocations: parseIds(custom.locationIds),
      attendanceTracked: custom.attendanceTracked !== false,
    };
  }
  const permissions = permissionsForBase(base);
  return { role: base, customRoleId: '', roleTitle: ROLE_NAMES[base] ?? base, geoRequired: true, canConsume: permissions.includes('consume'), canRequest: permissions.includes('request'), permissions, roleLocations: [] as string[], attendanceTracked: BASE_ATTENDANCE_TRACKED[base] };
}
export type Loc = { id: string; name: string; kind: string; parentId: string; isCentral: boolean; active: boolean; lat?: number | null; lng?: number | null; radiusM?: number | null };

export const parseIds = (s?: string): string[] => {
  try {
    const v = JSON.parse(s || '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};

export async function allLocations(): Promise<Loc[]> {
  const { records } = await zite.locations.findAll({ limit: 500 });
  return records.map(l => ({
    id: l.id,
    name: l.name ?? '',
    kind: l.kind ?? 'warehouse',
    parentId: l.parentId ?? '',
    isCentral: Boolean(l.isCentral),
    active: l.active !== false,
    lat: typeof l.lat === 'number' ? l.lat : null,
    lng: typeof l.lng === 'number' ? l.lng : null,
    radiusM: typeof l.radiusM === 'number' ? l.radiusM : null,
  }));
}

export type Ctx = { staff: Staff; locs: Loc[]; allowed: Loc[]; loc?: Loc };

/** Resolves the session token to a staff member, enforcing role and location access. */
export async function requireStaff(token: string, opts: { roles?: Role[]; loc?: string; allowPendingPassword?: boolean; perm?: PermKey } = {}): Promise<Ctx> {
  const session = token ? await zite.sessions.findOne({ filters: { token: await sha256(token) } }) : undefined;
  if (!session || !session.expiresAt || Date.parse(session.expiresAt) < Date.now()) {
    throw new ZiteError('UNAUTHORIZED', 'نشست شما منقضی شده؛ دوباره وارد شوید');
  }
  const [s, locs] = await Promise.all([zite.staff.findOne({ id: session.staffId }), allLocations()]);
  if (!s || s.active === false) throw new ZiteError('UNAUTHORIZED', 'حساب کاربری غیرفعال است');
  const staff: Staff = { id: s.id, name: s.name ?? '', phone: s.phone ?? '', locationIds: parseIds(s.locationIds), mustChangePassword: Boolean(s.mustChangePassword), ...(await resolveRole(s)) };
  if (staff.mustChangePassword && !opts.allowPendingPassword) throw new ZiteError('FORBIDDEN', 'ابتدا رمز موقت خود را عوض کنید');
  const active = locs.filter(l => l.active);
  const baseAllowed =
    staff.role === 'admin' || staff.role === 'viewer'
      ? active
      : active.filter(l => staff.locationIds.includes(l.id));
  // C12: a custom role may narrow the user's locations further (role-level scope).
  const allowed = staff.customRoleId && staff.roleLocations.length ? baseAllowed.filter(l => staff.roleLocations.includes(l.id)) : baseAllowed;
  if (opts.roles && !opts.roles.includes(staff.role)) throw new ZiteError('FORBIDDEN', 'به این عملیات دسترسی ندارید');
  if (opts.perm && !staff.permissions.includes(opts.perm)) throw new ZiteError('FORBIDDEN', `نقش «${staff.roleTitle}» به این عملیات دسترسی ندارد`);
  let loc: Loc | undefined;
  if (opts.loc !== undefined) {
    loc = allowed.find(l => l.id === opts.loc);
    if (!loc) throw new ZiteError('FORBIDDEN', 'به این محل دسترسی ندارید');
  }
  return { staff, locs, allowed, loc };
}

/** Admins and viewers see every location; everyone else only their assigned ones (none assigned = nothing). */
export const seesAll = (s: Staff) => s.role === 'admin' || s.role === 'viewer';

export const WRITERS: Role[] = ['admin', 'keeper', 'branch'];
export const MANAGERS: Role[] = ['admin', 'keeper'];

/** Locations in the same warehouse group (parent + its storages). */
export function groupOf(loc: Loc, locs: Loc[]) {
  const root = loc.parentId || loc.id;
  return locs.filter(l => l.id === root || l.parentId === root);
}

export const locName = (locs: Loc[], id?: string) => locs.find(l => l.id === id)?.name ?? '—';
