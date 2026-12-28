import type { Role } from './constants';

/** C12: the permission catalog behind the role builder. A custom role can never hold a permission outside its base pattern. */
export type PermKey =
  | 'consume' | 'box-receive' | 'send' | 'receive-goods' | 'labels' | 'scan'
  | 'stock-view' | 'items-manage' | 'import'
  | 'request' | 'requests-review' | 'purchasing' | 'invoices' | 'partners-view'
  | 'reports' | 'map-view' | 'notifications' | 'guide'
  | 'attendance.self' | 'attendance.view' | 'attendance.manage'
  | 'users-manage' | 'roles-manage' | 'locations-manage' | 'settings-manage' | 'geofences-manage' | 'api-keys-manage';

export type PermDef = { key: PermKey; title: string; hint?: string; base: Role[] };

const ALL: Role[] = ['admin', 'keeper', 'branch', 'viewer'];
const STAFF: Role[] = ['admin', 'keeper', 'viewer'];
const MANAGERS: Role[] = ['admin', 'keeper'];
const WRITERS: Role[] = ['admin', 'keeper', 'branch'];
const ADMIN: Role[] = ['admin'];

export const PERMISSION_GROUPS: { key: string; title: string; items: PermDef[] }[] = [
  {
    key: 'ops',
    title: 'عملیات انبار',
    items: [
      { key: 'consume', title: 'ثبت مصرف', hint: 'ثبت خروج دارو با اسکن بسته', base: WRITERS },
      { key: 'box-receive', title: 'دریافت جعبه', hint: 'تأیید تحویل جعبه‌های در راه', base: WRITERS },
      { key: 'send', title: 'ارسال جعبه', hint: 'بستن جعبه و صدور حواله', base: MANAGERS },
      { key: 'receive-goods', title: 'ورود کالا', hint: 'رسید، فاکتور و کالای جدید', base: MANAGERS },
      { key: 'labels', title: 'چاپ مجدد برچسب', base: MANAGERS },
      { key: 'scan', title: 'اسکن', base: ALL },
    ],
  },
  {
    key: 'stock',
    title: 'موجودی و کالا',
    items: [
      { key: 'stock-view', title: 'مشاهده موجودی', base: ALL },
      { key: 'items-manage', title: 'مدیریت داروها', base: MANAGERS },
      { key: 'import', title: 'ورود از فایل', base: MANAGERS },
    ],
  },
  {
    key: 'supply',
    title: 'خرید و تأمین',
    items: [
      { key: 'request', title: 'ثبت درخواست دارو', base: WRITERS },
      { key: 'requests-review', title: 'بررسی و تأیید درخواست‌ها', base: MANAGERS },
      { key: 'purchasing', title: 'سفارش خرید', base: STAFF },
      { key: 'invoices', title: 'فاکتورهای خرید', base: STAFF },
      { key: 'partners-view', title: 'شرکت‌ها و تأمین‌کنندگان', base: STAFF },
    ],
  },
  {
    key: 'reports',
    title: 'گزارش‌ها و راهنما',
    items: [
      { key: 'reports', title: 'گزارش‌ها', base: STAFF },
      { key: 'map-view', title: 'نقشه‌ی عملیات', base: ['admin', 'viewer'] },
      { key: 'notifications', title: 'اعلان‌ها', base: ALL },
      { key: 'guide', title: 'راهنمای محل‌ها', base: ALL },
    ],
  },
  {
    key: 'attendance',
    title: 'حضور و غیاب',
    items: [
      { key: 'attendance.self', title: 'ثبت حضور و خروج خودم', hint: 'اسکن QR نقطهٔ حضور، مشاهدهٔ وضعیت امروز و تاریخچهٔ خود', base: ALL },
      { key: 'attendance.view', title: 'مشاهدهٔ حضور و غیاب', hint: 'حاضرین الان، برگهٔ ماهانه و غیبت محل‌های مجاز', base: STAFF },
      { key: 'attendance.manage', title: 'مدیریت حضور و غیاب', hint: 'نقاط و پوستر QR، شیفت‌ها، اصلاح دستی و رسیدگی به موارد مشکوک', base: ADMIN },
    ],
  },
  {
    key: 'admin',
    title: 'مدیریت سامانه',
    items: [
      { key: 'users-manage', title: 'کاربران', base: ADMIN },
      { key: 'roles-manage', title: 'نقش‌ها', base: ADMIN },
      { key: 'locations-manage', title: 'شعبه‌ها و محل‌ها', base: ADMIN },
      { key: 'settings-manage', title: 'تنظیمات سامانه', base: ADMIN },
      { key: 'geofences-manage', title: 'محدوده‌ها', base: ADMIN },
      { key: 'api-keys-manage', title: 'کلیدهای API', base: ADMIN },
    ],
  },
];

export const PERM_DEFS: PermDef[] = PERMISSION_GROUPS.flatMap(g => g.items);
export const ALL_PERMS: PermKey[] = PERM_DEFS.map(d => d.key);
export const PERM_TITLE: Record<PermKey, string> = Object.fromEntries(PERM_DEFS.map(d => [d.key, d.title])) as Record<PermKey, string>;

/** Highest set of permissions a base pattern can ever carry. */
export function allowedForBase(base: Role): PermKey[] {
  return PERM_DEFS.filter(d => d.base.includes(base)).map(d => d.key);
}

/**
 * Effective permissions of a dynamic role: granted ∩ base ceiling (deny-by-default).
 * Legacy rows saved before the permission matrix (permissions = null) keep their old meaning:
 * the base pattern minus consume/request when those ticks were off.
 */
export function effectivePermissions(base: Role, granted: string[] | null | undefined, legacy?: { canConsume?: boolean; canRequest?: boolean }): PermKey[] {
  const allowed = allowedForBase(base);
  if (granted == null) {
    return allowed.filter(k => !((k === 'consume' && legacy?.canConsume === false) || (k === 'request' && legacy?.canRequest === false)));
  }
  const set = new Set(granted);
  return allowed.filter(k => set.has(k));
}

export function parsePermissions(raw?: string | null): string[] | null {
  if (raw == null || raw === '') return null;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map(String) : null;
  } catch {
    return null;
  }
}

/** Built-in roles always carry exactly what their pattern allows. */
export const permissionsForBase = (role: Role): PermKey[] => allowedForBase(role);
