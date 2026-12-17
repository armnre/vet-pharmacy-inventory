import { zite } from 'zitejs/db';
import { ZiteError } from 'zitejs/start';
import type { Role } from './constants';
import { sha256 } from './crypto.server';

export type Staff = { id: string; name: string; phone: string; role: Role; locationIds: string[]; mustChangePassword: boolean };
export type Loc = { id: string; name: string; kind: string; parentId: string; isCentral: boolean; active: boolean };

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
  }));
}

export type Ctx = { staff: Staff; locs: Loc[]; allowed: Loc[]; loc?: Loc };

/** Resolves the session token to a staff member, enforcing role and location access. */
export async function requireStaff(token: string, opts: { roles?: Role[]; loc?: string; allowPendingPassword?: boolean } = {}): Promise<Ctx> {
  const session = token ? await zite.sessions.findOne({ filters: { token: await sha256(token) } }) : undefined;
  if (!session || !session.expiresAt || Date.parse(session.expiresAt) < Date.now()) {
    throw new ZiteError('UNAUTHORIZED', 'نشست شما منقضی شده؛ دوباره وارد شوید');
  }
  const [s, locs] = await Promise.all([zite.staff.findOne({ id: session.staffId }), allLocations()]);
  if (!s || s.active === false) throw new ZiteError('UNAUTHORIZED', 'حساب کاربری غیرفعال است');
  const staff: Staff = { id: s.id, name: s.name ?? '', phone: s.phone ?? '', role: (s.role as Role) ?? 'viewer', locationIds: parseIds(s.locationIds), mustChangePassword: Boolean(s.mustChangePassword) };
  if (staff.mustChangePassword && !opts.allowPendingPassword) throw new ZiteError('FORBIDDEN', 'ابتدا رمز موقت خود را عوض کنید');
  const active = locs.filter(l => l.active);
  const allowed =
    staff.role === 'admin' || staff.role === 'viewer'
      ? active
      : active.filter(l => staff.locationIds.includes(l.id));
  if (opts.roles && !opts.roles.includes(staff.role)) throw new ZiteError('FORBIDDEN', 'به این عملیات دسترسی ندارید');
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
